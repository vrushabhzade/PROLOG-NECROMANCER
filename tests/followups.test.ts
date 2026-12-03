import { describe, it, expect } from 'vitest';
import { QUESTION_TEMPLATES, applyDocumentAnswer, documentQuestion, followUps } from '../src/core/followups.ts';
import { emptyFacts } from '../src/core/validate.ts';
import { FACT_FIELDS } from '../src/generated/fields.ts';
import { evalFixture, evalReal } from './helpers.ts';

describe('follow-up questions', () => {
  it('has a fixed template for every schema field', () => {
    expect(Object.keys(QUESTION_TEMPLATES).sort()).toEqual([...FACT_FIELDS].sort());
  });

  it('are exactly the union of missing facts, in schema order', async () => {
    const r = await evalReal({});
    const union = new Set(r.decisions.flatMap((d) => d.missingFacts));
    const q = followUps(r.decisions);
    expect(q.map((x) => x.field)).toEqual(FACT_FIELDS.filter((f) => union.has(f)));
    expect(q.map((x) => x.field)).toEqual(['age', 'annual_income', 'residence_state', 'residence_years', 'disability_percentage', 'marital_status', 'documents_held']);
  });

  it('never ask about a fact that is already known', async () => {
    const r = await evalReal({ age: 70, annual_income: 5, residence_state: 'Sample State' });
    const fields = followUps(r.decisions).map((q) => q.field);
    expect(fields).not.toContain('age');
    expect(fields).not.toContain('annual_income');
    expect(fields).not.toContain('residence_state');
  });

  it('never ask about a field no scheme needs (category is not used by the placeholder rules)', async () => {
    const r = await evalReal({});
    expect(followUps(r.decisions).map((q) => q.field)).not.toContain('category');
  });

  it('ask nothing when no scheme is needs_info', async () => {
    const r = await evalReal({
      age: 5, annual_income: 9e6, residence_state: 'Other', residence_years: 0,
      marital_status: 'single', disability_percentage: 1, documents_not_held: ['disability_certificate'],
    });
    expect(r.decisions.every((d) => d.outcome !== 'needs_info')).toBe(true);
    expect(followUps(r.decisions)).toEqual([]);
  });

  it('carry enum options and numeric limits from the schema', async () => {
    const r = await evalReal({});
    const byField = Object.fromEntries(followUps(r.decisions).map((q) => [q.field, q]));
    expect(byField.marital_status.kind).toBe('enum');
    expect(byField.marital_status.options).toEqual(['single', 'married', 'widowed', 'divorced', 'separated']);
    expect(byField.disability_percentage.max).toBe(100);
    expect(byField.documents_held.kind).toBe('yesno');
    expect(byField.documents_held.document).toBe('disability_certificate');
  });

  it('use fixed template text, not model output', async () => {
    const r = await evalFixture({});
    for (const q of followUps(Object.values(r))) {
      expect(q.question).toBe(q.document ? documentQuestion(q.document) : QUESTION_TEMPLATES[q.field]);
    }
  });

  it('answering the last missing fact removes the question and settles the outcome', async () => {
    const base = { age: 70, annual_income: 5, residence_state: 'Sample State' };
    const before = await evalReal(base);
    const elderlyBefore = before.decisions.find((d) => d.scheme === 'sample_elderly')!;
    expect(elderlyBefore.outcome).toBe('needs_info');
    expect(followUps([elderlyBefore]).map((q) => q.field)).toEqual(['residence_years']);

    const after = await evalReal({ ...base, residence_years: 6 });
    const elderlyAfter = after.decisions.find((d) => d.scheme === 'sample_elderly')!;
    expect(elderlyAfter.outcome).toBe('eligible');
    expect(followUps([elderlyAfter])).toEqual([]);
  });
  it('ask one yes/no question per document the rules need and the text did not mention', async () => {
    const r = await evalReal({ documents_held: ['age_proof'] });
    const docs = followUps(r.decisions).filter((q) => q.kind === 'yesno');
    expect(docs.map((q) => q.document)).toEqual(['disability_certificate']);
    expect(docs[0].question).toMatch(/^Do you have a disability certificate\?/);
  });

  it('ask no document question once the document is known either way', async () => {
    for (const f of [{ documents_held: ['disability_certificate'] }, { documents_not_held: ['disability_certificate'] }]) {
      const r = await evalReal(f);
      expect(followUps(r.decisions).some((q) => q.kind === 'yesno')).toBe(false);
    }
  });

  it('a yes or no answer moves the document into the right list, never both', () => {
    const yes = applyDocumentAnswer({ ...emptyFacts(), documents_not_held: ['disability_certificate'] }, 'disability_certificate', true);
    expect(yes.documents_held).toEqual(['disability_certificate']);
    expect(yes.documents_not_held).toEqual([]);
    const no = applyDocumentAnswer({ ...emptyFacts(), documents_held: ['age_proof', 'disability_certificate'] }, 'disability_certificate', false);
    expect(no.documents_held).toEqual(['age_proof']);
    expect(no.documents_not_held).toEqual(['disability_certificate']);
  });
});