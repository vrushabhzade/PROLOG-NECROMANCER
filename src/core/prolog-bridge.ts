// The only file that talks to tau-prolog directly. It contains no decision logic.
import { createRequire } from 'node:module';
import { EngineError, EngineLimitError } from './errors.ts';

const require = createRequire(import.meta.url);

/* eslint-disable @typescript-eslint/no-explicit-any */
// Minimal typing for the tau-prolog 0.3.4 calls we use (the package ships no types).
export interface TauTerm {
  id?: string;
  args?: TauTerm[];
  value?: number;
  is_float?: boolean;
  indicator?: string;
}
export interface TauSession {
  rules: Record<string, { head: TauTerm; body: TauTerm | null }[]>;
  public_predicates: Record<string, boolean>;
  consult(text: string, cb: { success: () => void; error: (e: unknown) => void }): void;
  query(goal: string, cb: { success: () => void; error: (e: unknown) => void }): void;
  answer(cb: {
    success: (a: unknown) => void;
    fail: () => void;
    error: (e: unknown) => void;
    limit: () => void;
  }): void;
}
interface TauApi {
  create(limit?: number): TauSession;
  type: {
    is_variable(t: unknown): boolean;
    is_number(t: unknown): boolean;
  };
}

const pl: TauApi = require('tau-prolog');
require('tau-prolog/modules/lists')(pl);

export const DEFAULT_STEP_LIMIT = 500000;

export function isVariable(t: unknown): boolean {
  return pl.type.is_variable(t);
}
export function isNumber(t: unknown): boolean {
  return pl.type.is_number(t);
}

export function createSession(stepLimit = DEFAULT_STEP_LIMIT): TauSession {
  return pl.create(stepLimit);
}

export class PrologSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrologSyntaxError';
  }
}

export function describeError(e: unknown): string {
  try {
    return String(e);
  } catch {
    return 'unknown Prolog error';
  }
}

/** Load program text into a session. Rejects with PrologSyntaxError on parse or directive errors. */
export function consult(session: TauSession, text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    session.consult(text, {
      success: () => resolve(),
      error: (e) => reject(new PrologSyntaxError(describeError(e))),
    });
  });
}

/** Convert a tau term to plain JSON. Atoms become strings, lists become arrays, compounds become {f, a}. */
export function termToJson(t: TauTerm): unknown {
  if (pl.type.is_number(t)) return t.value;
  if (pl.type.is_variable(t)) return null;
  const id = t.id as string;
  const args = t.args ?? [];
  if (args.length === 0) return id === '[]' ? [] : id;
  if (id === '.' && args.length === 2) {
    const out: unknown[] = [];
    let cur: TauTerm = t;
    while (cur.id === '.' && cur.args?.length === 2) {
      out.push(termToJson(cur.args[0]));
      cur = cur.args[1];
    }
    return out;
  }
  return { f: id, a: args.map(termToJson) };
}

/** Run a goal once and return the named variables as JSON, or null if the goal fails. */
export function queryOnce(
  session: TauSession,
  goal: string,
  vars: string[],
): Promise<Record<string, unknown> | null> {
  return new Promise((resolve, reject) => {
    session.query(goal, {
      success: () => {
        session.answer({
          success: (a: any) => {
            const out: Record<string, unknown> = {};
            for (const v of vars) out[v] = termToJson(a.lookup(v));
            resolve(out);
          },
          fail: () => resolve(null),
          error: (e) => reject(new EngineError(describeError(e))),
          limit: () => reject(new EngineLimitError()),
        });
      },
      error: (e) => reject(new EngineError(describeError(e))),
    });
  });
}

/** Quote a JS string as a Prolog atom literal. Escapes backslash, quote and control characters. */
export function quoteAtom(s: string): string {
  let out = "'";
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (ch === '\\') out += '\\\\';
    else if (ch === "'") out += "\\'";
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20 || code === 0x7f) out += ' ';
    else out += ch;
  }
  return out + "'";
}

/** Format a JS number as a Prolog numeric literal, without exponent notation. */
export function numberLiteral(n: number): string {
  if (!Number.isFinite(n)) throw new EngineError('Cannot pass a non-finite number to Prolog');
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  return n.toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 20 });
}
