import { useId, useState } from 'react';
import type { Decision, Outcome } from '../../core/types.ts';
import { present } from '../../core/presentation.ts';
import { OUTCOME_LABEL, documentLabel, fieldLabel } from '../../core/labels.ts';
import { ProofTree } from './ProofTree.tsx';
import { IconArrow, IconChevron, OutcomeIcon } from './Icons.tsx';

/** Plain list of what is still needed, built only from the decision's missing facts and documents. */
export function stillNeeded(d: Decision): string[] {
  const facts = d.missingFacts.filter((m) => m !== 'documents_held' || d.missingDocuments.length === 0).map(fieldLabel);
  const docs = d.missingDocuments.map((id) => `whether you have a ${documentLabel(id)}`);
  return [...facts, ...docs];
}

interface Props {
  decision: Decision;
  /** Previous outcome, when the last update changed it. */
  changedFrom?: Outcome;
}

export function ResultCard({ decision, changedFrom }: Props) {
  const [showProof, setShowProof] = useState(false);
  const p = present(decision);
  const panelId = `proof-panel-${decision.scheme}`;
  const tipId = useId();
  const needs = stillNeeded(decision);
  return (
    <article
      className={`result tone-${p.tone} outcome-${decision.outcome}${changedFrom ? ' is-changed' : ''}`}
      aria-label={decision.label}
      data-tone={p.tone}
      data-outcome={decision.outcome}
    >
      <header className="result-head">
        <span className="result-icon" aria-hidden="true">
          <OutcomeIcon outcome={decision.outcome} size={28} />
        </span>
        <div className="result-titles">
          <h3>{decision.label}</h3>
          <p className="heading">{p.heading}</p>
        </div>
      </header>

      {changedFrom && (
        <p className="changed-line">
          <span className="sr-only">Changed from </span>
          {OUTCOME_LABEL[changedFrom]} <IconArrow size={16} />
          <span className="sr-only"> to </span> {OUTCOME_LABEL[decision.outcome]}
        </p>
      )}

      {p.badge && (
        <p className="verify-line">
          <span className="badge-wrap">
            <span
              className="badge badge-unverified"
              tabIndex={0}
              aria-describedby={tipId}
              onKeyDown={(e) => {
                if (e.key === 'Escape') (e.currentTarget as HTMLElement).blur(); // dismiss the tooltip
              }}
            >
              {p.badge}
            </span>
            <span role="tooltip" id={tipId} className="tooltip">
              These rules use sample values. Their source (government order, section and date) has not been filled in yet.
            </span>
          </span>{' '}
          <span className="note-inline">{p.note}</span>
        </p>
      )}

      {needs.length > 0 && (
        <div className="needs">
          <span className="needs-label" id={`${panelId}-needs`}>Still needed:</span>
          <ul className="chips" aria-labelledby={`${panelId}-needs`}>
            {needs.map((n) => (
              <li key={n} className="chip chip-needed">{n}</li>
            ))}
          </ul>
        </div>
      )}

      <button
        type="button"
        className="btn btn-quiet proof-toggle"
        aria-expanded={showProof}
        aria-controls={panelId}
        onClick={() => setShowProof((s) => !s)}
      >
        <IconChevron size={18} className={`chev${showProof ? ' is-open' : ''}`} />
        {showProof ? 'Hide how this was worked out' : 'Show how this was worked out'}
      </button>
      {showProof && (
        <div id={panelId} className="proof-panel">
          <ProofTree root={decision.proof} idPrefix={`proof-${decision.scheme}`} />
        </div>
      )}
      <p className="disclaimer">{p.disclaimer}</p>
    </article>
  );
}
