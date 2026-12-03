import type { Decision, Outcome } from '../../core/types.ts';
import { OUTCOME_LABEL } from '../../core/labels.ts';
import { IconArrow, OutcomeIcon } from './Icons.tsx';

export interface OutcomeChange {
  scheme: string;
  label: string;
  from: Outcome;
  to: Outcome;
}

/** Compare two result sets by scheme. Display only: it reads outcomes the engine already produced. */
export function outcomeChanges(before: Decision[], after: Decision[]): OutcomeChange[] {
  const prev = new Map(before.map((d) => [d.scheme, d.outcome]));
  return after
    .filter((d) => prev.has(d.scheme) && prev.get(d.scheme) !== d.outcome)
    .map((d) => ({ scheme: d.scheme, label: d.label, from: prev.get(d.scheme)!, to: d.outcome }));
}

const ORDER: Outcome[] = ['eligible', 'not_eligible', 'needs_info'];
const PLURAL: Record<Outcome, string> = {
  eligible: 'likely eligible',
  not_eligible: 'likely not eligible',
  needs_info: 'need more information',
};

export function ResultsSummary({ decisions, changes }: { decisions: Decision[]; changes: OutcomeChange[] }) {
  const count = (o: Outcome) => decisions.filter((d) => d.outcome === o).length;
  return (
    <>
      <ul className="summary-strip" aria-label="Summary">
        {ORDER.map((o) => (
          <li key={o} className={`summary-item outcome-${o}`}>
            <OutcomeIcon outcome={o} size={22} />
            <span className="summary-num">{count(o)}</span>
            <span className="summary-text">{PLURAL[o]}</span>
          </li>
        ))}
      </ul>
      {changes.length > 0 && (
        <div className="changes">
          <h3 className="changes-title">What changed</h3>
          <ul>
            {changes.map((c) => (
              <li key={c.scheme}>
                <strong>{c.label}:</strong> {OUTCOME_LABEL[c.from]} <IconArrow size={16} />
                <span className="sr-only"> to </span> {OUTCOME_LABEL[c.to]}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
