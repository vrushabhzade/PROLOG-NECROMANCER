import { join } from 'node:path';
import { evaluate, ROOT, type EngineOptions } from '../src/core/engine.ts';
import { emptyFacts, validateFacts, type Facts, type ValidatedFacts } from '../src/core/validate.ts';
import type { Decision, EvaluationResult } from '../src/core/types.ts';

export const SAMPLE_STATE = 'Sample State';
export const FIXTURE_RULES = join(ROOT, 'tests', 'fixtures', 'semantics');

/** Build validated facts from a partial object. Everything not given is null (unknown). */
export function facts(partial: Partial<Facts> = {}): ValidatedFacts {
  const r = validateFacts({ ...emptyFacts(), ...partial });
  if (!r.ok) throw new Error(`test facts invalid: ${JSON.stringify(r.errors)}`);
  return r.facts;
}

export function evalReal(partial: Partial<Facts>, options: EngineOptions = {}): Promise<EvaluationResult> {
  return evaluate(facts(partial), { state: SAMPLE_STATE, ...options });
}

export async function evalFixture(partial: Partial<Facts>): Promise<Record<string, Decision>> {
  const r = await evaluate(facts(partial), { rulesDir: FIXTURE_RULES, state: SAMPLE_STATE });
  if (r.ruleErrors.length) throw new Error(`fixture rules failed lint: ${JSON.stringify(r.ruleErrors)}`);
  return Object.fromEntries(r.decisions.map((d) => [d.scheme, d]));
}

export function findNodes(node: Decision['proof'], pred: (n: Decision['proof']) => boolean): Decision['proof'][] {
  const out: Decision['proof'][] = [];
  const walk = (n: Decision['proof']) => {
    if (pred(n)) out.push(n);
    n.children.forEach(walk);
  };
  walk(node);
  return out;
}
