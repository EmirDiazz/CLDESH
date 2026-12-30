// El motor arranca con integridad baja cuando su .exe hereda la etiqueta del sandbox de Windows, y
// entonces solo dice «Acceso denegado (os error 5)». El error tiene que decir por qué y cómo se arregla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accessDeniedHint, LOW_INTEGRITY_HINT } from '../lib/install.js';

const icacls = (stdout) => (_file, _args, _options, callback) => callback(null, stdout, '');
const denied = 'gridcraft-cli: b.xlsx: Acceso denegado. (os error 5)';

test('un motor con etiqueta baja explica el «Acceso denegado»', async () => {
  const execFile = icacls('x.exe Mandatory Label\\Low Mandatory Level:(I)(NW)');
  assert.equal(await accessDeniedHint('x.exe', denied, { execFile, platform: 'win32' }), ` ${LOW_INTEGRITY_HINT}`);
});

test('sin etiqueta baja no se inventa la causa', async () => {
  const execFile = icacls('x.exe EMIRDIAZ\\test:(I)(F)');
  assert.equal(await accessDeniedHint('x.exe', denied, { execFile, platform: 'win32' }), '');
});

test('otros errores, otros sistemas y un icacls que falla no agregan nada', async () => {
  let calls = 0;
  const contar = (...args) => { calls += 1; args.at(-1)(new Error('no hay icacls'), '', ''); };
  assert.equal(await accessDeniedHint('x.exe', 'archivo dañado (os error 50)', { execFile: contar, platform: 'win32' }), '');
  assert.equal(await accessDeniedHint('x.exe', denied, { execFile: contar, platform: 'linux' }), '');
  assert.equal(await accessDeniedHint(undefined, denied, { execFile: contar, platform: 'win32' }), '');
  assert.equal(calls, 0, 'icacls solo se mira ante un os error 5 en Windows');
  assert.equal(await accessDeniedHint('x.exe', denied, { execFile: contar, platform: 'win32' }), '');
  assert.equal(calls, 1);
});
