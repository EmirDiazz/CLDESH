import { statSync } from 'node:fs';
import { win32 as path } from 'node:path';

const WINDOWS_EXECUTABLES = Object.freeze({
  comet: 'Perplexity/Comet/Application/comet.exe',
  chrome: 'Google/Chrome/Application/chrome.exe',
  edge: 'Microsoft/Edge/Application/msedge.exe',
  brave: 'BraveSoftware/Brave-Browser/Application/brave.exe',
  firefox: 'Mozilla Firefox/firefox.exe',
});

export const PERSONAL_BROWSERS = Object.freeze(['default', ...Object.keys(WINDOWS_EXECUTABLES)]);

export function findWindowsBrowser(browser, { env = process.env, stat = statSync } = {}) {
  if (!Object.hasOwn(WINDOWS_EXECUTABLES, browser)) return undefined;
  const roots = [...new Set([env.ProgramW6432, env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA])];
  for (const root of roots) {
    if (typeof root !== 'string' || !/^[a-z]:[\\/]/iu.test(root)) continue;
    const executable = path.join(root, WINDOWS_EXECUTABLES[browser]);
    try { if (stat(executable).isFile()) return executable; }
    catch (error) { if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error?.code)) throw error; }
  }
  return undefined;
}

export function listInstalledWindowsBrowsers(options = {}) {
  return PERSONAL_BROWSERS.filter((browser) => browser === 'default' || Boolean(findWindowsBrowser(browser, options)));
}
