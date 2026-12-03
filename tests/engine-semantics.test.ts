import { describe, it, expect } from 'vitest';
import { evalFixture, findNodes } from './helpers.ts';

describe('three-valued semantics (synthetic fixture rules)', () => {
  it('all required facts known and all rules hold -> eligible', async () => {
    const d = await evalFixture({ age: 20, annual_income: 50 });
    expect(d.fx_and.outcome).toBe('eligible');
    expect(d.fx_and.missingFacts).toEqual([]);
  });

  it('all required facts known and one rule fails -> not_eligible', async () => {
    const d = await evalFixture({ age: 5, annual_income: 50 });
    expect(d.fx_and.outcome).toBe('not_eligible');
    expect(d.fx_and.missingFacts).toEqual([]);
  });

  it('a required fact is null -> needs_info with that fact listed', async () => {
    const d = await evalFixture({ age: 20 });
    expect(d.fx_and.outcome).toBe('needs_info');
    expect(d.fx_and.missingFacts).toEqual(['annual_income']);
  });

  it('strict: a null fact plus a failing known fact stays needs_info', async () => {
    const d = await evalFixture({ age: 5 }); // age fails, income unknown
    expect(d.fx_and.outcome).toBe('needs_info');
    expect(d.fx_and.missingFacts).toEqual(['annual_income']);
  });

  it('a known 0 is a value, not unknown', async () => {
    const d = await evalFixture({ age: 0, annual_income: 0 });
    expect(d.fx_and.outcome).toBe('not_eligible'); // 0 >= 10 fails; nothing is "missing"
    expect(d.fx_and.missingFacts).toEqual([]);
  });

  it('never defaults a null number to 0 (income null does not satisfy "<= 100")', async () => {
    const d = await evalFixture({ age: 20, annual_income: null });
    expect(d.fx_and.outcome).toBe('needs_info');
  });

  it('all facts null -> every scheme that needs a fact is needs_info', async () => {
    const d = await evalFixture({});
    for (const s of ['fx_and', 'fx_or', 'fx_nested', 'fx_docs', 'fx_dup', 'fx_order', 'fx_verified', 'fx_mixed']) {
      expect(d[s].outcome, s).toBe('needs_info');
      expect(d[s].missingFacts.length, s).toBeGreaterThan(0);
    }
  });

  describe('alternative clauses (OR)', () => {
    it('one passing clause settles the rule even if the other clause needs a null fact', async () => {
      const d = await evalFixture({ age: 70, disability_percentage: null });
      expect(d.fx_or.outcome).toBe('eligible');
      expect(d.fx_or.missingFacts).toEqual([]);
    });
    it('passes through the second clause when the first has a null fact', async () => {
      const d = await evalFixture({ age: null, disability_percentage: 50 });
      expect(d.fx_or.outcome).toBe('eligible');
    });
    it('no passing clause and one unknown clause -> needs_info', async () => {
      const d = await evalFixture({ age: 30, disability_percentage: null });
      expect(d.fx_or.outcome).toBe('needs_info');
      expect(d.fx_or.missingFacts).toEqual(['disability_percentage']);
    });
    it('every clause fails with known facts -> not_eligible', async () => {
      const d = await evalFixture({ age: 30, disability_percentage: 10 });
      expect(d.fx_or.outcome).toBe('not_eligible');
    });
    it('both clauses unknown lists both facts in schema order', async () => {
      const d = await evalFixture({});
      expect(d.fx_or.missingFacts).toEqual(['age', 'disability_percentage']);
    });
  });

  describe('facts behind helper predicates', () => {
    it('null fact needed only inside a helper is detected', async () => {
      const d = await evalFixture({ age: null });
      expect(d.fx_nested.outcome).toBe('needs_info');
      expect(d.fx_nested.missingFacts).toEqual(['age']);
    });
    it('known facts evaluate through the helper', async () => {
      expect((await evalFixture({ age: 18 })).fx_nested.outcome).toBe('eligible');
      expect((await evalFixture({ age: 17 })).fx_nested.outcome).toBe('not_eligible');
    });
  });

  describe('documents are three-valued per document', () => {
    it('nothing said about documents: unknown, with the document named', async () => {
      const d = await evalFixture({ documents_held: null, documents_not_held: null });
      expect(d.fx_docs.outcome).toBe('needs_info');
      expect(d.fx_docs.missingFacts).toEqual(['documents_held']);
      expect(d.fx_docs.missingDocuments).toEqual(['income_proof']);
    });
    it('a list of other documents does not mean this one is absent', async () => {
      const d = await evalFixture({ documents_held: ['age_proof'] });
      expect(d.fx_docs.outcome).toBe('needs_info');
      expect(d.fx_docs.missingDocuments).toEqual(['income_proof']);
    });
    it('an empty held list does not mean the document is absent', async () => {
      const d = await evalFixture({ documents_held: [] });
      expect(d.fx_docs.outcome).toBe('needs_info');
    });
    it('held -> eligible; said not held -> not_eligible', async () => {
      expect((await evalFixture({ documents_held: ['income_proof'] })).fx_docs.outcome).toBe('eligible');
      const no = await evalFixture({ documents_not_held: ['income_proof'] });
      expect(no.fx_docs.outcome).toBe('not_eligible');
      expect(no.fx_docs.missingDocuments).toEqual([]);
    });
    it('a known document adds no missing document', async () => {
      const d = await evalFixture({ documents_held: ['income_proof'], documents_not_held: ['age_proof'] });
      expect(d.fx_docs.missingFacts).toEqual([]);
      expect(d.fx_docs.missingDocuments).toEqual([]);
    });
    it('the proof names the document and the answer', async () => {
      const yes = await evalFixture({ documents_held: ['income_proof'] });
      const node = findNodes(yes.fx_docs.proof, (n) => n.kind === 'document')[0];
      expect(node.document).toEqual({ id: 'income_proof', status: 'held' });
      const unknown = await evalFixture({});
      const miss = findNodes(unknown.fx_docs.proof, (n) => n.kind === 'missing_fact')[0];
      expect(miss.missingDocuments).toEqual(['income_proof']);
    });
  });

  describe('missing-facts list', () => {
    it('has no duplicates when two rules need the same fact', async () => {
      const d = await evalFixture({});
      expect(d.fx_dup.missingFacts).toEqual(['age']);
    });
    it('is in schema order, not rule order', async () => {
      const d = await evalFixture({});
      // rules are listed income, state, age. Schema order is age, annual_income, residence_state.
      expect(d.fx_order.missingFacts).toEqual(['age', 'annual_income', 'residence_state']);
    });
    it('lists only the facts that are actually null', async () => {
      const d = await evalFixture({ age: 20, residence_state: 'Sample State' });
      expect(d.fx_order.missingFacts).toEqual(['annual_income']);
    });
    it('contains only schema field names', async () => {
      const d = await evalFixture({});
      for (const dec of Object.values(d)) {
        for (const m of dec.missingFacts) expect(typeof m).toBe('string');
      }
    });
  });

  describe('proof shows what is missing', () => {
    it('names the rule and the missing fact', async () => {
      const d = await evalFixture({ age: 20 });
      const unknownRules = findNodes(d.fx_and.proof, (n) => n.kind === 'rule' && n.status === 'unknown');
      expect(unknownRules.map((n) => n.ruleId)).toEqual(['r_and_income']);
      const missing = findNodes(d.fx_and.proof, (n) => n.kind === 'missing_fact');
      expect(missing.map((n) => n.missing)).toEqual([['annual_income']]);
    });
    it('every decision carries a proof tree whose root is the scheme', async () => {
      const d = await evalFixture({ age: 20 });
      for (const dec of Object.values(d)) {
        expect(dec.proof.kind).toBe('scheme');
        expect(dec.proof.children.length).toBeGreaterThan(0);
      }
    });
    it('shows the comparison and the values used', async () => {
      const d = await evalFixture({ age: 20, annual_income: 50 });
      const cmp = findNodes(d.fx_and.proof, (n) => n.kind === 'comparison').map((n) => n.goal);
      expect(cmp).toContain('20 >= 10');
      expect(cmp).toContain('50 =< 100');
    });
  });

  describe('verification flag', () => {
    it('is verified only when every rule has a complete source', async () => {
      const d = await evalFixture({ age: 20 });
      expect(d.fx_verified.verification).toBe('verified');
      const rule = findNodes(d.fx_verified.proof, (n) => n.kind === 'rule')[0];
      expect(rule.unverified).toBe(false);
      expect(rule.source).toEqual({ document: 'Test Order 1', section: 'Section 2', date: '2000-01-01' });
    });
    it('is unverified when any source field is empty', async () => {
      const d = await evalFixture({ age: 20, annual_income: 10 });
      expect(d.fx_mixed.verification).toBe('unverified');
      const rules = findNodes(d.fx_mixed.proof, (n) => n.kind === 'rule');
      expect(rules.find((r) => r.ruleId === 'r_mix_ok')!.unverified).toBe(false);
      expect(rules.find((r) => r.ruleId === 'r_mix_partial')!.unverified).toBe(true);
    });
    it('is unverified when the source is empty', async () => {
      const d = await evalFixture({ age: 20, annual_income: 10 });
      expect(d.fx_and.verification).toBe('unverified');
    });
  });

  it('state rule: mismatch fails, null is unknown, match (any case/spacing) passes', async () => {
    expect((await evalFixture({ residence_state: 'Other State' })).fx_order.proof.children
      .find((r) => r.ruleId === 'r_ord_state')!.status).toBe('fail');
    expect((await evalFixture({ residence_state: null })).fx_order.proof.children
      .find((r) => r.ruleId === 'r_ord_state')!.status).toBe('unknown');
    expect((await evalFixture({ residence_state: '  sample   STATE ' })).fx_order.proof.children
      .find((r) => r.ruleId === 'r_ord_state')!.status).toBe('pass');
  });
});
