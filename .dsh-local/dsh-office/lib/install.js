// Dónde están las apps instaladas por scripts/install-craft.ps1 (vendor/craft/installed.json).
import { execFile as nodeExecFile } from 'node:child_process';
import nodeFs from 'node:fs';
import path from 'node:path';
import { fallbackRootSync } from './tmp.js';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
/** `.dsh-local/vendor/craft`, junto a los paquetes propios. `DSH_CRAFT_ROOT` lo cambia (pruebas). */
export const DEFAULT_CRAFT_ROOT = path.resolve(here, '..', '..', 'vendor', 'craft');

/**
 * @typedef {{ version: string, cli: string, app?: string, web?: string }} CraftApp
 * @typedef {{ root: string, apps: Record<string, CraftApp>, error?: string }} CraftInstall
 */

/**
 * @returns {CraftInstall} solo las apps cuyo CLI existe; un installed.json ausente o dañado da `apps`
 *   vacío y `error`.
 */
export function loadInstall({ root = process.env.DSH_CRAFT_ROOT || DEFAULT_CRAFT_ROOT, fs = nodeFs } = {}) {
  const file = path.join(root, 'installed.json');
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  } catch (error) {
    return { root, apps: {}, error: error.code === 'ENOENT' ? `${file} does not exist: run scripts/install-craft.ps1` : `${file}: ${error.message}` };
  }
  const recordedRoot = typeof doc?.root === 'string' ? doc.root : undefined;
  /** Prefiere la copia que viaja con el perfil y solo usa la ruta grabada si esa copia no está. */
  const resolve = (value) => {
    if (typeof value !== 'string' || value === '') return undefined;
    if (recordedRoot !== undefined) {
      const relative = path.relative(recordedRoot, value);
      if (relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)) {
        const local = path.join(root, relative);
        if (fs.existsSync(local)) return local;
      }
    }
    if (fs.existsSync(value)) return value;
    if (!path.isAbsolute(value)) {
      const local = path.join(root, value);
      if (fs.existsSync(local)) return local;
    }
    return undefined;
  };
  /** @type {Record<string, CraftApp>} */
  const apps = {};
  for (const [id, entry] of Object.entries(doc?.apps ?? {})) {
    const cli = resolve(entry?.cli);
    if (cli === undefined) continue;
    const app = resolve(entry?.app);
    const web = resolve(entry?.web);
    apps[id] = {
      version: String(entry.version ?? ''),
      cli,
      ...(app !== undefined ? { app } : {}),
      ...(web !== undefined && fs.existsSync(path.join(web, 'index.html')) ? { web } : {}),
    };
  }
  return { root, apps };
}

const ACCESS_DENIED = /os error 5\b/u;
const LOW_LABEL = /Low Mandatory Level|Nivel obligatorio bajo/u;
export const LOW_INTEGRITY_HINT = 'El motor de Office arranca con integridad baja (la etiqueta que deja el sandbox de Windows en el perfil) y no puede escribir en carpetas sin ella. Se repara desde el perfil de CLDESH con scripts/repair-integrity-labels.ps1 -Apply.';

/**
 * Explica un «Acceso denegado (os error 5)» cuando la causa es la etiqueta del ejecutable: Windows lo
 * arranca con integridad baja y el mensaje del motor no lo dice. Solo mira la etiqueta tras un fallo.
 * @returns {Promise<string>} texto para sumar al error, o '' si la causa es otra.
 */
export function accessDeniedHint(cli, message, { execFile = nodeExecFile, platform = process.platform } = {}) {
  if (platform !== 'win32' || typeof cli !== 'string' || !ACCESS_DENIED.test(String(message))) return Promise.resolve('');
  const icacls = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
  return new Promise((resolve) => {
    execFile(icacls, [cli], { windowsHide: true, timeout: 5000, encoding: 'latin1' }, (error, stdout) => {
      resolve(!error && LOW_LABEL.test(String(stdout)) ? ` ${LOW_INTEGRITY_HINT}` : '');
    });
  });
}

/** Variables para que las CLI no escriban preferencias ni registros en %APPDATA% (modo agente). */
export function craftEnv(base = process.env) {
  // El motor también usa `%TEMP%` por su cuenta (renderizado de páginas, autoguardado), y en este
  // equipo el hijo recibe «Acceso denegado» ahí aunque Node sí pueda escribir: no hay sondeo fiable,
  // así que su temporal vive siempre dentro del perfil.
  const { TEMP: _temp, TMP: _tmp, ...resto } = base;
  const temp = fallbackRootSync();
  return {
    ...resto,
    TEMP: temp,
    TMP: temp,
    WORDCRAFT_NO_PREFS: '1',
    GRIDCRAFT_NO_PREFS: '1',
    DECKCRAFT_NO_PREFS: '1',
    NO_COLOR: '1',
  };
}
