import { IconCheck } from './Icons.tsx';

export interface Step {
  label: string;
  /** Section heading id to move to. Undefined while the step is not reached yet. */
  target?: string;
}

interface Props {
  steps: Step[];
  /** 0-based index of the current step. */
  current: number;
}

/** Four-step progress: Describe, Review facts, Results, Refine. Reached steps move focus to their section. */
export function Stepper({ steps, current }: Props) {
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  };
  return (
    <nav aria-label="Progress" className="stepper">
      <ol>
        {steps.map((s, i) => {
          const state = i < current ? 'done' : i === current ? 'current' : 'upcoming';
          const reachable = !!s.target && i <= current;
          return (
            <li key={s.label} className={`step step-${state}`}>
              <button
                type="button"
                className="step-btn"
                aria-current={state === 'current' ? 'step' : undefined}
                disabled={!reachable}
                onClick={() => s.target && go(s.target)}
              >
                <span className="step-dot" aria-hidden="true">
                  {state === 'done' ? <IconCheck size={16} /> : i + 1}
                </span>
                <span className="step-label">{s.label}</span>
                <span className="sr-only">{state === 'done' ? ' (done)' : state === 'current' ? ' (current step)' : ''}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
