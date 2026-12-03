// End to end through the HTTP API with a mock LLM: messy text -> facts -> three-valued result
// -> follow-up question -> answer -> final result. (Definition of done.)
import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app.ts';
import { MockProvider } from '../src/llm/mock.ts';
import { emptyFacts } from '../src/core/validate.ts';
import type { Decision } from '../src/core/types.ts';

const PARAGRAPH =
  'My name is Test Person and I am 70 years old. I have been a widow for years. I live in Sample State and have lived here ' +
  'my whole life, for about ten years at this address. Not sure what I earn.';

const extracted = {
  ...emptyFacts(),
  age: 70,
  residence_state: 'Sample State',
  residence_years: 10,
  marital_status: 'widowed',
};

let app: FastifyInstance;
let provider: MockProvider;

beforeAll(async () => {
  provider = new MockProvider([JSON.stringify(extracted)]);
  app = await buildApp({ providerResolver: () => ({ ok: true, provider }), state: 'Sample State' });
});
afterAll(() => app.close());

async function post(url: string, payload: unknown) {
  const res = await app.inject({ method: 'POST', url, payload: payload as object });
  return { status: res.statusCode, body: res.json() };
}

describe('definition of done, through the API', () => {
  it('walks the whole flow', async () => {
    // 1. messy text -> facts
    const ex = await post('/api/extract', { text: PARAGRAPH });
    expect(ex.status).toBe(200);
    expect(ex.body.facts.age).toBe(70);
    expect(ex.body.facts.annual_income).toBeNull(); // not stated, so unknown, never guessed

    // 2. facts -> three-valued results with proofs
    const ev1 = await post('/api/evaluate', { facts: ex.body.facts });
    expect(ev1.status).toBe(200);
    const d1 = Object.fromEntries((ev1.body.decisions as Decision[]).map((d) => [d.scheme, d]));
    expect(d1.sample_widow.outcome).toBe('needs_info');
    expect(d1.sample_widow.missingFacts).toEqual(['annual_income']);
    expect(d1.sample_elderly.outcome).toBe('needs_info');
    expect(d1.sample_disability.outcome).toBe('needs_info');
    for (const d of Object.values(d1)) {
      expect(d.proof.kind).toBe('scheme');
      expect(d.verification).toBe('unverified');
      expect(d.disclaimer).toBe('Informational tool. Confirm with the issuing office.');
    }

    // 3. follow-up questions come only from the missing facts
    const q1 = (ev1.body.followUps as { field: string }[]).map((q) => q.field);
    expect(q1).toEqual(['annual_income', 'disability_percentage', 'documents_held']);

    // 4. answer one follow-up, re-evaluate
    const answered = { ...ex.body.facts, annual_income: 40000 };
    const ev2 = await post('/api/evaluate', { facts: answered });
    const d2 = Object.fromEntries((ev2.body.decisions as Decision[]).map((d) => [d.scheme, d]));
    expect(d2.sample_widow.outcome).toBe('eligible');
    expect(d2.sample_elderly.outcome).toBe('eligible');
    expect(d2.sample_disability.outcome).toBe('needs_info');
    expect((ev2.body.followUps as { field: string }[]).map((q) => q.field)).toEqual(['disability_percentage', 'documents_held']);

    // 5. answer the rest: the disability scheme settles
    const ev3 = await post('/api/evaluate', { facts: { ...answered, disability_percentage: 10, documents_not_held: ['disability_certificate'] } });
    const d3 = Object.fromEntries((ev3.body.decisions as Decision[]).map((d) => [d.scheme, d]));
    expect(d3.sample_disability.outcome).toBe('not_eligible');
    expect(ev3.body.followUps).toEqual([]);
  });

  it('the extraction prompt sent to the LLM does not contain the rules, and the text is only in the user message', () => {
    const call = provider.calls[0];
    expect(call.user).toContain('Test Person');
    expect(call.system).not.toContain('Test Person');
    expect(call.system).not.toMatch(/min_age|max_income|r_elderly/);
  });
});

describe('API error handling', () => {
  it('rejects invalid facts with field-level errors and returns no decisions', async () => {
    const r = await post('/api/evaluate', { facts: { ...emptyFacts(), age: 999 } });
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('invalid_facts');
    expect(r.body.error.fields[0].field).toBe('age');
    expect(r.body.decisions).toBeUndefined();
  });

  it('rejects a facts object that carries an eligibility claim', async () => {
    const r = await post('/api/evaluate', { facts: { ...emptyFacts(), eligible: true } });
    expect(r.status).toBe(400);
    expect(r.body.decisions).toBeUndefined();
  });

  it('surfaces an extraction error and does not evaluate when the LLM is invalid twice', async () => {
    const bad = new MockProvider(['nope', 'still nope']);
    const a = await buildApp({ providerResolver: () => ({ ok: true, provider: bad }), state: 'Sample State' });
    const r = await a.inject({ method: 'POST', url: '/api/extract', payload: { text: 'hello' } });
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe('extraction_failed');
    expect(r.json().facts).toBeUndefined();
    expect(bad.calls).toHaveLength(2);
    await a.close();
  });

  it('reports a configuration error when no key is set, and makes no provider call', async () => {
    const a = await buildApp({
      providerResolver: () => ({ ok: false, error: { code: 'config', message: 'The server has no LLM_API_KEY set.' } }),
      state: 'Sample State',
    });
    const r = await a.inject({ method: 'POST', url: '/api/extract', payload: { text: 'hello' } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe('config');
    const cfg = await a.inject({ method: 'GET', url: '/api/config' });
    expect(cfg.json().extractionConfigured).toBe(false);
    await a.close();
  });

  it('rejects a malformed extract request', async () => {
    const r = await post('/api/extract', { nope: 1 });
    expect(r.status).toBe(400);
  });

  it('GET /api/config carries the disclaimer and the third-party notice', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/config' });
    const b = r.json();
    expect(b.disclaimer).toBe('Informational tool. Confirm with the issuing office.');
    expect(b.privacyNotice).toMatch(/third-party/);
    expect(b.state).toBe('Sample State');
  });
});
