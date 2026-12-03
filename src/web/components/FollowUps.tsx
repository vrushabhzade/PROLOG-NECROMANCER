import { useState } from 'react';
import { applyDocumentAnswer, type FollowUp } from '../../core/followups.ts';
import type { Facts } from '../../core/validate.ts';
import { FieldInput, META_BY_NAME } from './FieldInput.tsx';
import { IconQuestion } from './Icons.tsx';

/** Stable key for a question: the field, or the document for yes/no document questions. */
export function questionKey(q: FollowUp): string {
  return q.document ? `doc:${q.document}` : q.field;
}

interface Props {
  followUps: FollowUp[];
  /** The current facts. Answers are applied to these. */
  facts: Facts;
  skipped: Set<string>;
  onSkip: (key: string) => void;
  onUnskipAll: () => void;
  /** Called with the updated facts. Every value was validated by FieldInput. */
  onSubmit: (next: Facts) => void;
  busy?: boolean;
}

export function FollowUps({ followUps, facts, skipped, onSkip, onUnskipAll, onSubmit, busy }: Props) {
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  if (followUps.length === 0) return null; // nothing missing, no questions

  const visible = followUps.filter((q) => !skipped.has(questionKey(q)));
  const answered = followUps.filter((q) => answers[questionKey(q)] !== null && answers[questionKey(q)] !== undefined);
  const set = (key: string, v: unknown) => setAnswers((a) => ({ ...a, [key]: v }));

  return (
    <section aria-labelledby="followups-heading" className="panel">
      <div className="panel-head">
        <span className="step-kicker">Step 4</span>
        <h2 id="followups-heading">A few more questions</h2>
        <p className="lead">These answers would let us give you a clearer result. You can skip any question.</p>
      </div>
      <div className="q-list">
        {visible.map((q) => {
          const key = questionKey(q);
          const id = `followup-${key.replace(':', '-')}`;
          const done = answers[key] !== null && answers[key] !== undefined;
          if (q.kind === 'yesno') {
            return (
              <fieldset className={`q-card${done ? ' is-answered' : ''}`} key={key}>
                <legend className="q-title">{q.question}</legend>
                <div className="q-body">
                  <div className="segmented">
                    <span className="seg seg-held">
                      <input type="radio" id={`${id}-yes`} name={id} checked={answers[key] === true} onChange={() => set(key, true)} />
                      <label htmlFor={`${id}-yes`}>Yes</label>
                    </span>
                    <span className="seg seg-not_held">
                      <input type="radio" id={`${id}-no`} name={id} checked={answers[key] === false} onChange={() => set(key, false)} />
                      <label htmlFor={`${id}-no`}>No</label>
                    </span>
                  </div>
                  <button type="button" className="btn-link skip" onClick={() => onSkip(key)}>Skip</button>
                </div>
              </fieldset>
            );
          }
          const meta = META_BY_NAME.get(q.field)!;
          return (
            <div className={`q-card${done ? ' is-answered' : ''}`} key={key}>
              <label htmlFor={id} className="q-title">
                <IconQuestion size={18} className="q-icon" />
                {q.question}
              </label>
              <div className="q-body">
                <FieldInput id={id} meta={meta} value={answers[key] ?? null} placeholder="Your answer" onCommit={(v) => set(key, v)} />
                <button type="button" className="btn-link skip" onClick={() => onSkip(key)}>Skip</button>
              </div>
            </div>
          );
        })}
      </div>
      {skipped.size > 0 && (
        <p className="skipped-note">
          You skipped {skipped.size} question{skipped.size === 1 ? '' : 's'}.{' '}
          <button type="button" className="btn-link" onClick={onUnskipAll}>Show them again</button>
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || answered.length === 0}
          onClick={() => {
            let next: Facts = { ...facts };
            for (const q of answered) {
              const v = answers[questionKey(q)];
              next = q.document ? applyDocumentAnswer(next, q.document, v === true) : { ...next, [q.field]: v };
            }
            setAnswers({});
            onSubmit(next);
          }}
        >
          Update my result
        </button>
        {answered.length > 0 && (
          <span className="hint">
            {answered.length} answer{answered.length === 1 ? '' : 's'} ready
          </span>
        )}
      </div>
    </section>
  );
}
