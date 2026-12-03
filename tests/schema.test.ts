import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { generateAll } from '../scripts/gen-lib.ts';
import { validateFacts, emptyFacts } from '../src/core/validate.ts';

const full = {
  age: 70,
  annual_income: 50000,
  residence_state: 'Sample State',
  residence_years: 10,
  category: 'elderly',
  disability_percentage: 0,
  marital_status: 'married',
  documents_held: ['age_proof'],
  documents_not_held: ['income_proof'],
};

function withField(name: string, value: unknown) {
  return { ...full, [name]: value };
}

describe('fact schema', () => {
  it('accepts a complete object', () => {
    expect(validateFacts(full).ok).toBe(true);
  });

  it('accepts every field null', () => {
    expect(validateFacts(emptyFacts()).ok).toBe(true);
  });

  it.each([
    ['age', 0, true],
    ['age', 130, true],
    ['age', 131, false],
    ['age', -1, false],
    ['age', 70.5, false],
    ['annual_income', 0, true],
    ['annual_income', -1, false],
    ['residence_years', -0.5, false],
    ['residence_years', 2.5, true],
    ['disability_percentage', 0, true],
    ['disability_percentage', 100, true],
    ['disability_percentage', 101, false],
    ['disability_percentage', -1, false],
    ['category', 'elderly', true],
    ['category', 'student', false],
    ['marital_status', 'widowed', true],
    ['marital_status', 'complicated', false],
    ['age', '70', false],
    ['residence_state', '', false],
  ])('%s = %j valid=%s', (field, value, valid) => {
    expect(validateFacts(withField(field, value)).ok).toBe(valid);
  });

  it('rejects an unknown field', () => {
    const r = validateFacts({ ...full, eligible: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field)).toContain('eligible');
  });

  it('rejects a missing key (null must be explicit)', () => {
    const { age: _age, ...rest } = full;
    const r = validateFacts(rest);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0].field).toBe('age');
  });

  it('rejects non-objects', () => {
    for (const bad of [null, 5, 'x', [], undefined]) expect(validateFacts(bad).ok).toBe(false);
  });

  it('treats an empty documents_held differently from null', () => {
    const empty = validateFacts(withField('documents_held', []));
    const unknown = validateFacts(withField('documents_held', null));
    expect(empty.ok && unknown.ok).toBe(true);
    if (empty.ok && unknown.ok) {
      expect(empty.facts.documents_held).toEqual([]);
      expect(unknown.facts.documents_held).toBeNull();
    }
  });

  it('rejects an unknown document id in either list', () => {
    expect(validateFacts(withField('documents_held', ['made_up_doc'])).ok).toBe(false);
    expect(validateFacts(withField('documents_not_held', ['made_up_doc'])).ok).toBe(false);
  });

  it('rejects a document listed as both held and not held (the text contradicts itself)', () => {
    const r = validateFacts({ ...full, documents_held: ['age_proof'], documents_not_held: ['age_proof'] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field)).toContain('documents_not_held');
  });

  it('accepts held and not-held lists that do not overlap, and both null', () => {
    expect(validateFacts({ ...full, documents_held: ['age_proof'], documents_not_held: ['income_proof'] }).ok).toBe(true);
    expect(validateFacts({ ...full, documents_held: null, documents_not_held: null }).ok).toBe(true);
  });

  it('rejects duplicate document ids and bad id format', () => {
    expect(validateFacts(withField('documents_held', ['age_proof', 'age_proof'])).ok).toBe(false);
    expect(validateFacts(withField('documents_held', ['Age Proof'])).ok).toBe(false);
  });

  it('returns a frozen copy', () => {
    const r = validateFacts(full);
    expect(r.ok && Object.isFrozen(r.facts)).toBe(true);
  });
});

describe('generated files', () => {
  it('are up to date with the schema (npm run gen is idempotent)', async () => {
    const files = await generateAll(process.cwd());
    for (const f of files) {
      expect(readFileSync(f.path, 'utf8'), `${f.path} is stale, run npm run gen`).toBe(f.content);
    }
  });
});
