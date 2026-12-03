import { DOCUMENT_DESCRIPTIONS, DOCUMENT_IDS } from '../../generated/fields.ts';
import { documentLabel } from '../../core/labels.ts';

export type DocChoice = 'unknown' | 'held' | 'not_held';

interface DocLists {
  documents_held: string[] | null;
  documents_not_held: string[] | null;
}

export function docChoice(lists: DocLists, id: string): DocChoice {
  if (lists.documents_held?.includes(id)) return 'held';
  if (lists.documents_not_held?.includes(id)) return 'not_held';
  return 'unknown';
}

/** Set one document's status. The other list loses the id, so the lists never overlap. Empty lists become null. */
export function setDocChoice<T extends DocLists>(lists: T, id: string, choice: DocChoice): T {
  const held = (lists.documents_held ?? []).filter((x) => x !== id);
  const notHeld = (lists.documents_not_held ?? []).filter((x) => x !== id);
  if (choice === 'held') held.push(id);
  if (choice === 'not_held') notHeld.push(id);
  const order = (l: string[]) => (l.length === 0 ? null : DOCUMENT_IDS.filter((x) => l.includes(x)));
  return { ...lists, documents_held: order(held), documents_not_held: order(notHeld) };
}

const CHOICES: { value: DocChoice; label: string }[] = [
  { value: 'held', label: 'Has it' },
  { value: 'not_held', label: "Doesn't have" },
  { value: 'unknown', label: 'Unknown' },
];

interface Props<T extends DocLists> {
  value: T;
  onChange: (next: T) => void;
}

/** One segmented control per document: Has it, Doesn't have, Unknown. Native radios, so arrow keys work. */
export function DocumentsInput<T extends DocLists>({ value, onChange }: Props<T>) {
  return (
    <div className="docs">
      {DOCUMENT_IDS.map((id) => {
        const current = docChoice(value, id);
        const labelId = `doc-${id}-label`;
        return (
          <div key={id} id={`doc-${id}`} className="doc-row" role="radiogroup" aria-labelledby={labelId}>
            <div className="doc-name">
              <span id={labelId}>{documentLabel(id)}</span>
              {DOCUMENT_DESCRIPTIONS[id] && <small className="doc-desc">{DOCUMENT_DESCRIPTIONS[id]}</small>}
            </div>
            <div className="segmented">
              {CHOICES.map((c) => {
                const inputId = `doc-${id}-${c.value}`;
                return (
                  <span key={c.value} className={`seg seg-${c.value}`}>
                    <input
                      type="radio"
                      id={inputId}
                      name={`doc-${id}`}
                      value={c.value}
                      checked={current === c.value}
                      onChange={() => onChange(setDocChoice(value, id, c.value))}
                    />
                    <label htmlFor={inputId}>{c.label}</label>
                  </span>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
