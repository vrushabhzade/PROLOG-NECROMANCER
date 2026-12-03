// Every rule has a complete source or is flagged UNVERIFIED (R11.3).
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../src/core/engine.ts';
import { presentRule, UNVERIFIED_BADGE } from '../src/core/presentation.ts';
import type { ProofNode } from '../src/core/types.ts';
import { evalFixture, evalReal, findNodes } from './helpers.ts';

/** Independent read of rule_source/4 facts straight from the .pl text. */
function sourcesFromText(dir: string): Map<string, { document: string; section: string; date: string }> {
  const out = new Map<string, { document: string; section: string; date: string }>();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.pl'))) {
    const text = readFileSync(join(dir, name), 'utf8');
    for (const m of text.matchAll(/^rule_source\(\s*(\w+)\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*\)\./gm)) {
      out.set(m[1], { document: m[2], section: m[3], date: m[4] });
    }
  }
  return out;
}

const isComplete = (s: { document: string; section: string; date: string }) => s.document !== '' && s.section !== '' && s.date !== '';

function ruleNodes(decisions: { proof: ProofNode }[]): ProofNode[] {
  return decisions.flatMap((d) => findNodes(d.proof, (n) => n.kind === 'rule'));
}

describe('rule sources', () => {
  const declared = sourcesFromText(join(ROOT, 'rules'));

  it('every rule in rules/*.pl has a rule_source fact', async () => {
    const holds = readdirSync(join(ROOT, 'rules'))
      .filter((n) => n.endsWith('.pl'))
      .flatMap((n) => [...readFileSync(join(ROOT, 'rules', n), 'utf8').matchAll(/^holds\((\w+)\)/gm)].map((m) => m[1]));
    expect(holds.length).toBeGreaterThanOrEqual(10);
    for (const id of new Set(holds)) expect(declared.has(id), `${id} has no rule_source`).toBe(true);
  });

  it('every rule is either fully sourced or flagged unverified, with the badge', async () => {
    const r = await evalReal({});
    const nodes = ruleNodes(r.decisions);
    expect(nodes.length).toBeGreaterThanOrEqual(10);
    for (const n of nodes) {
      const complete = n.source ? isComplete(n.source) : false;
      expect(complete || n.unverified === true, `${n.ruleId} is neither sourced nor flagged`).toBe(true);
      expect(presentRule(n).badge === UNVERIFIED_BADGE, `${n.ruleId} badge`).toBe(!complete);
    }
  });

  it('the flagged set equals exactly the set of rules with an empty or incomplete source', async () => {
    const r = await evalReal({});
    const flagged = new Set(ruleNodes(r.decisions).filter((n) => n.unverified).map((n) => n.ruleId));
    const expected = new Set([...declared].filter(([, s]) => !isComplete(s)).map(([id]) => id));
    expect(flagged).toEqual(expected);
  });

  it('the shipped placeholder rules are all unverified, so no scheme result is verified', async () => {
    const r = await evalReal({});
    expect(r.decisions.length).toBe(3);
    for (const d of r.decisions) expect(d.verification).toBe('unverified');
    for (const [id, s] of declared) expect(isComplete(s), `${id} unexpectedly has a source`).toBe(false);
  });

  it('every placeholder value is labeled UNVERIFIED in the rule file', () => {
    for (const name of readdirSync(join(ROOT, 'rules')).filter((n) => n.endsWith('.pl'))) {
      const text = readFileSync(join(ROOT, 'rules', name), 'utf8');
      const paramLines = text.split(/\r?\n/).filter((l) => /^\w+\(\w+,\s*[\d.]+\)\./.test(l));
      expect(paramLines.length, name).toBeGreaterThan(0);
      for (const l of paramLines) expect(l, `${name}: ${l}`).toMatch(/UNVERIFIED/);
    }
  });

  it('a partly filled source still counts as unverified (fixture, date missing)', async () => {
    const d = await evalFixture({ age: 20, annual_income: 10 });
    const partial = findNodes(d.fx_mixed.proof, (n) => n.ruleId === 'r_mix_partial')[0];
    expect(partial.source).toEqual({ document: 'Test Order 1', section: 'Section 3', date: '' });
    expect(partial.unverified).toBe(true);
    expect(presentRule(partial).badge).toBe(UNVERIFIED_BADGE);
    expect(presentRule(partial).citation).toBe('Test Order 1, Section 3');
  });

  it('a complete source shows its citation and no badge', async () => {
    const d = await evalFixture({ age: 20 });
    const ok = findNodes(d.fx_verified.proof, (n) => n.kind === 'rule')[0];
    expect(presentRule(ok)).toEqual({ badge: null, citation: 'Test Order 1, Section 2, 2000-01-01' });
  });
});
