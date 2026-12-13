import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as dshHost from '../../../scripts/dsh-runtime.mjs';

const nativeRoot = dshHost.hostModules;
const load = (name) => import(pathToFileURL(join(nativeRoot, name, 'lib', 'index.js')).href);
const localAdapter = fileURLToPath(new URL('../../../node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js', import.meta.url));
const adapterPath = process.env.DSH_API_AGENTS_PI_ADAPTER_MODULE
  ?? (existsSync(localAdapter) ? localAdapter : join(nativeRoot, 'dsh-llm-pi-ai', 'lib', 'index.js'));
const adapterModule = pathToFileURL(adapterPath).href;
const [{ Context }, llm, pi] = await Promise.all([
  load('cordis'), load('dsh-llm'), import(adapterModule),
]);

const MODEL = 'gemini-4-argon';
const FAKE_REF = 'DSH_API_AGENTS_TEST_FAKE_KEY';
const FAKE_KEY = 'test-only-key';
const THOUGHT_SIGNATURE = 'c2lnbmF0dXJlLTEyMw==';

function mockGoogle(handler) {
  const requests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    assert.equal(url.hostname, '127.0.0.1');
    const record = {
      url: request.url,
      headers: Object.fromEntries(request.headers),
      body: JSON.parse(await request.text()),
    };
    requests.push(record);
    return new Response(`data: ${JSON.stringify(handler(record, requests.length))}\n\n`, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  };
  return {
    baseURL: 'http://127.0.0.1:49152',
    requests,
    close: () => { globalThis.fetch = originalFetch; },
  };
}

async function withHarness(baseURL, action) {
  const ctx = new Context();
  let credentialPresent = true;
  ctx.provide('credentials', {
    resolve: async (ref) => ref === FAKE_REF && credentialPresent
      ? { value: FAKE_KEY, source: 'test' }
      : undefined,
    readRecord: async () => undefined,
    listRecords: async () => [],
  });
  try {
    await ctx.plugin(llm.default ?? llm);
    await ctx.plugin(pi, {
      providers: {
        google: {
          apiKeyEnv: FAKE_REF,
          baseURL,
          models: [{
            id: MODEL,
            contextWindow: 1048576,
            maxTokens: 65536,
            input: ['text', 'image'],
            reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' },
          }],
        },
      },
    });
    return await action(ctx.llm, { setCredentialPresent: (present) => { credentialPresent = present; } });
  } finally {
    await ctx.fiber.dispose();
  }
}

async function collect(runtime, options) {
  const chunks = [];
  for await (const chunk of runtime.stream(options)) chunks.push(chunk);
  return chunks;
}

function response(parts, reason = 'STOP') {
  return {
    responseId: 'mock-response',
    candidates: [{ content: { role: 'model', parts }, finishReason: reason }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, totalTokenCount: 14 },
  };
}

test('Google native streaming sends low/medium/high and preserves tool replay', async () => {
  const mock = mockGoogle((request) => {
    const parts = request.body.contents.flatMap((content) => content.parts ?? []);
    if (parts.some((part) => part.functionResponse)) return response([{ text: '42' }]);
    if (parts.some((part) => part.text === 'Calculate.')) {
      return response([{ functionCall: { name: 'calculate', args: { value: 42 } }, thoughtSignature: THOUGHT_SIGNATURE }]);
    }
    return response([{ text: 'ok' }]);
  });
  try {
    await withHarness(mock.baseURL, async (runtime, controls) => {
      const thinkingConfigs = new Map();
      for (const effort of ['low', 'medium', 'high']) {
        const result = await collect(runtime, {
          provider: 'google', model: MODEL, reasoningEffort: effort,
          messages: [llm.createUserMessage({
            content: [{ type: 'text', text: `Reasoning ${effort}.` }],
            source: { kind: 'user' },
          })],
        });
        assert.equal(result.at(-1)?.reason?.kind, 'stop');
        thinkingConfigs.set(effort, mock.requests.at(-1).body.generationConfig.thinkingConfig);
      }

      const initial = llm.createUserMessage({ content: [{ type: 'text', text: 'Calculate.' }], source: { kind: 'user' } });
      const first = await collect(runtime, {
        provider: 'google', model: MODEL, reasoningEffort: 'high', messages: [initial],
        tools: [{ name: 'calculate', description: 'Return a value.', parameters: { type: 'object', properties: { value: { type: 'number' } }, required: ['value'] } }],
      });
      assert.equal(first.at(-1)?.reason?.kind, 'tool-calls');
      const call = first.find((chunk) => chunk.type === 'block-end' && chunk.block.type === 'tool-call')?.block;
      assert.ok(call);
      const replayState = first.at(-1).replayState;
      assert.equal(replayState.blocks[0].thoughtSignature, THOUGHT_SIGNATURE);

      const assistant = llm.createAssistantMessage({
        content: [call],
        source: { provider: 'google', model: MODEL, replayState },
      });
      const toolResult = llm.createToolResultMessage({
        callId: call.id, content: [{ type: 'text', text: '42' }], isError: false,
      });
      const second = await collect(runtime, {
        provider: 'google', model: MODEL, reasoningEffort: 'high',
        messages: [initial, assistant, toolResult],
      });
      assert.equal(second.at(-1)?.reason?.kind, 'stop');
      const replayParts = mock.requests.at(-1).body.contents.flatMap((content) => content.parts ?? []);
      assert.equal(replayParts.find((part) => part.functionCall)?.thoughtSignature, THOUGHT_SIGNATURE);
      assert.equal(replayParts.find((part) => part.functionResponse)?.functionResponse.name, 'calculate');

      const requestCount = mock.requests.length;
      controls.setCredentialPresent(false);
      const missing = await collect(runtime, {
        provider: 'google', model: MODEL, messages: [initial],
      });
      assert.equal(missing.at(-1)?.reason?.kind, 'error');
      assert.equal(missing.at(-1)?.reason?.failure?.code, 'MISSING_CREDENTIAL');
      assert.equal(mock.requests.length, requestCount);

      for (const [effort, wire] of thinkingConfigs) {
        assert.equal(wire.thinkingLevel, effort.toUpperCase(), `${effort} must reach the Google wire`);
        assert.equal(wire.thinkingBudget, undefined);
      }
      assert.equal(mock.requests[0].headers['x-goog-api-key'], FAKE_KEY);
    });
  } finally {
    mock.close();
  }
});
