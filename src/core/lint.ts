// Lints one rule file before it is used. No decision logic here, only structure checks.
import { consult, createSession, isNumber, isVariable, type TauTerm } from './prolog-bridge.ts';
import { FACT_FIELDS, DOCUMENT_IDS } from '../generated/fields.ts';

export interface LintContext {
  /** Predicate indicators that rule files must not define (core.pl, host facts, built-ins). */
  reserved: Set<string>;
  factFields: Set<string>;
  documentIds: Set<string>;
}

export interface LintResult {
  ok: boolean;
  issues: string[];
  schemeIds: string[];
  ruleIds: string[];
}

/** Predicates a rule file is expected to define. */
const STRUCTURAL = new Set(['scheme/2', 'scheme_rule/2', 'holds/1', 'rule_text/2', 'rule_source/4']);
/** Host-supplied predicates a rule body may call. */
const HOST_CALLABLE = new Set(['configured_state/1']);
const CMP_OPS = new Set(['>=', '=<', '<', '>', '=:=', '=\\=', '==', '\\==']);
/** Fact fields rules must not read directly. Documents are asked about with has_document/1. */
const DOCUMENT_FIELDS = new Set(['documents_held', 'documents_not_held']);

const BUILTIN_RESERVED = [
  'has_document/1',
  'doc_order/2',
  'fact/2',
  'unknown_fact/1',
  'configured_state/1',
  'field_order/2',
  'member/2',
  'true/0',
  ',/2',
  ';/2',
  '->/2',
  '\\+/1',
  '!/0',
  'call/1',
  'assert/1',
  'asserta/1',
  'assertz/1',
  'retract/1',
  'findall/3',
  'consult/1',
  ...[...CMP_OPS].map((o) => `${o}/2`),
];

export async function buildLintContext(coreText: string): Promise<LintContext> {
  const s = createSession();
  await consult(s, coreText);
  const reserved = new Set<string>(BUILTIN_RESERVED);
  for (const k of Object.keys(s.rules)) if (!STRUCTURAL.has(k)) reserved.add(k);
  return {
    reserved,
    factFields: new Set<string>(FACT_FIELDS),
    documentIds: new Set<string>(DOCUMENT_IDS),
  };
}

function ind(t: TauTerm): string {
  return `${t.id}/${t.args?.length ?? 0}`;
}
function isAtom(t: TauTerm | undefined): boolean {
  return !!t && !isVariable(t) && !isNumber(t) && (t.args?.length ?? 0) === 0;
}
function isTrue(t: TauTerm | null | undefined): boolean {
  return !t || (t.id === 'true' && (t.args?.length ?? 0) === 0);
}

export async function lintRuleFile(text: string, ctx: LintContext): Promise<LintResult> {
  const issues: string[] = [];
  const result: LintResult = { ok: false, issues, schemeIds: [], ruleIds: [] };
  const s = createSession();
  try {
    await consult(s, text);
  } catch (e) {
    issues.push(`syntax error: ${(e as Error).message}`);
    return result;
  }

  const defined = new Set<string>();
  for (const [k, rules] of Object.entries(s.rules)) if (rules.length > 0) defined.add(k);

  // Definitions: not reserved, declared dynamic.
  for (const k of defined) {
    if (ctx.reserved.has(k)) issues.push(`${k} is reserved and must not be defined in a rule file`);
    else if (s.public_predicates[k] !== true) issues.push(`${k} must be declared with :- dynamic(${k}).`);
  }

  // Body walk with call graph.
  const calls = new Map<string, Set<string>>();
  const walk = (goal: TauTerm, owner: string): void => {
    if (isVariable(goal)) {
      issues.push(`${owner}: a variable used as a goal is not allowed`);
      return;
    }
    const id = goal.id as string;
    const args = goal.args ?? [];
    if (id === ',' && args.length === 2) {
      walk(args[0], owner);
      walk(args[1], owner);
      return;
    }
    if (id === 'true' && args.length === 0) return;
    if (id === 'fact' && args.length === 2) {
      const f = args[0];
      if (!isAtom(f) || !ctx.factFields.has(f.id as string)) {
        issues.push(`${owner}: fact/2 must name a field from the fact schema`);
      } else if (DOCUMENT_FIELDS.has(f.id as string)) {
        // Reading a document list directly would treat "not mentioned" as "not held".
        issues.push(`${owner}: use has_document/1 for documents, not fact(${f.id}, _)`);
      }
      return;
    }
    if (CMP_OPS.has(id) && args.length === 2) return;
    if (id === 'has_document' && args.length === 1) {
      const d = args[0];
      if (!isAtom(d)) issues.push(`${owner}: has_document/1 needs a document id atom`);
      else if (!ctx.documentIds.has(d.id as string)) {
        issues.push(`${owner}: has_document/1 uses a document id that is not in schema/vocabulary.json`);
      }
      return;
    }
    const k = ind(goal);
    if (HOST_CALLABLE.has(k)) return;
    if (STRUCTURAL.has(k)) {
      issues.push(`${owner}: must not call ${k}`);
      return;
    }
    if (defined.has(k) && !ctx.reserved.has(k)) {
      if (!calls.has(owner)) calls.set(owner, new Set());
      calls.get(owner)!.add(k);
      return;
    }
    issues.push(`${owner}: goal ${k} is not allowed or not defined in this file`);
  };
  for (const [k, rules] of Object.entries(s.rules)) {
    for (const r of rules) if (!isTrue(r.body)) walk(r.body as TauTerm, k);
  }

  // Recursion check.
  const state = new Map<string, 1 | 2>();
  const visit = (k: string, path: string[]): void => {
    if (state.get(k) === 2) return;
    if (state.get(k) === 1) {
      issues.push(`recursion is not allowed: ${[...path, k].join(' -> ')}`);
      return;
    }
    state.set(k, 1);
    for (const n of calls.get(k) ?? []) visit(n, [...path, k]);
    state.set(k, 2);
  };
  for (const k of calls.keys()) visit(k, []);

  // Structural predicates.
  const clauses = (k: string) => s.rules[k] ?? [];
  const schemeIds: string[] = [];
  for (const r of clauses('scheme/2')) {
    const [id, label] = r.head.args ?? [];
    if (!isTrue(r.body)) issues.push('scheme/2 must be a fact');
    if (!isAtom(id) || !isAtom(label)) issues.push('scheme/2 arguments must be atoms');
    else if (schemeIds.includes(id.id as string)) issues.push(`scheme ${id.id} is declared twice`);
    else schemeIds.push(id.id as string);
  }
  if (schemeIds.length === 0) issues.push('the file declares no scheme/2');

  const holdsIds: string[] = [];
  for (const r of clauses('holds/1')) {
    const id = (r.head.args ?? [])[0];
    if (!isAtom(id)) issues.push('holds/1 argument must be an atom rule id');
    else if (!holdsIds.includes(id.id as string)) holdsIds.push(id.id as string);
  }

  const referenced = new Set<string>();
  for (const r of clauses('scheme_rule/2')) {
    const [sc, ru] = r.head.args ?? [];
    if (!isTrue(r.body)) issues.push('scheme_rule/2 must be a fact');
    if (!isAtom(sc) || !isAtom(ru)) {
      issues.push('scheme_rule/2 arguments must be atoms');
      continue;
    }
    if (!schemeIds.includes(sc.id as string)) issues.push(`scheme_rule names unknown scheme ${sc.id}`);
    if (!holdsIds.includes(ru.id as string)) issues.push(`rule ${ru.id} is listed in scheme_rule/2 but has no holds/1 clause`);
    referenced.add(ru.id as string);
  }
  for (const id of holdsIds) {
    if (!referenced.has(id)) issues.push(`rule ${id} has a holds/1 clause but is not listed in scheme_rule/2`);
    const texts = clauses('rule_text/2').filter((r) => (r.head.args ?? [])[0]?.id === id);
    const sources = clauses('rule_source/4').filter((r) => (r.head.args ?? [])[0]?.id === id);
    if (texts.length !== 1) issues.push(`rule ${id} needs exactly one rule_text/2`);
    if (sources.length !== 1) issues.push(`rule ${id} needs exactly one rule_source/4`);
  }
  for (const r of clauses('rule_text/2')) {
    const a = r.head.args ?? [];
    if (!isTrue(r.body) || !a.every(isAtom)) issues.push('rule_text/2 must be a fact with atom arguments');
    else if (!holdsIds.includes(a[0].id as string)) issues.push(`rule_text/2 names unknown rule ${a[0].id}`);
  }
  for (const r of clauses('rule_source/4')) {
    const a = r.head.args ?? [];
    if (!isTrue(r.body) || !a.every(isAtom)) issues.push('rule_source/4 must be a fact with atom arguments (use \'\' for empty)');
    else if (!holdsIds.includes(a[0].id as string)) issues.push(`rule_source/4 names unknown rule ${a[0].id}`);
  }

  result.schemeIds = schemeIds;
  result.ruleIds = holdsIds;
  result.ok = issues.length === 0;
  return result;
}
