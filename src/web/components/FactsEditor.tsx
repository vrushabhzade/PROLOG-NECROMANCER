import { FIELD_META } from '../../generated/fields.ts';
import { fieldLabel } from '../../core/labels.ts';
import type { Facts } from '../../core/validate.ts';
import { FieldInput } from './FieldInput.tsx';
import { DocumentsInput } from './DocumentsInput.tsx';

interface Props {
  facts: Facts;
  onChange: (next: Facts) => void;
}

/**
 * Text and number boxes carry an "Unknown" chip when empty. The app cannot tell "not stated" from
 * "stated with doubt" (both arrive as null), so the chip says only what is true: it was not stated clearly.
 * Choice lists already show "Unknown" as their empty option, so they get no chip.
 */
export function FactsEditor({ facts, onChange }: Props) {
  const unknownCount = FIELD_META.filter((m) => m.name !== 'documents_not_held' && m.name !== 'documents_held' && facts[m.name] === null).length;
  return (
    <section aria-labelledby="facts-heading" className="panel">
      <div className="panel-head">
        <span className="step-kicker">Step 2</span>
        <h2 id="facts-heading">What we understood</h2>
        <p className="lead">
          Check each answer. You can change anything. Leave a box empty if you do not know.
          {unknownCount > 0 && <> {unknownCount} {unknownCount === 1 ? 'fact is' : 'facts are'} unknown. We never guess them.</>}
        </p>
      </div>
      <div className="facts-grid">
        {FIELD_META.map((m) => {
          // Both document lists are edited together, one choice per document.
          if (m.name === 'documents_not_held') return null;
          if (m.name === 'documents_held') {
            return (
              <div className="field field-wide" key="documents">
                <span className="field-label" id="documents-label">documents</span>
                <DocumentsInput value={facts} onChange={onChange} />
              </div>
            );
          }
          const id = `fact-${m.name}`;
          const isText = m.kind !== 'enum';
          const unknown = facts[m.name] === null;
          const chipId = `${id}-chip`;
          return (
            <div className="field" key={m.name}>
              <div className="field-top">
                <label htmlFor={id} className="field-label">{fieldLabel(m.name)}</label>
                {isText && unknown && (
                  <span id={chipId} className="chip chip-unknown">Unknown · not stated clearly</span>
                )}
              </div>
              <FieldInput
                id={id}
                meta={m}
                value={facts[m.name]}
                placeholder="Add it if you know it"
                describedBy={isText && unknown ? chipId : undefined}
                onCommit={(v) => onChange({ ...facts, [m.name]: v })}
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}
