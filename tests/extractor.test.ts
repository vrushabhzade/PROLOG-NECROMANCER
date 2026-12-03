import { describe, it, expect } from 'vitest';
import { extractFacts, resolveProvider, registerAdapter, retrySystemPrompt, MAX_INPUT_CHARS } from '../src/llm/extractor.ts';
import { MockProvider } from '../src/llm/mock.ts';
import { emptyFacts } from '../src/core/validate.ts';

const good = JSON.stringify({ ...emptyFacts(), age: 71, residence_state: 'Sample State' });
const SECRET = 'ZZ-SENTINEL-TEXT-98765';

describe('extractor', () => {
  it('returns validated facts for valid output', async () => {
    const p = new MockProvider([good]);
    const r = await extractFacts('I am 71 and live in Sample State', p);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.facts.age).toBe(71);
      expect(r.facts.annual_income).toBeNull();
    }
    expect(p.calls).toHaveLength(1);
  });

  it('rejects invalid output once, then accepts a valid retry', async () => {
    const p = new MockProvider(['not json at all', good]);
    const r = await extractFacts('text', p);
    expect(r.ok).toBe(true);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1].system).toContain('rejected');
  });

  it('invalid twice: surfaces an error, returns no facts, calls the provider exactly twice', async () => {
    const p = new MockProvider([
      JSON.stringify({ ...emptyFacts(), age: 'old' }),
      JSON.stringify({ ...emptyFacts(), age: 'older' }),
    ]);
    const r = await extractFacts('text', p);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('extraction_failed');
      expect(r.error.fields).toContain('age');
      expect('facts' in r).toBe(false);
    }
    expect(p.calls).toHaveLength(2);
  });

  it('does not accept JSON wrapped in markdown fences (strict JSON)', async () => {
    const p = new MockProvider(['```json\n' + good + '\n```', good]);
    const r = await extractFacts('text', p);
    expect(r.ok).toBe(true);
    expect(p.calls).toHaveLength(2);
  });

  it('rejects an object with an extra field (for example a decision)', async () => {
    const withDecision = JSON.stringify({ ...emptyFacts(), eligible: true });
    const p = new MockProvider([withDecision, withDecision]);
    const r = await extractFacts('text', p);
    expect(r.ok).toBe(false);
  });

  it('rejects a response with a missing key (null must be explicit)', async () => {
    const { age: _a, ...rest } = emptyFacts();
    const p = new MockProvider([JSON.stringify(rest), JSON.stringify(rest)]);
    expect((await extractFacts('text', p)).ok).toBe(false);
  });

  it('the retry note never repeats values, user text, or model-invented keys', async () => {
    const p = new MockProvider([
      JSON.stringify({ ...emptyFacts(), age: 'LEAKED-VALUE', [`inv-${SECRET}`]: 1 }),
      good,
    ]);
    await extractFacts(`my text ${SECRET}`, p);
    const note = p.calls[1].system;
    expect(note).not.toContain('LEAKED-VALUE');
    expect(note).not.toContain(SECRET);
    expect(note).toContain('age');
    expect(note).toContain('(extra field)');
    // the user's text goes only in the user message
    expect(p.calls[1].user).toContain(SECRET);
  });

  it('the user text is passed as data in the user message, not the system prompt', async () => {
    const p = new MockProvider([good]);
    await extractFacts(`hello ${SECRET}`, p);
    expect(p.calls[0].system).not.toContain(SECRET);
    expect(p.calls[0].user).toContain(SECRET);
  });

  it('returns provider_error with the class name only when the provider throws', async () => {
    class BoomError extends Error {
      constructor() {
        super(`secret details ${SECRET}`);
        this.name = 'BoomError';
      }
    }
    const p = new MockProvider([new BoomError()]);
    const r = await extractFacts('text', p);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('provider_error');
      expect(r.error.message).toContain('BoomError');
      expect(r.error.message).not.toContain(SECRET);
    }
    expect(p.calls).toHaveLength(1);
  });

  it('rejects input over the length limit without calling the provider', async () => {
    const p = new MockProvider([good]);
    const r = await extractFacts('x'.repeat(MAX_INPUT_CHARS + 1), p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('input_too_long');
    expect(p.calls).toHaveLength(0);
  });

  it('accepts input exactly at the limit', async () => {
    const p = new MockProvider([good]);
    expect((await extractFacts('x'.repeat(MAX_INPUT_CHARS), p)).ok).toBe(true);
  });

  it('rejects empty input without calling the provider', async () => {
    const p = new MockProvider([good]);
    for (const t of ['', '   \n']) {
      const r = await extractFacts(t, p);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('input_empty');
    }
    expect(p.calls).toHaveLength(0);
  });

  it('retrySystemPrompt lists only field names and messages', () => {
    const s = retrySystemPrompt([{ field: 'age', message: 'must be integer' }]);
    expect(s).toContain('- age: must be integer');
  });
});

describe('provider resolution from environment', () => {
  it('missing API key gives a config error and constructs no provider', () => {
    let constructed = 0;
    registerAdapter('fakeprov', () => {
      constructed++;
      return new MockProvider([]);
    });
    const r = resolveProvider({ LLM_PROVIDER: 'fakeprov' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('config');
    expect(constructed).toBe(0);
  });

  it('missing provider name or unknown provider gives a config error', () => {
    expect(resolveProvider({ LLM_API_KEY: 'k' }).ok).toBe(false);
    const r = resolveProvider({ LLM_API_KEY: 'k', LLM_PROVIDER: 'nonexistent' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).not.toContain('k');
  });

  it('resolves a registered adapter and passes key and model', () => {
    let seen: { apiKey: string; model: string | undefined; env: Record<string, string | undefined> } | undefined;
    registerAdapter('fakeprov2', (cfg) => {
      seen = cfg;
      return new MockProvider([]);
    });
    const r = resolveProvider({ LLM_API_KEY: ' key ', LLM_PROVIDER: 'FakeProv2', LLM_MODEL: 'm1' });
    expect(r.ok).toBe(true);
    expect(seen?.apiKey).toBe('key');
    expect(seen?.model).toBe('m1');
  });

  it('the error message never includes the key', () => {
    const r = resolveProvider({ LLM_API_KEY: 'super-secret-key', LLM_PROVIDER: 'nope' });
    expect(JSON.stringify(r)).not.toContain('super-secret-key');
  });
});
