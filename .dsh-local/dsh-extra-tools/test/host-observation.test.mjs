// Host 0.3 real (home temporal en .dsh-local/test-homes, modelo simulado, sin cuentas). Cubre fallos que
// solo aparecían con el `fs` local, el sandbox y las filas de permisos/checkpoints de verdad:
// - un cambio de solo metadatos (el sandbox de Windows pone su permiso en el espacio de trabajo y cambia
//   la fecha de cambio de todos los archivos) hacía rechazar edit/apply_patch como «file changed»;
// - apply_patch (herramienta nueva del host 0.3) no pasaba por las reglas de permisos ni por /rewind y
//   quitaba el BOM de los .ps1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { bootSimulatedDshHost, createSimulatedOpenAIServer, createTempDshHome } from '../../../scripts/sim-harness.mjs';
import { executeTool } from '../../../scripts/lib/execute-compat.mjs';

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const patch = (...lines) => ['*** Begin Patch', ...lines, '*** End Patch'].join('\n');
/** Cambia solo los metadatos (ctime): mismo contenido, tamaño y mtime. */
function touchMetadata(file) {
  fs.chmodSync(file, 0o444);
  fs.chmodSync(file, 0o666);
}

async function boot(t, prefix) {
  const env = createTempDshHome(prefix);
  t.after(() => env.cleanup());
  const fakeHome = path.join(env.home, 'fake-home');
  fs.mkdirSync(fakeHome, { recursive: true });
  const saved = { USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME };
  process.env.USERPROFILE = fakeHome;
  process.env.HOME = fakeHome;
  t.after(() => { for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const server = await createSimulatedOpenAIServer(async () => ({ text: 'ok' }));
  t.after(() => server.close());
  const host = await bootSimulatedDshHost({ home: env.home, workspace: env.workspace, baseURL: server.baseURL });
  t.after(() => host.dispose());
  const parent = await host.createParentAgent();
  const call = async (name, args) => {
    const result = await executeTool(host.ctx.tools, { callId: randomUUID(), name, arguments: args, agent: parent.agent, signal: AbortSignal.timeout(60_000) });
    const text = (result?.content ?? []).map((block) => block?.text ?? '').join('');
    return { isError: Boolean(result?.isError), text: text || JSON.stringify(result?.error ?? null) };
  };
  const ok = async (name, args) => {
    const out = await call(name, args);
    assert.equal(out.isError, false, `${name}: ${out.text}`);
    return out.text;
  };
  const command = async (line) => (await host.ctx.commands.execute(parent.agent, line, [], new AbortController().signal))?.result;
  const file = (name) => path.join(env.workspace, name);
  const read = (name) => fs.readFileSync(file(name), 'utf8');
  return { env, fakeHome, call, ok, command, file, read };
}

test('un cambio de solo metadatos no invalida la lectura; uno de contenido sí', { timeout: 120_000 }, async (t) => {
  const h = await boot(t, 'extra-tools-obs-');
  fs.writeFileSync(h.file('a.txt'), 'uno\ndos\ntres\n');
  await h.ok('read', { file_path: 'a.txt' });
  touchMetadata(h.file('a.txt'));
  await h.ok('edit', { file_path: 'a.txt', old_string: 'uno', new_string: 'UNO' });
  touchMetadata(h.file('a.txt'));
  await h.ok('apply_patch', { input: patch('*** Update File: a.txt', '@@', '-dos', '+DOS') });
  touchMetadata(h.file('a.txt'));
  await h.ok('multi_edit', { file_path: 'a.txt', edits: [{ old_string: 'tres', new_string: 'TRES' }] });
  touchMetadata(h.file('a.txt'));
  await h.ok('write', { file_path: 'a.txt', content: 'x=1\n' });
  assert.equal(h.read('a.txt'), 'x=1\n');
  // Mismo tamaño, otro contenido: se sigue rechazando y no se pisa.
  fs.writeFileSync(h.file('a.txt'), 'x=9\n');
  const stale = await h.call('edit', { file_path: 'a.txt', old_string: 'x=9', new_string: 'x=2' });
  assert.equal(stale.isError, true, stale.text);
  assert.match(stale.text, /changed since it was read/u);
  const stalePatch = await h.call('apply_patch', { input: patch('*** Update File: a.txt', '@@', '-x=9', '+x=2') });
  assert.equal(stalePatch.isError, true, stalePatch.text);
  assert.equal(h.read('a.txt'), 'x=9\n');
  if (process.platform === 'win32') {
    // El caso real: el primer comando sandboxeado del espacio de trabajo reescribe los permisos.
    fs.writeFileSync(h.file('b.txt'), 'b=1\n');
    await h.ok('read', { file_path: 'b.txt' });
    await h.ok('pwsh', { command: 'Write-Output hola', description: 'x' });
    await h.ok('edit', { file_path: 'b.txt', old_string: 'b=1', new_string: 'b=2' });
  }
});

test('apply_patch respeta /deny y queda en /rewind', { timeout: 120_000 }, async (t) => {
  const h = await boot(t, 'extra-tools-patch-rules-');
  fs.writeFileSync(h.file('secret.txt'), 's=1\n');
  fs.writeFileSync(h.file('keep.txt'), 'k=1\n');
  assert.equal((await h.command('/deny edit secret.txt')).kind, 'success');
  await h.ok('read', { file_path: 'secret.txt' });
  const denied = await h.call('apply_patch', { input: patch('*** Update File: secret.txt', '@@', '-s=1', '+s=2') });
  assert.equal(denied.isError, true, denied.text);
  assert.match(denied.text, /regla: secret\.txt/u);
  assert.equal(h.read('secret.txt'), 's=1\n');
  await h.ok('read', { file_path: 'keep.txt' });
  await h.ok('apply_patch', { input: patch('*** Update File: keep.txt', '@@', '-k=1', '+k=2', '*** Add File: nuevo.txt', '+n=1') });
  assert.equal(h.read('keep.txt'), 'k=2\n');
  const restored = await h.command('/rewind last confirmo');
  assert.equal(restored.kind, 'success', restored.text);
  assert.equal(h.read('keep.txt'), 'k=1\n', restored.text);
  assert.equal(fs.existsSync(h.file('nuevo.txt')), false, restored.text);
  // `~/…` abre lo mismo que la ruta absoluta del home: la regla lo tiene que ver.
  fs.writeFileSync(path.join(h.fakeHome, 'privado.txt'), 'no\n');
  assert.equal((await h.command(`/deny read ${h.fakeHome.replaceAll('\\', '/')}/privado.txt`)).kind, 'success');
  const home = await h.call('read', { file_path: '~/privado.txt' });
  assert.equal(home.isError, true, home.text);
  assert.match(home.text, /regla:/u);
});

test('apply_patch conserva el BOM y lo pone a un .ps1 nuevo con acentos', { timeout: 120_000 }, async (t) => {
  const h = await boot(t, 'extra-tools-patch-bom-');
  fs.writeFileSync(h.file('cierre.ps1'), Buffer.concat([BOM, Buffer.from('$a = "año"\n$b = 2\n$c = 3\n')]));
  await h.ok('read', { file_path: 'cierre.ps1' });
  await h.ok('apply_patch', { input: patch('*** Update File: cierre.ps1', '@@', '-$b = 2', '+$b = 20', '*** Add File: nuevo.ps1', '+Write-Output "Período"', '*** Add File: plano.ps1', '+Write-Output 1') });
  assert.ok(fs.readFileSync(h.file('cierre.ps1')).subarray(0, 3).equals(BOM), 'el BOM sigue');
  assert.ok(fs.readFileSync(h.file('nuevo.ps1')).subarray(0, 3).equals(BOM), 'un .ps1 nuevo con acentos lleva BOM, como con write');
  assert.equal(fs.readFileSync(h.file('plano.ps1'))[0], 'W'.charCodeAt(0), 'uno ASCII queda igual');
  // El BOM repuesto no deja el archivo como «cambiado».
  await h.ok('edit', { file_path: 'cierre.ps1', old_string: '$c = 3', new_string: '$c = 30' });
  // Mover un archivo con BOM también lo conserva en el destino.
  await h.ok('apply_patch', { input: patch('*** Update File: cierre.ps1', '*** Move to: movido.ps1', '@@', '-$c = 30', '+$c = 31') });
  assert.ok(fs.readFileSync(h.file('movido.ps1')).subarray(0, 3).equals(BOM));
  assert.equal(fs.existsSync(h.file('cierre.ps1')), false);
});
