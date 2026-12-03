// Follow-up questions. Generated only from the missing-facts and missing-documents lists. No LLM. Browser-safe.
import { DOCUMENT_DESCRIPTIONS, DOCUMENT_IDS, FACT_FIELDS, FIELD_META, type FactName, type FieldKind } from '../generated/fields.ts';
import type { Decision } from './types.ts';
import { documentLabel } from './labels.ts';

export interface FollowUp {
  field: FactName;
  question: string;
  /** 'yesno' asks about one document. Other kinds come from the fact schema. */
  kind: FieldKind | 'yesno';
  /** For 'yesno': the document id the question is about. */
  document?: string;
  options?: string[];
  min?: number;
  max?: number;
}

/** Fixed question text per field. The LLM is not used to write questions. */
export const QUESTION_TEMPLATES: Record<FactName, string> = {
  age: 'How old are you? (in whole years)',
  annual_income: 'What is your total income for one year, in rupees?',
  residence_state: 'Which state do you live in?',
  residence_years: 'How many years have you lived in that state?',
  category: 'Which pension are you asking about?',
  disability_percentage: 'What disability percentage is written on your disability certificate?',
  marital_status: 'What is your marital status?',
  documents_held: 'Do you have this document?',
  documents_not_held: 'Do you have this document?',
};

/** Fixed question text for one document. */
export function documentQuestion(id: string): string {
  const what = DOCUMENT_DESCRIPTIONS[id];
  return what ? `Do you have a ${documentLabel(id)}? (${what})` : `Do you have a ${documentLabel(id)}?`;
}

const META = new Map(FIELD_META.map((m) => [m.name, m]));
const DOCUMENT_FIELDS = new Set<string>(['documents_held', 'documents_not_held']);

/**
 * One question per missing fact, taken from the union of the decisions' missing-facts lists,
 * in schema order. Documents get one yes/no question each, from the missing-documents lists,
 * in vocabulary order. Nothing else is read.
 */
export function followUps(decisions: Pick<Decision, 'missingFacts' | 'missingDocuments'>[]): FollowUp[] {
  const missing = new Set<string>(decisions.flatMap((d) => d.missingFacts));
  const missingDocs = new Set<string>(decisions.flatMap((d) => d.missingDocuments ?? []));
  const out: FollowUp[] = [];
  for (const name of FACT_FIELDS) {
    if (DOCUMENT_FIELDS.has(name)) {
      if (name !== 'documents_held' || !missing.has(name)) continue;
      for (const id of DOCUMENT_IDS) {
        if (missingDocs.has(id)) out.push({ field: 'documents_held', kind: 'yesno', document: id, question: documentQuestion(id) });
      }
      continue;
    }
    if (!missing.has(name)) continue;
    const m = META.get(name)!;
    const q: FollowUp = { field: name, question: QUESTION_TEMPLATES[name], kind: m.kind };
    if (m.options) q.options = m.options;
    if (m.min !== undefined) q.min = m.min;
    if (m.max !== undefined) q.max = m.max;
    out.push(q);
  }
  return out;
}

/**
 * Apply a yes/no document answer. "yes" moves the id into documents_held, "no" into documents_not_held.
 * The other list loses the id, so the two lists never overlap.
 */
export function applyDocumentAnswer<T extends { documents_held: string[] | null; documents_not_held: string[] | null }>(
  facts: T,
  id: string,
  has: boolean,
): T {
  const held = (facts.documents_held ?? []).filter((x) => x !== id);
  const notHeld = (facts.documents_not_held ?? []).filter((x) => x !== id);
  (has ? held : notHeld).push(id);
  const order = (l: string[]) => DOCUMENT_IDS.filter((x) => l.includes(x));
  return { ...facts, documents_held: order(held), documents_not_held: order(notHeld) };
}
