// Stretch features, server side: document extraction (R12.1) and the document checklist (R12.3).
// R12.4: none of this may change R1 to R11 behaviour, so the same hard-principle checks are repeated here.
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server/app.ts';
import { evaluate } from '../src/core/engine.ts';
import { extractFacts, extractFactsFromDocument, MAX_DOCUMENT_BYTES, resolveProvider } from '../src/llm/extractor.ts';
import { MockProvider, MockVisionProvider } from '../src/llm/mock.ts';
import { emptyFacts } from '../src/core/validate.ts';
import { FIXTURE_RULES, SAMPLE_STATE, evalFixture, evalReal, facts } from './helpers.ts';

const SENTINEL = 'ZZ-DOC-SENTINEL-77777';
const png = Buffer.from('not really a png, but valid bytes').toString('base64');
const good = JSON.stringify({ ...emptyFacts(), age: 66, residence_state: 'Sample State', documents_held: ['age_proof'] });

describe('document input (photo or PDF)', () => {
  it('reads a file through a vision provider and returns validated facts', async () => {
    const p = new MockVisionProvider([good]);
    const r = await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: png }, p);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.facts.age).toBe(66);
    expect(p.documents).toEqual([{ mimeType: 'image/png', dataBase64: png }]);
    expect(p.calls[0].system).not.toMatch(/min_age|max_income|r_elderly/); // still no rules in the prompt
  });

  it.each(['image/jpeg', 'image/webp', 'application/pdf'])('accepts %s', async (mimeType) => {
    const r = await extractFactsFromDocument({ mimeType, dataBase64: png }, new MockVisionProvider([good]));
    expect(r.ok).toBe(true);
  });

  it('applies the same retry-once rule: invalid then valid', async () => {
    const p = new MockVisionProvider(['garbage', good]);
    const r = await extractFactsFromDocument({ mimeType: 'application/pdf', dataBase64: png }, p);
    expect(r.ok).toBe(true);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1].system).toContain('rejected');
  });

  it('invalid twice: error, no facts, exactly two calls', async () => {
    const bad = JSON.stringify({ ...emptyFacts(), age: 'old' });
    const p = new MockVisionProvider([bad, bad]);
    const r = await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: png }, p);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('extraction_failed');
      expect(r.error.fields).toContain('age');
    }
    expect(p.calls).toHaveLength(2);
  });

  it('rejects an eligibility claim from the vision model, like the text path', async () => {
    const claim = JSON.stringify({ ...emptyFacts(), eligible: true });
    const r = await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: png }, new MockVisionProvider([claim, claim]));
    expect(r.ok).toBe(false);
  });

  it('the retry note repeats no values from the model', async () => {
    const p = new MockVisionProvider([JSON.stringify({ ...emptyFacts(), age: `LEAK-${SENTINEL}` }), good]);
    await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: png }, p);
    expect(p.calls[1].system).not.toContain(SENTINEL);
  });

  it('a provider that cannot read documents gives vision_unsupported and is never called', async () => {
    const p = new MockProvider([good]);
    const r = await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: png }, p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('vision_unsupported');
    expect(p.calls).toHaveLength(0);
  });

  it.each([
    ['unsupported type', { mimeType: 'text/html', dataBase64: png }],
    ['executable', { mimeType: 'application/x-msdownload', dataBase64: png }],
    ['empty content', { mimeType: 'image/png', dataBase64: '' }],
    ['not base64', { mimeType: 'image/png', dataBase64: 'not base64 !!' }],
    ['data url prefix', { mimeType: 'image/png', dataBase64: 'data:image/png;base64,AAAA' }],
  ])('rejects %s without calling the provider', async (_n, doc) => {
    const p = new MockVisionProvider([good]);
    const r = await extractFactsFromDocument(doc, p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('unsupported_file');
    expect(p.calls).toHaveLength(0);
  });

  it('rejects a file over the size limit without calling the provider', async () => {
    const big = 'A'.repeat(Math.ceil((MAX_DOCUMENT_BYTES * 4) / 3) + 8);
    const p = new MockVisionProvider([good]);
    const r = await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: big }, p);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe('file_too_large');
    expect(p.calls).toHaveLength(0);
  });

  it('provider failure reports the error class only', async () => {
    class Boom extends Error {
      constructor() {
        super(`details ${SENTINEL}`);
        this.name = 'Boom';
      }
    }
    const r = await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: png }, new MockVisionProvider([new Boom()]));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.message).toContain('Boom');
      expect(r.error.message).not.toContain(SENTINEL);
    }
  });

  it('a document and a typed text with the same facts give identical decisions (R12.4)', async () => {
    const fromDoc = await extractFactsFromDocument({ mimeType: 'image/png', dataBase64: png }, new MockVisionProvider([good]));
    const fromText = await extractFacts('I am 66', new MockProvider([good]));
    if (!fromDoc.ok || !fromText.ok) throw new Error('extraction failed');
    const a = await evaluate(fromDoc.facts, { state: SAMPLE_STATE });
    const b = await evaluate(fromText.facts, { state: SAMPLE_STATE });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});

describe('document API route', () => {
  const vision = new MockVisionProvider([good, good]);
  const textOnly = new MockProvider([good]);
  const mk = (p: MockProvider) => buildApp({ providerResolver: () => ({ ok: true, provider: p }), state: SAMPLE_STATE });
  let apps: Awaited<ReturnType<typeof mk>>[] = [];
  afterAll(async () => {
    for (const a of apps) await a.close();
  });

  it('extracts facts from an uploaded file', async () => {
    const app = await mk(vision);
    apps.push(app);
    const r = await app.inject({ method: 'POST', url: '/api/extract-document', payload: { mimeType: 'application/pdf', dataBase64: png } });
    expect(r.statusCode).toBe(200);
    expect(r.json().facts.age).toBe(66);
    expect(r.json().decisions).toBeUndefined();
  });

  it('accepts a file near the size limit (larger than the normal 64 KB body limit)', async () => {
    const app = await mk(new MockVisionProvider([good]));
    apps.push(app);
    const b64 = 'A'.repeat(Math.floor((MAX_DOCUMENT_BYTES * 4) / 3) - 8);
    const r = await app.inject({ method: 'POST', url: '/api/extract-document', payload: { mimeType: 'image/png', dataBase64: b64 } });
    expect(r.statusCode).toBe(200);
  });

  it('the normal routes keep their small body limit', async () => {
    const app = await mk(vision);
    apps.push(app);
    const r = await app.inject({ method: 'POST', url: '/api/extract', payload: { text: 'x'.repeat(100_000) } });
    expect(r.statusCode).toBe(413);
  });

  it.each([
    ['unsupported type', { mimeType: 'text/plain', dataBase64: png }, 415, 'unsupported_file'],
    ['malformed body', { nope: 1 }, 400, 'bad_request'],
  ])('%s -> %i', async (_n, payload, status, code) => {
    const app = await mk(vision);
    apps.push(app);
    const r = await app.inject({ method: 'POST', url: '/api/extract-document', payload });
    expect(r.statusCode).toBe(status);
    expect(r.json().error.code).toBe(code);
  });

  it('a text-only provider gives 501 and the config says documents are off', async () => {
    const app = await mk(textOnly);
    apps.push(app);
    const r = await app.inject({ method: 'POST', url: '/api/extract-document', payload: { mimeType: 'image/png', dataBase64: png } });
    expect(r.statusCode).toBe(501);
    expect((await app.inject({ method: 'GET', url: '/api/config' })).json().documentExtractionConfigured).toBe(false);
  });

  it('config says documents are on for a vision provider', async () => {
    const app = await mk(new MockVisionProvider([]));
    apps.push(app);
    expect((await app.inject({ method: 'GET', url: '/api/config' })).json().documentExtractionConfigured).toBe(true);
  });

  it('no key: config error, no provider call', async () => {
    const app = await buildApp({ providerResolver: () => resolveProvider({}), state: SAMPLE_STATE });
    apps.push(app);
    const r = await app.inject({ method: 'POST', url: '/api/extract-document', payload: { mimeType: 'image/png', dataBase64: png } });
    expect(r.statusCode).toBe(503);
  });
});

describe('document checklist (derived from the rule files only)', () => {
  it('lists the documents the real rules name, per scheme', async () => {
    const r = await evalReal({});
    expect(r.checklist).toEqual([{ scheme: 'sample_disability', document: 'disability_certificate', status: 'unknown' }]);
  });

  it.each([
    ['nothing said', {}, 'unknown'],
    ['empty held list', { documents_held: [] }, 'unknown'],
    ['other documents only', { documents_held: ['age_proof'] }, 'unknown'],
    ['says they have it', { documents_held: ['age_proof', 'disability_certificate'] }, 'held'],
    ['says they do not have it', { documents_not_held: ['disability_certificate'] }, 'not_held'],
  ] as const)('status for %s is %s', async (_n, docs, status) => {
    const r = await evalReal(docs as Record<string, string[]>);
    expect(r.checklist.find((c) => c.document === 'disability_certificate')!.status).toBe(status);
  });

  it('comes from the rules: a different rule file gives a different checklist', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pn-checklist-'));
    try {
      const text = readFileSync(join(FIXTURE_RULES, 'fixture.pl'), 'utf8').replace('has_document(income_proof)', 'has_document(residence_proof)');
      writeFileSync(join(dir, 'x.pl'), text);
      const r = await evaluate(facts({ documents_held: ['residence_proof'] }), { rulesDir: dir, state: SAMPLE_STATE });
      expect(r.checklist).toEqual([{ scheme: 'fx_docs', document: 'residence_proof', status: 'held' }]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads documents behind helper predicates and de-duplicates them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pn-checklist-'));
    try {
      const text = [
        ':- dynamic(scheme/2). :- dynamic(scheme_rule/2). :- dynamic(holds/1). :- dynamic(rule_text/2). :- dynamic(rule_source/4). :- dynamic(has_proof/0).',
        "scheme(s, 'S').",
        'scheme_rule(s, r1). scheme_rule(s, r2).',
        "rule_text(r1, 'a'). rule_source(r1, '', '', ''). rule_text(r2, 'b'). rule_source(r2, '', '', '').",
        'has_proof :- has_document(age_proof).',
        'holds(r1) :- has_proof.',
        'holds(r2) :- has_document(age_proof).',
        'holds(r2) :- has_document(income_proof).',
      ].join('\n');
      writeFileSync(join(dir, 'x.pl'), text);
      const r = await evaluate(facts({ documents_held: [] }), { rulesDir: dir, state: SAMPLE_STATE });
      expect(r.ruleErrors).toEqual([]);
      expect(r.checklist.map((c) => c.document)).toEqual(['age_proof', 'income_proof']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('is empty for schemes whose rules name no documents', async () => {
    const d = await evalFixture({});
    expect(Object.keys(d)).toContain('fx_and');
    const r = await evaluate(facts({}), { rulesDir: FIXTURE_RULES, state: SAMPLE_STATE });
    expect(r.checklist.every((c) => c.scheme === 'fx_docs')).toBe(true);
  });

  it('does not change any decision or proof (R12.4)', async () => {
    const r = await evalReal({ age: 70, annual_income: 5, residence_state: 'Sample State', residence_years: 9, documents_held: ['age_proof'] });
    const elderly = r.decisions.find((d) => d.scheme === 'sample_elderly')!;
    expect(elderly.outcome).toBe('eligible');
    expect(Object.keys(elderly).sort()).toEqual(['disclaimer', 'label', 'missingDocuments', 'missingFacts', 'outcome', 'proof', 'scheme', 'verification']);
  });

  it('is deterministic', async () => {
    const a = await evalReal({ documents_held: ['age_proof'] });
    const b = await evalReal({ documents_held: ['age_proof'] });
    expect(JSON.stringify(a.checklist)).toBe(JSON.stringify(b.checklist));
  });

  it('is returned by the API', async () => {
    const app = await buildApp({ state: SAMPLE_STATE });
    const r = await app.inject({ method: 'POST', url: '/api/evaluate', payload: { facts: emptyFacts() } });
    expect(r.json().checklist).toEqual([{ scheme: 'sample_disability', document: 'disability_certificate', status: 'unknown' }]);
    await app.close();
  });
});

describe('stretch features stay inside the privacy rules', () => {
  it('the server has no audio route and no multipart upload', () => {
    const text = readFileSync(join(process.cwd(), 'src', 'server', 'app.ts'), 'utf8');
    expect(text).not.toMatch(/audio|multipart|speech|webm|wav/i);
  });
  it('the document route never writes or logs the file', () => {
    const text = readFileSync(join(process.cwd(), 'src', 'server', 'app.ts'), 'utf8');
    const route = text.slice(text.indexOf("'/api/extract-document'"), text.indexOf("'/api/evaluate'"));
    expect(route).not.toMatch(/console\.|writeFile|createWriteStream|log\(/);
  });
});
