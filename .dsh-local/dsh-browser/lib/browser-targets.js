import { spawn as nodeSpawn } from 'node:child_process';
import { findWindowsBrowser, PERSONAL_BROWSERS } from './external-browser.js';
import { TOOL } from './tool-names.js';

/**
 * Qué hacer después de abrir el navegador de la persona. Va en el resultado, no solo en la skill:
 * si no está acá, el modelo sigue con bsk_inspect sobre una ventana que no puede ver.
 */
export const PERSONAL_BROWSER_NEXT = 'Stop if they only wanted the page opened. Do not call bsk_inspect, bsk_interact, bsk_page, or bsk_tabs on that window. To see or act on the page, start again with target "agent" and the same URL: the Navegador panel is that browser. If the page needs their logged-in account, leave their window to them or ask them to finish that step in the Navegador panel with bsk_assist request-help.';

export function validatePersonalBrowserUrl(value) {
  if (typeof value !== 'string' || value.trim() !== value || value.length === 0 || value.length > 8192 || /[\u0000-\u001f\u007f]/u.test(value) || !/^https?:\/\//iu.test(value)) {
    throw new Error('target=user requires an absolute http:// or https:// URL');
  }
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('target=user requires an absolute http:// or https:// URL'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || !parsed.hostname) {
    throw new Error('target=user accepts only credential-free http:// or https:// URLs');
  }
  return parsed.href;
}

export function createPersonalBrowserOpener({ platform = process.platform, spawn = nodeSpawn, findBrowser = findWindowsBrowser, spawnTimeoutMs = 5000 } = {}) {
  return async function openUserBrowser(url, { browser = 'default' } = {}) {
    const safeUrl = validatePersonalBrowserUrl(url);
    if (!PERSONAL_BROWSERS.includes(browser)) throw new Error('Navegador personal desconocido.');
    let command;
    let args;
    if (browser === 'default') {
      command = platform === 'win32' ? 'rundll32.exe' : platform === 'darwin' ? 'open' : 'xdg-open';
      args = platform === 'win32' ? ['url.dll,FileProtocolHandler', safeUrl] : [safeUrl];
    } else {
      if (platform !== 'win32') throw new Error('La selección de navegador personal solo está disponible en Windows.');
      command = findBrowser(browser);
      if (!command) throw new Error(`No se encontró ${browser} en las rutas estándar de Windows. Elige otro navegador o usa «default».`);
      args = [safeUrl];
    }
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true, shell: false });
    if (child && typeof child.once === 'function') await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { cleanup(); reject(new Error(`Timeout al abrir ${browser}`)); }, spawnTimeoutMs);
      timer.unref?.();
      const onSpawn = () => { cleanup(); resolve(); };
      const onError = (err) => { cleanup(); reject(err); };
      const cleanup = () => { clearTimeout(timer); child.off?.('spawn', onSpawn); child.off?.('error', onError); };
      child.once('spawn', onSpawn);
      child.once('error', onError);
    });
    child?.unref?.();
    return { target: 'user', opened: true, url: safeUrl, controllable: false, next: PERSONAL_BROWSER_NEXT };
  };
}

export const openUserBrowser = createPersonalBrowserOpener();

export function extendBrowserSessionTarget(definition, { openUser = openUserBrowser } = {}) {
  if (!definition || definition.name !== TOOL.session) return definition;
  const targetParameter = {
    type: 'string', enum: ['agent', 'user'], default: 'agent',
    description: 'start only. agent (default): your controllable browser, the same one the person uses in the Navegador panel. user: open one explicit http(s) URL in the person\'s own browser, then stop; that window cannot be inspected or controlled, and you must not read their cookies or profile. If they did not say which browser, and the page may need their account, ask with ask_user_question first.'
  };
  const targetParameters = {
    target: targetParameter,
    browser: {
      type: 'string', enum: [...PERSONAL_BROWSERS],
      description: 'Solo con action=start y target=user. Usa el navegador predeterminado o elige uno instalado en Windows.',
    },
  };
  const parameters = definition.parameters?.properties
    ? { ...definition.parameters, properties: { ...definition.parameters.properties, ...targetParameters } }
    : { ...definition.parameters, ...targetParameters };
  const originalExecute = definition.execute;
  const originalPresentCall = definition.presentCall;
  const startRender = definition.output?.render;
  const output = definition.output ? { ...definition.output, render(args, value) {
    if (args?.action === 'start' && value?.target === 'user') {
      return [{ type: 'text', text: `Opened ${value.url} in the personal browser. CLDESH cannot inspect or control that browser; no cookies or profile data were accessed. ${value.next || PERSONAL_BROWSER_NEXT}` }];
    }
    return startRender?.(args, value);
  } } : definition.output;
  return { ...definition, description: `${definition.description ?? ''} For start, target defaults to agent (your controllable browser; the person uses it in the Navegador panel). target=user only opens an http(s) URL in the person's own browser and returns controllable:false: stop there. Do not inspect or click that window, and do not read cookies or profile data. If you must see or act, start again with target agent and the same URL.`, parameters, output, presentCall(args) {
    if (args?.action === 'start' && args.target === 'user') return {
      card: 'terminal',
      title: `open personal browser ${args.url ?? ''}`.trim(),
      description: 'Open this URL in the personal browser; CLDESH cannot inspect or control it.',
    };
    return originalPresentCall?.(args);
  }, async execute(args, exec) {
    if (args?.target !== undefined && !['agent', 'user'].includes(args.target)) {
      throw new Error('target must be "agent" or "user"');
    }
    if (args?.target === 'user' && args.action !== 'start') {
      throw new Error(`target=user is only valid for ${TOOL.session} action=start`);
    }
    if (args?.browser !== undefined && (args.action !== 'start' || args.target !== 'user')) {
      throw new Error('browser solo se admite con action=start y target=user.');
    }
    if (args?.action !== 'start' || args.target !== 'user') {
      const { target: _target, ...agentArgs } = args ?? {};
      return originalExecute(agentArgs, exec);
    }
    const url = validatePersonalBrowserUrl(args.url);
    if (exec?.signal?.aborted) {
      const error = new Error('browser launch cancelled before opening the personal browser');
      error.name = 'AbortError';
      throw error;
    }
    if (args.browser !== undefined && !PERSONAL_BROWSERS.includes(args.browser)) throw new Error('Navegador personal desconocido.');
    const result = args.browser === undefined ? await openUser(url) : await openUser(url, { browser: args.browser });
    return {
      target: 'user',
      opened: true,
      url: result?.url ?? url,
      controllable: false,
      next: result?.next || PERSONAL_BROWSER_NEXT,
    };
  } };
}
