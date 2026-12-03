import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, loadRules, readRuleFiles } from '../src/core/engine.ts';
import { buildLintContext, lintRuleFile, type LintContext } from '../src/core/lint.ts';

const coreText = readFileSync(join(ROOT, 'engine', 'core.pl'), 'utf8');
let ctx: LintContext;
beforeAll(async () => {
  ctx = await buildLintContext(coreText);
});

const header = `
:- dynamic(scheme/2).
:- dynamic(scheme_rule/2).
:- dynamic(holds/1).
:- dynamic(rule_text/2).
:- dynamic(rule_source/4).
`;
function file(opts: { body?: string; extra?: string; omit?: string[] } = {}): string {
  const omit = new Set(opts.omit ?? []);
  return [
    header,
    omit.has('scheme') ? '' : "scheme(s1, 'S').",
    omit.has('scheme_rule') ? '' : 'scheme_rule(s1, r1).',
    omit.has('rule_text') ? '' : "rule_text(r1, 'T').",
    omit.has('rule_source') ? '' : "rule_source(r1, '', '', '').",
    `holds(r1) :- ${opts.body ?? 'fact(age, A), A >= 3'}.`,
    opts.extra ?? '',
  ].join('\n');
}

describe('rule linter', () => {
  it('accepts a minimal valid file', async () => {
    const r = await lintRuleFile(file(), ctx);
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.schemeIds).toEqual(['s1']);
    expect(r.ruleIds).toEqual(['r1']);
  });

  const bad: [string, string, string][] = [
    ['syntax error', file({ body: 'fact(age, A' }), 'syntax error'],
    ['predicate not declared dynamic', file({ extra: 'helper(1).' }), 'helper/1 must be declared'],
    ['defining a reserved host predicate', file({ extra: ':- dynamic(fact/2).\nfact(age, 99).' }), 'fact/2 is reserved'],
    ['defining a core.pl predicate', file({ extra: ':- dynamic(eval_all/1).\neval_all(x).' }), 'eval_all/1 is reserved'],
    ['disjunction', file({ body: 'fact(age, A), (A >= 3 ; A < 1)' }), ';/2'],
    ['negation', file({ body: 'fact(age, A), \\+ A > 5' }), '\\+/1'],
    ['cut', file({ body: 'fact(age, A), !, A >= 1' }), '!/0'],
    ['assert in a body', file({ body: 'fact(age, A), assertz(foo(A))' }), 'assertz/1'],
    ['variable as goal', file({ body: 'fact(age, A), G' }), 'call/1'], // tau parses a variable goal as call(G)
    ['unknown fact field', file({ body: 'fact(height, H), H > 1' }), 'fact schema'],
    ['non-atom fact name', file({ body: 'fact(F, 1)' }), 'fact schema'],
    ['unknown document id', file({ body: 'has_document(nope_doc)' }), 'vocabulary'],
    ['non-atom document id', file({ body: 'has_document(D)' }), 'needs a document id atom'],
    ['reading documents_held directly', file({ body: 'fact(documents_held, D), member(age_proof, D)' }), 'use has_document/1'],
    ['reading documents_not_held directly', file({ body: 'fact(documents_not_held, D)' }), 'use has_document/1'],
    ['defining has_document', file({ extra: ':- dynamic(has_document/1).\nhas_document(age_proof).' }), 'has_document/1 is reserved'],
    [
      'recursion',
      file({ body: 'a', extra: ':- dynamic(a/0).\n:- dynamic(b/0).\na :- b.\nb :- a.' }),
      'recursion',
    ],
    ['call to undefined predicate', file({ body: 'mystery(1)' }), 'mystery/1'],
    ['calling a structural predicate', file({ body: 'holds(r1)' }), 'must not call holds/1'],
    ['scheme_rule without holds', file({ extra: 'scheme_rule(s1, r2).' }), 'no holds/1 clause'],
    ['holds not listed in scheme_rule', file({ extra: "holds(r3) :- fact(age, A), A > 1.\nrule_text(r3, 'x').\nrule_source(r3, '', '', '')." }), 'not listed in scheme_rule/2'],
    ['missing rule_text', file({ omit: ['rule_text'] }), 'exactly one rule_text/2'],
    ['missing rule_source', file({ omit: ['rule_source'] }), 'exactly one rule_source/4'],
    ['two rule_source for one rule', file({ extra: "rule_source(r1, 'd', 's', '2000-01-01')." }), 'exactly one rule_source/4'],
    ['non-atom source field', file({ omit: ['rule_source'], extra: "rule_source(r1, 5, '', '')." }), 'rule_source/4 must be a fact with atom'],
    ['no scheme declared', file({ omit: ['scheme', 'scheme_rule'] }), 'no scheme/2'],
    ['scheme_rule names unknown scheme', file({ extra: 'scheme_rule(other, r1).' }), 'unknown scheme'],
    ['scheme declared twice', file({ extra: "scheme(s1, 'again')." }), 'declared twice'],
  ];
  it.each(bad)('rejects: %s', async (_name, text, expected) => {
    const r = await lintRuleFile(text, ctx);
    expect(r.ok).toBe(false);
    expect(r.issues.join('\n')).toContain(expected);
  });

  it('the shipped rule files all pass lint', async () => {
    const files = readRuleFiles(join(ROOT, 'rules'));
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const f of files) {
      const r = await lintRuleFile(f.text, ctx);
      expect(r.issues, f.name).toEqual([]);
    }
  });

  it('cross-file duplicates are reported and the later file is skipped', async () => {
    const a = { name: 'a.pl', text: file() };
    const b = { name: 'b.pl', text: file() };
    const r = await loadRules([a, b], coreText);
    expect(r.valid.map((f) => f.name)).toEqual(['a.pl']);
    expect(r.errors.map((e) => e.file)).toEqual(['b.pl']);
    expect(r.errors[0].issues.join('\n')).toContain('already declared in a.pl');
  });
});
