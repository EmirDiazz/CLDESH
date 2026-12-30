import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const client = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
const anterior = 'dsh-claude-ui';
const vigente = 'dsh-cldesh-ui';
const require = createRequire(import.meta.url);
const loader = readFileSync(require.resolve('@deepseek-ai/dsh-client-modules/client'), 'utf8');

for (const id of [anterior, vigente]) {
  test(`el cargador instalado importa y vuelve a cargar ${id}`, async () => {
    const requests = [];
    const document = { title: '', currentScript: null, querySelectorAll: () => [] };
    const registrationTarget = { mode: 'queue', pendingQueue: [], load(entry) { this.pendingQueue.push(entry); } };
    const context = vm.createContext({ document, window: { document, __ModuleLoader__: registrationTarget } });
    vm.runInContext(loader, context, { filename: 'cargador.js' });
    const bootstrap = registrationTarget.pendingQueue.shift();
    const exports = bootstrap.factory();
    const initialUrl = `plugins/??otro/client.js,${id}/client.js&rev=inicial`;
    const url = `plugins/??${id}/client.js&rev=inicial`;
    const modules = new exports.ClientModuleSystem({
      manifest: { modules: [{ id, initialUrl, url, rev: 'inicial', inject: [], external: ['react'], isolation: { script: false, style: false } }] },
      // Cargador 0.3: los modulos estaticos llegan como registros iterables {id, factory}.
      staticModules: [{ id: 'react', factory: () => ({ createElement: (type, props, ...children) => ({ type, props, children }) }) }],
      registrationTarget,
      bootstrapModule: { id: bootstrap.id, exports },
      loadBundle: async (src) => {
        requests.push(src);
        document.currentScript = { src: `http://localhost/${src}` };
        try { vm.runInContext(client, context, { filename: 'interfaz.js' }); }
        finally { document.currentScript = null; }
      },
    });
    const first = await modules.import(id);
    assert.equal(typeof first.apply, 'function');
    modules.invalidate(id, 'actualizada');
    const reloaded = await modules.import(id);
    assert.equal(typeof reloaded.apply, 'function');
    assert.notEqual(reloaded, first, 'la recarga debe materializar la nueva versión');
    assert.deepEqual(requests, [initialUrl, url.replace('inicial', 'actualizada')]);
    assert.equal(modules.importError(id), undefined);
  });
}

for (const id of [anterior, vigente]) {
  for (const url of [
    `http://localhost/plugins/??otro/client.js,${id}/client.js,tercero/client.js&rev=123`,
    `http://localhost/plugins/??${id}/client.js&rev=123`,
    `http://localhost/plugins/${id}/client.js?rev=123`,
  ]) {
    test(`el script registra solo ${id} cuando se solicita desde ${url}`, () => {
      const registros = [];
      const document = { currentScript: { src: url } };
      vm.runInNewContext(`void 0;\n${client}`, {
        document,
        window: { document, __ModuleLoader__: { load: (entrada) => registros.push(entrada) } },
      });
      assert.deepEqual(registros.map((entrada) => entrada.id), [id]);
      assert.equal(typeof registros[0].factory, 'function');
    });
  }
}
