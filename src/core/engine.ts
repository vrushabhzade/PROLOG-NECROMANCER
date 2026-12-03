// Loads rules, asserts facts, runs engine/core.pl, and converts the result to JSON.
// All eligibility decisions are made in Prolog. This file only moves data.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCUMENT_IDS, FACT_FIELDS } from '../generated/fields.ts';
import type { FactName } from '../generated/fields.ts';
import { EngineError, InvalidFactsError } from './errors.ts';
import { buildLintContext, lintRuleFile, type LintContext, type LintResult } from './lint.ts';
import { consult, createSession, numberLiteral, queryOnce, quoteAtom, DEFAULT_STEP_LIMIT } from './prolog-bridge.ts';
import {
  DISCLAIMER,
  type ChecklistItem,
  type Decision,
  type EvaluationResult,
  type FactUsed,
  type NodeKind,
  type Outcome,
  type ProofNode,
  type RuleFileError,
  type Status,
  type Verification,
} from './types.ts';
import { validateFacts, type ValidatedFacts } from './validate.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface RuleFile {
  name: string;
  text: string;
}

export interface EngineOptions {
  /** Directory with *.pl rule files. Default: <repo>/rules */
  rulesDir?: string;
  /** Path to core.pl. Default: <repo>/engine/core.pl */
  corePath?: string;
  /** The one covered state. Default: config/app.config.json */
  state?: string;
  stepLimit?: number;
}

export function loadConfiguredState(): string {
  const cfg = JSON.parse(readFileSync(join(ROOT, 'config', 'app.config.json'), 'utf8')) as { state?: unknown };
  if (typeof cfg.state !== 'string' || cfg.state.trim() === '') {
    throw new EngineError('config/app.config.json must contain a non-empty "state"');
  }
  return cfg.state;
}

export function readRuleFiles(dir: string): RuleFile[] {
  return readdirSync(dir)
    .filter((n) => n.endsWith('.pl'))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(dir, name), 'utf8') }));
}

/** Canonical form for state names: trimmed, single spaces, lower case, spaces to underscores. */
export function canonicalText(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase().replace(/ /g, '_');
}

const ctxCache = new Map<string, Promise<LintContext>>();
const lintCache = new Map<string, Promise<LintResult>>();

function lintContextFor(coreText: string): Promise<LintContext> {
  let p = ctxCache.get(coreText);
  if (!p) {
    p = buildLintContext(coreText);
    ctxCache.set(coreText, p);
  }
  return p;
}

/** Lint all files and apply cross-file checks. Returns valid files and per-file errors. */
export async function loadRules(
  files: RuleFile[],
  coreText: string,
): Promise<{ valid: RuleFile[]; errors: RuleFileError[]; schemeIds: Map<string, string>; ruleIds: Map<string, string> }> {
  const ctx = await lintContextFor(coreText);
  const valid: RuleFile[] = [];
  const errors: RuleFileError[] = [];
  const schemeIds = new Map<string, string>(); // scheme -> file
  const ruleIds = new Map<string, string>(); // rule -> file
  for (const f of files) {
    let p = lintCache.get(f.text);
    if (!p) {
      p = lintRuleFile(f.text, ctx);
      lintCache.set(f.text, p);
    }
    const r = await p;
    const issues = [...r.issues];
    for (const id of r.schemeIds) {
      const other = schemeIds.get(id);
      if (other) issues.push(`scheme ${id} is already declared in ${other}`);
    }
    for (const id of r.ruleIds) {
      const other = ruleIds.get(id);
      if (other) issues.push(`rule ${id} is already declared in ${other}`);
    }
    if (issues.length > 0) {
      errors.push({ file: f.name, issues });
      continue;
    }
    r.schemeIds.forEach((id) => schemeIds.set(id, f.name));
    r.ruleIds.forEach((id) => ruleIds.set(id, f.name));
    valid.push(f);
  }
  return { valid, errors, schemeIds, ruleIds };
}

/** Facts program asserted for one evaluation. Every value is quoted, so input cannot inject clauses. */
export function hostProgram(facts: ValidatedFacts, state: string): string {
  const lines: string[] = [];
  FACT_FIELDS.forEach((name, i) => lines.push(`field_order(${quoteAtom(name)}, ${i + 1}).`));
  DOCUMENT_IDS.forEach((id, i) => lines.push(`doc_order(${quoteAtom(id)}, ${i + 1}).`));
  lines.push(`configured_state(${quoteAtom(canonicalText(state))}).`);
  for (const name of FACT_FIELDS) {
    const v = facts[name as FactName] as unknown;
    if (v === null || v === undefined) {
      lines.push(`unknown_fact(${quoteAtom(name)}).`);
      continue;
    }
    let term: string;
    if (typeof v === 'number') term = numberLiteral(v);
    else if (typeof v === 'string') term = quoteAtom(name === 'residence_state' ? canonicalText(v) : v);
    else if (Array.isArray(v)) term = `[${v.map((x) => quoteAtom(String(x))).join(',')}]`;
    else throw new EngineError(`Unsupported value type for ${name}`);
    lines.push(`fact(${quoteAtom(name)}, ${term}).`);
  }
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------
// Result conversion (presentation of Prolog terms, no decisions)
// ---------------------------------------------------------------------

type J = unknown;
interface Compound {
  f: string;
  a: J[];
}
const isCompound = (x: J): x is Compound => typeof x === 'object' && x !== null && !Array.isArray(x) && 'f' in x;

export function formatTerm(t: J): string {
  if (Array.isArray(t)) return `[${t.map(formatTerm).join(', ')}]`;
  if (isCompound(t)) {
    if (t.a.length === 2 && /^[<>=\\]+$/.test(t.f)) return `${formatTerm(t.a[0])} ${t.f} ${formatTerm(t.a[1])}`;
    return `${t.f}(${t.a.map(formatTerm).join(', ')})`;
  }
  return String(t);
}

function formatGoal(kind: NodeKind, goal: J): string {
  if (kind === 'applicant_fact' && isCompound(goal) && goal.f === 'fact') return `${formatTerm(goal.a[0])} = ${formatTerm(goal.a[1])}`;
  if (kind === 'document' && isCompound(goal) && goal.f === 'has_document') return `has ${formatTerm(goal.a[0])}`;
  if (kind === 'clause' && isCompound(goal) && goal.f === 'clause') return `Way ${formatTerm(goal.a[0])}`;
  return formatTerm(goal);
}

const STATUSES = new Set<string>(['pass', 'fail', 'unknown']);
const KINDS = new Set<string>([
  'scheme', 'rule', 'clause', 'comparison', 'document', 'applicant_fact', 'rule_param', 'user', 'missing_fact',
]);

function asNode(t: J): ProofNode {
  if (!isCompound(t) || t.f !== 'node' || t.a.length !== 5) throw new EngineError('Engine returned an unexpected proof node');
  const [kindJ, goalJ, statusJ, propsJ, kidsJ] = t.a;
  if (typeof kindJ !== 'string' || !KINDS.has(kindJ)) throw new EngineError('Unknown proof node kind');
  if (typeof statusJ !== 'string' || !STATUSES.has(statusJ)) throw new EngineError('Unknown proof node status');
  const kind = kindJ as NodeKind;
  const node: ProofNode = {
    kind,
    goal: formatGoal(kind, goalJ),
    status: statusJ as Status,
    factsUsed: [],
    children: (Array.isArray(kidsJ) ? kidsJ : []).map(asNode),
  };
  let sourceParts: string[] | undefined;
  for (const p of Array.isArray(propsJ) ? propsJ : []) {
    if (!isCompound(p)) continue;
    switch (p.f) {
      case 'used':
        node.factsUsed.push({ name: String(p.a[0]), value: p.a[1], origin: p.a[2] === 'rule' ? 'rule' : 'applicant' });
        break;
      case 'missing':
        node.missing = (p.a[0] as string[]) as FactName[];
        break;
      case 'missing_docs':
        node.missingDocuments = (p.a[0] as string[]).map(String);
        break;
      case 'label':
        node.text = String(p.a[0]);
        break;
      case 'document':
        node.document = { id: String(p.a[0]), status: p.a[1] === 'held' ? 'held' : 'not_held' };
        break;
      case 'ruleid':
        node.ruleId = String(p.a[0]);
        break;
      case 'text':
        node.text = String(p.a[0]);
        break;
      case 'source':
        sourceParts = p.a.map(String);
        break;
      case 'unverified':
        node.unverified = p.a[0] === 'true';
        break;
    }
  }
  if (sourceParts) node.source = { document: sourceParts[0], section: sourceParts[1], date: sourceParts[2] };
  if (node.kind === 'missing_fact' && !node.missing) node.missing = [String(goalJ)] as FactName[];
  if (node.missing && node.missing.length === 0 && node.kind !== 'rule' && node.kind !== 'scheme') delete node.missing;
  if (node.missingDocuments && node.missingDocuments.length === 0) delete node.missingDocuments;
  if (kind === 'comparison' && isCompound(goalJ) && goalJ.a.length === 2) {
    node.comparison = { op: goalJ.f, left: goalJ.a[0], right: goalJ.a[1] };
  }
  // Roll up facts used from descendants for display.
  if (node.children.length > 0) {
    const seen = new Set<string>();
    const add = (f: FactUsed) => {
      const key = `${f.origin}|${f.name}|${JSON.stringify(f.value)}`;
      if (!seen.has(key)) {
        seen.add(key);
        node.factsUsed.push(f);
      }
    };
    const own = [...node.factsUsed];
    node.factsUsed = [];
    own.forEach(add);
    node.children.forEach((c) => c.factsUsed.forEach(add));
  }
  return node;
}

const OUTCOMES = new Set<string>(['eligible', 'not_eligible', 'needs_info']);
const FIELD_SET = new Set<string>(FACT_FIELDS);
const DOC_SET = new Set<string>(DOCUMENT_IDS);

function asDecision(r: J): Decision {
  if (!isCompound(r) || r.f !== 'result' || r.a.length !== 7) throw new EngineError('Engine returned an unexpected result');
  const [scheme, label, outcome, missing, missingDocs, verification, tree] = r.a;
  if (typeof outcome !== 'string' || !OUTCOMES.has(outcome)) throw new EngineError('Engine returned an unknown outcome');
  if (verification !== 'verified' && verification !== 'unverified') throw new EngineError('Engine returned an unknown verification');
  const missingFacts = (missing as string[]).map(String);
  if (!missingFacts.every((m) => FIELD_SET.has(m))) throw new EngineError('Engine reported an unknown missing fact');
  const missingDocuments = (missingDocs as string[]).map(String);
  if (!missingDocuments.every((d) => DOC_SET.has(d))) throw new EngineError('Engine reported an unknown document');
  return {
    scheme: String(scheme),
    label: String(label),
    outcome: outcome as Outcome,
    missingFacts: missingFacts as FactName[],
    missingDocuments,
    verification: verification as Verification,
    proof: asNode(tree),
    disclaimer: DISCLAIMER,
  };
}

function asChecklistItem(t: J): ChecklistItem {
  if (!isCompound(t) || t.f !== 'item' || t.a.length !== 3) throw new EngineError('Engine returned an unexpected checklist item');
  const status = String(t.a[2]);
  if (status !== 'held' && status !== 'not_held' && status !== 'unknown') throw new EngineError('Unknown checklist status');
  return { scheme: String(t.a[0]), document: String(t.a[1]), status };
}

// ---------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------

export interface RuleInfo {
  ruleId: string;
  scheme: string;
  text: string;
  source: { document: string; section: string; date: string };
  verification: Verification;
}

/** Every loaded rule with its source and verification status. Read from the engine's own proof output. */
export async function listRules(options: EngineOptions = {}): Promise<{ rules: RuleInfo[]; ruleErrors: RuleFileError[] }> {
  const empty = validateFacts(Object.fromEntries(FACT_FIELDS.map((f) => [f, null])));
  if (!empty.ok) throw new EngineError('Internal error: empty facts are not valid');
  const r = await evaluate(empty.facts, options);
  const rules: RuleInfo[] = [];
  for (const d of r.decisions) {
    for (const n of d.proof.children) {
      if (n.kind !== 'rule' || !n.ruleId) continue;
      rules.push({
        ruleId: n.ruleId,
        scheme: d.scheme,
        text: n.text ?? '',
        source: n.source ?? { document: '', section: '', date: '' },
        verification: n.unverified ? 'unverified' : 'verified',
      });
    }
  }
  return { rules, ruleErrors: r.ruleErrors };
}

/**
 * Evaluate every scheme for one fact object.
 * Accepts only validated facts. Re-validates at runtime so a cast cannot bypass the schema.
 */
export async function evaluate(facts: ValidatedFacts, options: EngineOptions = {}): Promise<EvaluationResult> {
  const check = validateFacts(facts);
  if (!check.ok) throw new InvalidFactsError(check.errors);

  const rulesDir = options.rulesDir ?? join(ROOT, 'rules');
  const coreText = readFileSync(options.corePath ?? join(ROOT, 'engine', 'core.pl'), 'utf8');
  const state = options.state ?? loadConfiguredState();

  const { valid, errors } = await loadRules(readRuleFiles(rulesDir), coreText);

  const session = createSession(options.stepLimit ?? DEFAULT_STEP_LIMIT); // new session per call
  await consult(session, coreText);
  // One consult for all rule files: tau-prolog replaces a predicate's clauses on each consult call.
  if (valid.length > 0) await consult(session, valid.map((f) => f.text).join('\n'));
  await consult(session, hostProgram(check.facts, state));

  const out = await queryOnce(session, 'eval_all(R).', ['R']);
  if (!out || !Array.isArray(out.R)) throw new EngineError('Engine returned no result');
  const cl = await queryOnce(session, 'checklist_all(C).', ['C']);
  const checklist = ((cl?.C as J[]) ?? []).map(asChecklistItem);
  return { decisions: (out.R as J[]).map(asDecision), ruleErrors: errors, checklist };
}
