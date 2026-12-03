// The only place that decides how a result is styled and worded. Browser-safe.
import { DISCLAIMER, type Decision, type ProofNode } from './types.ts';
import { OUTCOME_LABEL } from './labels.ts';

export const UNVERIFIED_BADGE = 'UNVERIFIED RULE';
export const UNVERIFIED_NOTE = 'Sample rules. Not an official result.';
export const BANNED_WORDS = ['official', 'confirmed', 'approved'] as const;

export type Tone = 'unverified' | 'verified-eligible' | 'verified-not-eligible' | 'verified-needs-info';

export interface Presentation {
  heading: string;
  tone: Tone;
  badge: string | null;
  note: string | null;
  disclaimer: string;
}

/**
 * Presentation of one decision.
 * An unverified decision always gets the 'unverified' tone, the badge and the note,
 * whatever its outcome. It never gets a verified tone.
 */
export function present(d: Decision): Presentation {
  const label = OUTCOME_LABEL[d.outcome];
  if (d.verification === 'unverified') {
    return {
      heading: `${label} (sample rules)`,
      tone: 'unverified',
      badge: UNVERIFIED_BADGE,
      note: UNVERIFIED_NOTE,
      disclaimer: DISCLAIMER,
    };
  }
  const tone: Tone =
    d.outcome === 'eligible' ? 'verified-eligible' : d.outcome === 'not_eligible' ? 'verified-not-eligible' : 'verified-needs-info';
  return { heading: label, tone, badge: null, note: null, disclaimer: DISCLAIMER };
}

export interface RulePresentation {
  badge: string | null;
  citation: string;
}

/** Badge and citation for a rule node. An empty or incomplete source always shows the badge. */
export function presentRule(n: ProofNode): RulePresentation {
  const s = n.source;
  const complete = !!s && s.document !== '' && s.section !== '' && s.date !== '';
  const unverified = n.unverified === true || !complete;
  const parts = s ? [s.document, s.section, s.date].filter((x) => x !== '') : [];
  return {
    badge: unverified ? UNVERIFIED_BADGE : null,
    citation: parts.length > 0 ? parts.join(', ') : 'Source not provided',
  };
}

/** Banned words found in text, ignoring the one permitted notice. */
export function findBannedWords(text: string): string[] {
  const cleaned = text.split(UNVERIFIED_NOTE).join('').toLowerCase();
  return BANNED_WORDS.filter((w) => cleaned.includes(w));
}
