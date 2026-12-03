import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate, ROOT } from '../src/core/engine.ts';
import { EngineLimitError, InvalidFactsError } from '../src/core/errors.ts';
import type { ValidatedFacts } from '../src/core/validate.ts';
import { evalReal, facts, FIXTURE_RULES, SAMPLE_STATE, findNodes } from './helpers.ts';

describe('engine core', () => {
  it('loads all three shipped schemes and declares predicates dynamic', async () => {
    const r = await evalReal({});
    expect(r.ruleErrors).toEqual([]);
    expect(r.decisions.map((d) => d.scheme).sort()).toEqual(['sample_disability', 'sample_elderly', 'sample_widow']);
    for (const name of readdirSync(join(ROOT, 'rules')).filter((n) => n.endsWith('.pl'))) {
      const text = readFileSync(join(ROOT, 'rules', name), 'utf8');
      expect(text, name).toMatch(/:- dynamic\(holds\/1\)\./);
      expect(text, name).toMatch(/UNVERIFIED/);
    }
  });

  it('a proof tree comes with every decision', async () => {
    const r = await evalReal({ age: 70 });
    for (const d of r.decisions) {
      expect(d.proof).toBeTruthy();
      expect(d.proof.kind).toBe('scheme');
    }
  });

  it('is deterministic: identical input gives identical JSON', async () => {
    const f = { age: 70, annual_income: 5, residence_state: SAMPLE_STATE };
    const a = await evalReal(f);
    const b = await evalReal(f);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('isolates sessions: facts from one evaluation never leak into the next', async () => {
    const first = await evalReal({ age: 70, annual_income: 5, residence_state: SAMPLE_STATE, residence_years: 9 });
    expect(first.decisions.find((d) => d.scheme === 'sample_elderly')!.outcome).toBe('eligible');
    const second = await evalReal({});
    const elderly = second.decisions.find((d) => d.scheme === 'sample_elderly')!;
    expect(elderly.outcome).toBe('needs_info');
    expect(elderly.missingFacts).toEqual(['age', 'annual_income', 'residence_state', 'residence_years']);
  });

  it('raises EngineLimitError when the step limit is exceeded, with no outcome', async () => {
    await expect(evalReal({ age: 70 }, { stepLimit: 50 })).rejects.toBeInstanceOf(EngineLimitError);
  });

  it('throws InvalidFactsError for facts that bypass validation (cast)', async () => {
    const bad = { age: 'seventy', eligible: true } as unknown as ValidatedFacts;
    await expect(evaluate(bad, { state: SAMPLE_STATE })).rejects.toBeInstanceOf(InvalidFactsError);
    await expect(evaluate(undefined as unknown as ValidatedFacts)).rejects.toBeInstanceOf(InvalidFactsError);
  });

  it('cannot be injected through a free-text value', async () => {
    const evil = "x'). fact(age, 999). unknown_fact(annual_income). fact(residence_state, 'y";
    const r = await evalReal({ age: 70, annual_income: 5, residence_state: evil });
    const elderly = r.decisions.find((d) => d.scheme === 'sample_elderly')!;
    const ageFacts = findNodes(elderly.proof, (n) => n.kind === 'applicant_fact' && n.goal.startsWith('age'));
    expect(ageFacts.every((n) => n.goal === 'age = 70')).toBe(true);
    expect(elderly.missingFacts).toEqual(['residence_years']); // income was not turned into unknown
    // the odd state simply does not match the covered state
    const stateRule = elderly.proof.children.find((c) => c.ruleId === 'r_elderly_state')!;
    expect(stateRule.status).toBe('fail');
  });

  it('reports a bad rule file by name, skips it, and still evaluates other files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pn-rules-'));
    try {
      writeFileSync(join(dir, 'a_good.pl'), readFileSync(join(FIXTURE_RULES, 'fixture.pl'), 'utf8'));
      writeFileSync(join(dir, 'b_bad.pl'), 'holds(r1) :- fact(age, A.\n');
      const r = await evaluate(facts({ age: 20, annual_income: 5 }), { rulesDir: dir, state: SAMPLE_STATE });
      expect(r.ruleErrors.map((e) => e.file)).toEqual(['b_bad.pl']);
      expect(r.ruleErrors[0].issues[0]).toMatch(/syntax error/);
      expect(r.decisions.some((d) => d.scheme === 'fx_and')).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns no decisions (not a guess) when there are no valid rule files', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pn-rules-'));
    try {
      writeFileSync(join(dir, 'bad.pl'), 'nonsense(.\n');
      const r = await evaluate(facts({ age: 20 }), { rulesDir: dir, state: SAMPLE_STATE });
      expect(r.decisions).toEqual([]);
      expect(r.ruleErrors).toHaveLength(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
