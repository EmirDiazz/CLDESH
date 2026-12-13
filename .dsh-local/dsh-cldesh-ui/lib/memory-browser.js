import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths';

export const MEMORY_LINK = '/api/cldesh/memoria/vincular';
const COOKIE = 'cldesh-memory';
const PAIR_MS = 5 * 60_000;
const BROWSER_MS = 8 * 60 * 60_000;
const HEX = /^[a-f0-9]{64}$/u;
const digest = (text) => createHash('sha256').update(text).digest('hex');
const equals = (a, b) => HEX.test(a ?? '') && HEX.test(b ?? '') && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const local = (authority) => /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/iu.test(authority ?? '');

export function createMemoryBrowser({ home = resolveDshHome(), now = Date.now, secure = () => false } = {}) {
  const file = path.join(home, 'cldesh-memory-pairing.sha256');
  const trusted = new AsyncLocalStorage();
  let binding;
  const tokens = new WeakMap();
  const response = (message, status, headers = {}) => new Response(message, { status, headers: { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Type': 'text/plain; charset=utf-8', ...headers } });

  function redeem(request) {
    const authority = request.headers.get('host');
    if (!local(authority)) return response('La vinculación solo está disponible en la máquina local.', 403);
    if (request.headers.get('sec-fetch-site') === 'cross-site') return response('Abrí la dirección directamente en tu navegador.', 403);
    let stamp;
    let hash;
    try {
      stamp = fs.lstatSync(file);
      if (!stamp.isFile() || stamp.isSymbolicLink() || stamp.size > 66 || now() - stamp.mtimeMs > PAIR_MS || stamp.mtimeMs > now() + 1000) return response('No hay un código vigente. Generá uno desde la terminal local.', 410);
      hash = fs.readFileSync(file, 'utf8').trim();
    } catch (error) {
      return response(error.code === 'ENOENT' ? 'No hay un código vigente. Generá uno desde la terminal local.' : 'No se pudo abrir el código local.', error.code === 'ENOENT' ? 410 : 503);
    }
    const basic = /^Basic ([A-Za-z0-9+/=]{1,160})$/iu.exec(request.headers.get('authorization') ?? '');
    const pair = basic && /^memoria:([a-f0-9]{64})$/u.exec(Buffer.from(basic[1], 'base64').toString('utf8'));
    if (!pair || !equals(hash, digest(pair[1]))) return response('Usá memoria como usuario y el código local como contraseña.', 401, { 'WWW-Authenticate': 'Basic realm="Vincular memoria de CLDESH", charset="UTF-8"' });
    try { fs.unlinkSync(file); } catch { return response('No pude consumir el código local. La vinculación no se activó.', 503); }
    const token = randomBytes(32).toString('hex');
    binding = { hash: digest(token), authority: authority.toLowerCase(), expires: now() + BROWSER_MS };
    return response('Navegador vinculado.', 303, {
      Location: '/',
      'Set-Cookie': `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=${BROWSER_MS / 1000}${secure() ? '; Secure' : ''}`,
    });
  }

  function hasBinding(req) {
    if (!binding || binding.expires <= now() || req.headers.host?.toLowerCase() !== binding.authority) return false;
    const cookies = String(req.headers.cookie ?? '').split(/;\s*/u).filter((value) => value.startsWith(`${COOKIE}=`));
    return cookies.length === 1 && HEX.test(cookies[0].slice(COOKIE.length + 1)) && equals(binding.hash, digest(cookies[0].slice(COOKIE.length + 1)));
  }
  function request(req, _res, next) {
    const pathname = String(req.url ?? '').split('?', 1)[0];
    const fetchSite = req.headers['sec-fetch-site'];
    const origin = req.headers.origin;
    const expectedOrigin = `${secure() ? 'https' : 'http'}://${req.headers.host}`;
    return req.method === 'POST' && pathname === '/api/session/prompt' && (!fetchSite || fetchSite === 'same-origin') && (!origin || origin === expectedOrigin) && hasBinding(req)
      ? trusted.run({ binding }, next)
      : next();
  }
  function inserted(agent, message) {
    const scope = trusted.getStore();
    if (!scope || scope.used || scope.binding !== binding || scope.binding.expires <= now() || !agent?.session || message?.source?.kind !== 'user' || !message.source.rpcId || message.source.principal || /^dsh-ext:/u.test(message.source.rpcId)) return;
    if (message.content?.length !== 1 || message.content[0].type !== 'text' || !message.id) return;
    scope.used = true;
    let pending = tokens.get(agent.session);
    if (!pending) tokens.set(agent.session, pending = new Map());
    if (pending.size >= 64) pending.delete(pending.keys().next().value);
    pending.set(message.id, scope.binding);
  }
  function admitted(session, message) {
    const pending = tokens.get(session);
    const verified = pending?.get(message?.id);
    if (!verified) return undefined;
    pending.delete(message.id);
    if (verified !== binding || verified.expires <= now() || message.source?.kind !== 'user' || message.content?.length !== 1 || message.content[0].type !== 'text') return undefined;
    return message.content[0].text;
  }
  return {
    redeem, request, inserted, admitted,
    active: () => Boolean(binding && binding.expires > now()),
    revoke: () => { binding = undefined; },
  };
}
