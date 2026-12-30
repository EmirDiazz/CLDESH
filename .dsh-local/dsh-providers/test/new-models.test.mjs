import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { createCatalog } from '../lib/catalog.js';
import { dropUniformDates, fetchListing, parseListingPage } from '../lib/discovery.js';

const KEY = 'sk-secreta-123456';
const NOW = Date.UTC(2026, 11, 29);
const json = (body, init = {}) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

describe('lectura de listas', () => {
  test('OpenAI, OpenRouter y un array suelto: datos, fecha, gratis y visión', () => {
    const { models } = parseListingPage({
      data: [{
        id: 'acme/vision', name: 'Vision', created: 1_790_000_000, context_length: 200000,
        top_provider: { max_completion_tokens: 8192 }, pricing: { prompt: '0', completion: '0' },
        architecture: { input_modalities: ['text', 'image', 'file'], output_modalities: ['text'] },
      }],
    }, 'openai-completions', NOW);
    assert.deepEqual(models, [{
      id: 'acme/vision', name: 'Vision', contextWindow: 200000, maxTokens: 8192, created: 1_790_000_000_000,
      input: ['text', 'image'], free: true, chat: true,
    }]);
    assert.deepEqual(parseListingPage([{ id: 'suelto' }], 'openai-completions', NOW).models.map((m) => m.id), ['suelto']);
  });

  test('lo que no conversa queda marcado; ids inválidos y fechas increíbles se descartan', () => {
    const { models } = parseListingPage({
      data: [
        { id: 'text-embedding-4' }, { id: 'whisper-2' }, { id: 'llama-guard-5' }, { id: 'gpt-7-mini' },
        { id: 'salida-imagen', architecture: { output_modalities: ['image'] } },
        { id: 'sin-chat', capabilities: { completion_chat: false } },
        { id: 'x'.repeat(121) }, { id: 'con\nsalto' }, { name: '' }, null,
        { id: 'viejo', created: 100 }, { id: 'futuro', created: 4_000_000_000 },
      ],
    }, 'openai-completions', NOW);
    assert.deepEqual(models.filter((m) => !m.chat).map((m) => m.id), ['text-embedding-4', 'whisper-2', 'llama-guard-5', 'salida-imagen', 'sin-chat']);
    assert.equal(models.find((m) => m.id === 'gpt-7-mini').chat, true);
    assert.ok(models.every((m) => m.id.length <= 120 && !m.id.includes('\n')));
    assert.equal(models.find((m) => m.id === 'viejo').created, undefined);
    assert.equal(models.find((m) => m.id === 'futuro').created, undefined);
  });

  test('una fecha idéntica en todos no es una fecha', () => {
    const same = dropUniformDates([{ id: 'a', created: 1 }, { id: 'b', created: 1 }, { id: 'c', created: 1 }]);
    assert.ok(same.every((m) => m.created === undefined));
    const two = dropUniformDates([{ id: 'a', created: 1 }, { id: 'b', created: 1 }]);
    assert.ok(two.every((m) => m.created === 1));
  });

  test('Google: solo generateContent, sin prefijo, y sigue las páginas', async () => {
    const urls = [];
    const models = await fetchListing({
      baseURL: 'https://g.test/v1beta', api: 'google-generative-ai', apiKey: KEY, now: NOW,
      fetchImpl: async (url, init) => {
        urls.push(String(url));
        assert.equal(init.headers.get('x-goog-api-key'), KEY);
        assert.equal(init.redirect, 'manual');
        return url.searchParams.has('pageToken')
          ? json({ models: [{ name: 'models/gemini-b', displayName: 'B', supportedGenerationMethods: ['generateContent'], inputTokenLimit: 1000000 }] })
          : json({ models: [{ name: 'models/gemini-a', supportedGenerationMethods: ['generateContent'] }, { name: 'models/embed-1', supportedGenerationMethods: ['embedContent'] }], nextPageToken: 'p2' });
      },
    });
    assert.deepEqual(models.map((m) => m.id), ['gemini-a', 'gemini-b']);
    assert.equal(models[1].contextWindow, 1000000);
    assert.equal(urls.length, 2);
    assert.match(urls[1], /pageToken=p2/);
  });

  test('Anthropic: /v1/models una sola vez aunque la base traiga /v1, con has_more', async () => {
    const urls = [];
    const models = await fetchListing({
      baseURL: 'https://a.test/v1', api: 'anthropic-messages', apiKey: KEY, now: NOW,
      fetchImpl: async (url, init) => {
        urls.push(`${url.pathname}?${url.searchParams}`);
        assert.equal(init.headers.get('x-api-key'), KEY);
        assert.equal(init.headers.get('authorization'), null);
        return url.searchParams.has('after_id')
          ? json({ data: [{ id: 'claude-b', created_at: '2026-12-01T00:00:00Z' }], has_more: false })
          : json({ data: [{ id: 'claude-a', display_name: 'A' }], has_more: true, last_id: 'claude-a' });
      },
    });
    assert.deepEqual(models.map((m) => m.id), ['claude-a', 'claude-b']);
    assert.deepEqual(urls, ['/v1/models?limit=1000', '/v1/models?limit=1000&after_id=claude-a']);
    assert.equal(models[1].created, Date.UTC(2026, 11, 1));
  });

  for (const [label, response, pattern] of [
    ['401', () => new Response('clave mala ' + KEY, { status: 401 }), /rechazó la clave/],
    ['404', () => new Response('no', { status: 404 }), /no publica su lista/],
    ['429', () => new Response('no', { status: 429 }), /límite de uso/],
    ['302', () => new Response(null, { status: 302, headers: { location: 'https://otro.test' } }), /redirige/],
    ['HTML', () => new Response('<html>', { status: 200 }), /no devolvió una lista/],
    ['sin lista', () => json({ error: 'x' }), /no devolvió una lista/],
    ['enorme', () => new Response('x', { headers: { 'content-length': String(64 * 1024 * 1024) } }), /demasiado grande/],
    ['red', () => { throw new TypeError(`fetch failed ${KEY}`); }, /No se pudo conectar/],
  ]) {
    test(`fallo ${label}: mensaje legible y sin la clave`, async () => {
      await assert.rejects(
        fetchListing({ baseURL: 'https://x.test/v1', api: 'openai-completions', apiKey: KEY, fetchImpl: async () => response() }),
        (error) => {
          assert.match(error.message, pattern);
          assert.ok(!error.message.includes(KEY));
          return true;
        },
      );
    });
  }
});

/** Catálogo con dobles en memoria: ajustes por capas, credenciales y una lista viva. */
function fixture({ routes = {}, credentials = {}, listing = [], pi = [], picker = { hidden: [], hiddenProviders: [] }, fetchImpl, mutateError } = {}) {
  const state = { routes: structuredClone(routes), picker: structuredClone(picker), mutations: [], fetches: [] };
  const settings = {
    describe: () => [
      { ns: 'llm-pi-ai-local', value: { providers: structuredClone(state.routes) }, user: { providers: {} }, base: { providers: structuredClone(state.routes) }, revision: 3 },
      { ns: 'model-picker', value: structuredClone(state.picker), revision: 7 },
    ],
    mutate: async (ns, ops, revision) => {
      if (mutateError) throw mutateError;
      state.mutations.push({ ns, ops: structuredClone(ops), revision });
      for (const op of ops) {
        if (ns === 'model-picker') state.picker[op.path[0]] = op.value;
        else state.routes[op.path[1]] = { ...state.routes[op.path[1]], ...op.value };
      }
    },
  };
  const services = {
    settings,
    credentials: {
      describe: async (ref) => ({ configured: Object.hasOwn(credentials, ref) }),
      describeRecord: async () => ({ configured: false }),
      resolve: async (ref) => (Object.hasOwn(credentials, ref) ? { value: credentials[ref] } : undefined),
    },
  };
  const byId = new Map(pi.map((p) => [p.id, p]));
  const catalog = createCatalog({
    getService: (name) => services[name],
    piCatalog: async () => ({
      providers: pi.map(({ models, ...provider }) => provider),
      models: (id) => byId.get(id)?.models ?? [],
    }),
    piOauthIds: () => [],
    accountView: async (id) => ({ id, state: 'disconnected' }),
    logout: async () => {},
    invalidate: () => {},
    log: () => {},
    fetchImpl: fetchImpl ?? (async (url, init) => {
      state.fetches.push({ url: String(url), headers: Object.fromEntries(init.headers) });
      return json({ data: listing });
    }),
  });
  return { catalog, state };
}

const acme = { acme: { displayName: 'Acme', api: 'openai-completions', baseURL: 'https://acme.test/v1', apiKeyEnv: 'ACME_API_KEY', headers: { 'x-team': 'uno' }, models: [{ id: 'viejo', name: 'Viejo' }] } };

describe('modelos nuevos de un proveedor', () => {
  test('devuelve solo lo que falta, lo más nuevo primero, con la clave y los headers de la ruta', async () => {
    const { catalog, state } = fixture({
      routes: acme,
      credentials: { ACME_API_KEY: KEY },
      listing: [{ id: 'viejo' }, { id: 'sin-fecha' }, { id: 'b', created: 1_790_000_000 }, { id: 'c', created: 1_795_000_000 }],
    });
    const view = await catalog.discoverModels({ provider: 'acme' });
    assert.equal(view.total, 4);
    assert.equal(view.known, 1);
    assert.deepEqual(view.models.map((m) => m.id), ['c', 'b', 'sin-fecha']);
    assert.equal(state.fetches[0].url, 'https://acme.test/v1/models');
    assert.equal(state.fetches[0].headers.authorization, `Bearer ${KEY}`);
    assert.equal(state.fetches[0].headers['x-team'], 'uno');
    assert.equal(state.mutations.length, 0, 'consultar no escribe nada');
    assert.ok(!JSON.stringify(view).includes(KEY));
  });

  test('sin clave no sale a la red; el catálogo de OpenRouter es público', async () => {
    const { catalog, state } = fixture({ routes: acme });
    await assert.rejects(catalog.discoverModels({ provider: 'acme' }), (error) => error.code === 'needs_key');
    assert.equal(state.fetches.length, 0);
    const open = fixture({ routes: { libre: { api: 'openai-completions', baseURL: 'https://openrouter.ai/api/v1', apiKeyEnv: 'NADA_API_KEY', models: [{ id: 'x' }] } }, listing: [{ id: 'y' }] });
    assert.deepEqual((await open.catalog.discoverModels({ provider: 'libre' })).models.map((m) => m.id), ['y']);
    assert.equal(open.state.fetches[0].headers.authorization, undefined);
  });

  test('destinos: listo, sin clave y sin lista consultable, sin salir a la red', async () => {
    const { catalog, state } = fixture({
      routes: {
        ...acme,
        local: { api: 'openai-completions', baseURL: 'http://127.0.0.1:11434/v1', models: [{ id: 'm' }] },
        sinclave: { api: 'openai-completions', baseURL: 'https://s.test/v1', apiKeyEnv: 'S_API_KEY', models: [{ id: 'm' }] },
        vertex: { baseURL: 'https://{location}-aiplatform.googleapis.com', models: [{ id: 'm' }] },
      },
      credentials: { ACME_API_KEY: KEY },
    });
    const { providers } = await catalog.discoveryTargets();
    assert.deepEqual(Object.fromEntries(providers.map((p) => [p.id, p.status])), { acme: 'ready', local: 'ready', sinclave: 'needs_key', vertex: 'unsupported' });
    assert.equal(state.fetches.length, 0);
  });

  test('cancelar corta el pedido en vuelo', async () => {
    let aborted = false;
    const { catalog } = fixture({
      routes: acme,
      credentials: { ACME_API_KEY: KEY },
      fetchImpl: (url, init) => new Promise((_, reject) => {
        init.signal.addEventListener('abort', () => { aborted = true; reject(new Error('abortado')); });
      }),
    });
    const controller = new AbortController();
    const pending = catalog.discoverModels({ provider: 'acme' }, { signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await assert.rejects(pending, (error) => error.code === 'cancelled');
    assert.equal(aborted, true);
  });

  test('un proveedor del catálogo que mezcla protocolos no deja agregar lo que rompería los ajustes', async () => {
    const pi = [{
      id: 'mixto', name: 'Mixto', baseUrl: 'https://mixto.test/v1',
      models: [{ id: 'm1', api: 'anthropic-messages', baseUrl: 'https://mixto.test' }, { id: 'm2', api: 'openai-completions', baseUrl: 'https://mixto.test/v1' }],
    }];
    const { catalog, state } = fixture({
      pi,
      routes: { mixto: { apiKeyEnv: 'MIXTO_API_KEY' } },
      credentials: { MIXTO_API_KEY: KEY },
      listing: [{ id: 'm1' }, { id: 'nuevo' }],
    });
    // Sin `api` única no se puede listar; con una conocida sí, y el modelo desconocido queda bloqueado.
    await assert.rejects(catalog.discoverModels({ provider: 'mixto' }), (error) => error.code === 'unsupported');
    state.routes.mixto.api = undefined;
    const added = await catalog.addModels({ provider: 'mixto', models: ['nuevo'] });
    assert.deepEqual(added.added, []);
    assert.match(added.skipped[0].reason, /mezcla protocolos/);
    assert.equal(state.mutations.length, 0);
  });
});

test('OpenRouter del catálogo se lista, pero marca lo que no se puede agregar a esa ruta', async () => {
  const pi = [{
    id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1',
    models: [{ id: 'a/claude', api: 'anthropic-messages' }, { id: 'b/gpt', api: 'openai-completions' }],
  }];
  const { catalog } = fixture({ pi, routes: { openrouter: { apiKeyEnv: 'OPENROUTER_API_KEY' } }, listing: [{ id: 'a/claude' }, { id: 'c/nuevo' }] });
  const view = await catalog.discoverModels({ provider: 'openrouter' });
  assert.deepEqual(view.models.map((m) => m.id), ['c/nuevo']);
  assert.match(view.models[0].blocked, /mezcla protocolos/);
});

describe('agregar modelos', () => {
  test('conserva los que había, guarda los datos leídos y vuelve a mostrar el que estaba oculto', async () => {
    const { catalog, state } = fixture({
      routes: acme,
      credentials: { ACME_API_KEY: KEY },
      listing: [{ id: 'nuevo', name: 'Nuevo', context_length: 128000, max_output_tokens: 128000, architecture: { input_modalities: ['image', 'text'] } }, { id: 'otro' }],
      picker: { hidden: ['acme\u0000nuevo', 'acme\u0000viejo'], hiddenProviders: ['acme'] },
    });
    await catalog.discoverModels({ provider: 'acme' });
    const result = await catalog.addModels({ provider: 'acme', models: ['nuevo', 'viejo', 'nuevo'] });
    assert.deepEqual(result.added, ['nuevo']);
    assert.equal(result.skipped.length, 2);
    assert.equal(result.modelCount, 2);
    assert.equal(result.providerHidden, true);
    assert.deepEqual(state.routes.acme.models, [
      { id: 'viejo', name: 'Viejo' },
      // maxTokens igual a la ventana no se guarda.
      { id: 'nuevo', name: 'Nuevo', contextWindow: 128000, input: ['text', 'image'] },
    ]);
    assert.deepEqual(state.picker.hidden, ['acme\u0000viejo']);
  });

  test('sin lista leída (tras reiniciar) agrega solo el id', async () => {
    const { catalog, state } = fixture({ routes: acme });
    await catalog.addModels({ provider: 'acme', models: ['suelto'] });
    assert.deepEqual(state.routes.acme.models.at(-1), { id: 'suelto' });
  });

  test('un proveedor del catálogo sin lista propia no pierde sus modelos', async () => {
    const pi = [{ id: 'uno', name: 'Uno', baseUrl: 'https://uno.test/v1', models: [{ id: 'c1', api: 'openai-completions' }, { id: 'c2', api: 'openai-completions' }] }];
    const { catalog, state } = fixture({ pi, routes: { uno: { apiKeyEnv: 'UNO_API_KEY' } } });
    await catalog.addModels({ provider: 'uno', models: ['c3'] });
    assert.deepEqual(state.routes.uno.models.map((m) => m.id), ['c1', 'c2', 'c3']);
  });

  test('acepta más de 50 de una vez y rechaza pedidos fuera de tope o mal formados', async () => {
    const { catalog, state } = fixture({ routes: acme });
    const many = Array.from({ length: 120 }, (_, i) => `m-${i}`);
    assert.equal((await catalog.addModels({ provider: 'acme', models: many })).added.length, 120);
    assert.equal(state.routes.acme.models.length, 121);
    for (const models of [[], Array.from({ length: 501 }, (_, i) => `x${i}`), ['a\nb'], [''], [{ id: 'a' }], 'a']) {
      await assert.rejects(catalog.addModels({ provider: 'acme', models }), (error) => error.code === 'invalid_payload');
    }
    await assert.rejects(catalog.addModels({ provider: 'no-existe', models: ['a'] }), (error) => error.code === 'unknown_provider');
  });

  test('si los ajustes cambiaron, lo dice y no anuncia éxito', async () => {
    const { catalog } = fixture({ routes: acme, mutateError: Object.assign(new Error('x'), { code: 'SETTINGS_CONFLICT' }) });
    await assert.rejects(catalog.addModels({ provider: 'acme', models: ['nuevo'] }), (error) => error.code === 'settings_conflict');
  });
});
