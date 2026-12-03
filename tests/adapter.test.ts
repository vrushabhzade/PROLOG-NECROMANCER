// The OpenAI-compatible adapter, tested against a real local HTTP server (no external network).
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createOpenAiCompatible, endpointFor, ProviderHttpError, ProviderResponseError } from '../src/llm/adapters/openai-compatible.ts';
import { registerAllAdapters } from '../src/llm/adapters/index.ts';
import { extractFacts, extractFactsFromDocument, resolveProvider } from '../src/llm/extractor.ts';
import { isVisionProvider } from '../src/llm/provider.ts';
import { emptyFacts } from '../src/core/validate.ts';
import { evaluate } from '../src/core/engine.ts';
import { SAMPLE_STATE } from './helpers.ts';

const KEY = 'sk-test-KEY-should-never-leak-123456';
const SENTINEL = 'ZZ-ADAPTER-SENTINEL-55555';

interface Seen {
  url: string;
  auth: string | undefined;
  body: any;
}
let server: Server;
let base: string;
let seen: Seen[] = [];
let respond: (req: IncomingMessage) => { status: number; body: unknown } = () => ({ status: 200, body: {} });

const chat = (content: unknown) => ({ choices: [{ message: { content } }] });
const facts = JSON.stringify({ ...emptyFacts(), age: 64, residence_state: 'Sample State' });

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seen.push({ url: req.url ?? '', auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
      const r = respond(req);
      res.writeHead(r.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});
afterAll(() => new Promise<void>((ok) => server.close(() => ok())));
beforeEach(() => {
  seen = [];
  respond = () => ({ status: 200, body: chat(facts) });
});

const make = (extra: Record<string, string> = {}) =>
  createOpenAiCompatible({ apiKey: KEY, model: 'test-model', env: { LLM_BASE_URL: base, ...extra } });

describe('openai-compatible adapter', () => {
  it('sends a chat completion request with the key, model, JSON mode and both messages', async () => {
    const out = await make().complete({ system: 'SYS', user: 'USER' });
    expect(out).toBe(facts);
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('/v1/chat/completions');
    expect(seen[0].auth).toBe(`Bearer ${KEY}`);
    expect(seen[0].body.model).toBe('test-model');
    expect(seen[0].body.temperature).toBe(0);
    expect(seen[0].body.response_format).toEqual({ type: 'json_object' });
    expect(seen[0].body.messages).toEqual([
      { role: 'system', content: 'SYS' },
      { role: 'user', content: 'USER' },
    ]);
  });

  it('LLM_JSON_MODE=off drops response_format', async () => {
    await make({ LLM_JSON_MODE: 'off' }).complete({ system: 's', user: 'u' });
    expect(seen[0].body.response_format).toBeUndefined();
  });

  it('sends an image as an image_url data URL and a PDF as a file part', async () => {
    const p = make();
    await p.completeWithDocument({ system: 's', user: 'u', document: { mimeType: 'image/png', dataBase64: 'QUJD' } });
    await p.completeWithDocument({ system: 's', user: 'u', document: { mimeType: 'application/pdf', dataBase64: 'QUJD' } });
    expect(seen[0].body.messages[1].content).toEqual([
      { type: 'text', text: 'u' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } },
    ]);
    expect(seen[1].body.messages[1].content[1]).toEqual({
      type: 'file',
      file: { filename: 'document.pdf', file_data: 'data:application/pdf;base64,QUJD' },
    });
  });

  it('is a vision provider', () => {
    expect(isVisionProvider(make())).toBe(true);
  });

  it('an HTTP error carries the status only, never the response body, key or request', async () => {
    respond = () => ({ status: 401, body: { error: { message: `bad key ${KEY} for ${SENTINEL}` } } });
    const err = await make().complete({ system: 's', user: SENTINEL }).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderHttpError);
    expect(err.status).toBe(401);
    expect(String(err.message) + err.name).not.toContain(KEY);
    expect(String(err.message)).not.toContain(SENTINEL);
  });

  it('a response without text is a typed error', async () => {
    respond = () => ({ status: 200, body: { choices: [] } });
    await expect(make().complete({ system: 's', user: 'u' })).rejects.toBeInstanceOf(ProviderResponseError);
    respond = () => ({ status: 200, body: chat(null) });
    await expect(make().complete({ system: 's', user: 'u' })).rejects.toBeInstanceOf(ProviderResponseError);
  });

  describe('settings are checked before any request', () => {
    it.each([
      ['no base URL', undefined, /LLM_BASE_URL set/],
      ['not a URL', 'nope', /not a valid URL/],
      ['plain http to a remote host', 'http://example.com/v1', /must use https/],
      ['a ftp URL', 'ftp://example.com/v1', /must use https/],
      ['credentials in the URL', 'https://user:pw@example.com/v1', /user name or password/],
    ])('rejects %s', (_n, url, msg) => {
      expect(() => endpointFor(url)).toThrow(msg);
    });
    it.each(['https://api.example.com/v1', 'https://api.example.com/v1/', 'http://localhost:11434/v1', 'http://127.0.0.1:8000/v1'])('accepts %s', (u) => {
      expect(endpointFor(u)).toMatch(/\/chat\/completions$/);
    });
    it('needs a model', () => {
      expect(() => createOpenAiCompatible({ apiKey: KEY, model: undefined, env: { LLM_BASE_URL: base } })).toThrow(/LLM_MODEL/);
    });
    it('error messages never contain the key', () => {
      try {
        createOpenAiCompatible({ apiKey: KEY, model: 'm', env: { LLM_BASE_URL: 'http://example.com' } });
      } catch (e) {
        expect(String((e as Error).message)).not.toContain(KEY);
      }
    });
  });
});

describe('selected through the environment', () => {
  beforeAll(() => registerAllAdapters());

  it('resolveProvider builds the adapter from LLM_* variables', () => {
    const r = resolveProvider({ LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: KEY, LLM_MODEL: 'm', LLM_BASE_URL: base });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.provider.name).toBe('openai-compatible');
  });

  it('a missing base URL is a config error that names the setting and not the key', () => {
    const r = resolveProvider({ LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: KEY, LLM_MODEL: 'm' });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('config');
      expect(r.error.message).toMatch(/LLM_BASE_URL/);
      expect(JSON.stringify(r)).not.toContain(KEY);
    }
  });

  it('text extraction works end to end over HTTP, then the Prolog engine decides', async () => {
    const r = resolveProvider({ LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: KEY, LLM_MODEL: 'm', LLM_BASE_URL: base });
    if (!r.ok) throw new Error('config');
    const ex = await extractFacts('I am 64', r.provider);
    expect(ex.ok).toBe(true);
    if (!ex.ok) return;
    expect(ex.facts.age).toBe(64);
    const ev = await evaluate(ex.facts, { state: SAMPLE_STATE });
    expect(ev.decisions.find((d) => d.scheme === 'sample_elderly')!.outcome).toBe('needs_info');
    // the request carried the extraction prompt only: no rules
    expect(JSON.stringify(seen[0].body)).not.toMatch(/min_age|max_income|r_elderly/);
  });

  it('invalid model output over HTTP is retried once, then surfaced as an error', async () => {
    respond = () => ({ status: 200, body: chat('{"eligible": true}') });
    const r = resolveProvider({ LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: KEY, LLM_MODEL: 'm', LLM_BASE_URL: base });
    if (!r.ok) throw new Error('config');
    const ex = await extractFacts('text', r.provider);
    expect(ex.ok).toBe(false);
    expect(seen).toHaveLength(2);
    expect(seen[1].body.messages[0].content).toContain('rejected');
  });

  it('a 500 from the server becomes a provider_error and is not retried', async () => {
    respond = () => ({ status: 500, body: { error: SENTINEL } });
    const r = resolveProvider({ LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: KEY, LLM_MODEL: 'm', LLM_BASE_URL: base });
    if (!r.ok) throw new Error('config');
    const ex = await extractFacts('text', r.provider);
    expect(ex.ok).toBe(false);
    if (!ex.ok) {
      expect(ex.error.code).toBe('provider_error');
      expect(ex.error.message).toContain('ProviderHttpError');
      expect(JSON.stringify(ex)).not.toContain(SENTINEL);
    }
    expect(seen).toHaveLength(1);
  });

  it('document extraction works over HTTP', async () => {
    const r = resolveProvider({ LLM_PROVIDER: 'openai-compatible', LLM_API_KEY: KEY, LLM_MODEL: 'm', LLM_BASE_URL: base });
    if (!r.ok) throw new Error('config');
    const ex = await extractFactsFromDocument({ mimeType: 'image/jpeg', dataBase64: 'QUJD' }, r.provider);
    expect(ex.ok).toBe(true);
    expect(seen[0].body.messages[1].content[1].type).toBe('image_url');
  });
});
