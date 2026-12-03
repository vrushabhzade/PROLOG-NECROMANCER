// Plain-language labels. Browser-safe: no Node imports.
import type { FactName } from '../generated/fields.ts';
import type { Outcome, Status } from './types.ts';

export const FIELD_LABEL: Record<FactName, string> = {
  age: 'age',
  annual_income: 'yearly income (in rupees)',
  residence_state: 'state where you live',
  residence_years: 'years you have lived in that state',
  category: 'type of pension you are asking about',
  disability_percentage: 'disability percentage',
  marital_status: 'marital status',
  documents_held: 'documents you have',
  documents_not_held: 'documents you do not have',
};

export const OUTCOME_LABEL: Record<Outcome, string> = {
  eligible: 'Likely eligible',
  not_eligible: 'Likely not eligible',
  needs_info: 'We need more information',
};

export const STATUS_LABEL: Record<Status, string> = {
  pass: 'Met',
  fail: 'Not met',
  unknown: 'Unknown',
};

/** Words for comparison operators, read as "left <words> right". */
export const OPERATOR_WORDS: Record<string, string> = {
  '>=': 'is at least',
  '=<': 'is at most',
  '<': 'is less than',
  '>': 'is more than',
  '=:=': 'equals',
  '=\\=': 'does not equal',
  '==': 'is the same as',
  '\\==': 'is not the same as',
};

export function fieldLabel(name: string): string {
  return (FIELD_LABEL as Record<string, string>)[name] ?? name.replace(/_/g, ' ');
}

/** A document id in plain words, for example "disability certificate". */
export function documentLabel(id: string): string {
  return id.replace(/_/g, ' ');
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return 'unknown';
  if (Array.isArray(v)) return v.length === 0 ? 'none' : v.map((x) => String(x).replace(/_/g, ' ')).join(', ');
  if (typeof v === 'string') return v.replace(/_/g, ' ');
  return String(v);
}
