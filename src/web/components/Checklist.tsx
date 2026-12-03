import type { ChecklistItem, Decision, DocStatus } from '../../core/types.ts';
import { present } from '../../core/presentation.ts';
import { DOCUMENT_DESCRIPTIONS } from '../../generated/fields.ts';
import { IconCheck, IconCross, IconDoc, IconQuestion } from './Icons.tsx';

const STATUS_TEXT: Record<DocStatus, string> = {
  held: 'You have this',
  not_held: 'You said you do not have this',
  unknown: 'Not known yet',
};

const STATUS_ICON: Record<DocStatus, typeof IconCheck> = { held: IconCheck, not_held: IconCross, unknown: IconQuestion };

interface Props {
  checklist: ChecklistItem[];
  decisions: Decision[];
}

/** Documents named in each scheme's rules. The list comes from the rule files only. */
export function Checklist({ checklist, decisions }: Props) {
  if (checklist.length === 0) return null;
  const schemes = [...new Set(checklist.map((c) => c.scheme))];
  return (
    <section aria-labelledby="checklist-heading" className="panel">
      <div className="panel-head">
        <h2 id="checklist-heading">
          <IconDoc size={22} className="h-icon" /> Documents to have ready
        </h2>
        <p className="lead">These are the documents the rules for each scheme look at.</p>
      </div>
      {schemes.map((s) => {
        const d = decisions.find((x) => x.scheme === s);
        const p = d ? present(d) : null;
        return (
          <div key={s} className="checklist">
            <h3>{d?.label ?? s}</h3>
            {/* The UNVERIFIED badge is shown once, on the result card. Here only the short note. */}
            {p?.note && <p className="note-inline">{p.note}</p>}
            <ul className="doc-list">
              {checklist
                .filter((c) => c.scheme === s)
                .map((c) => {
                  const Icon = STATUS_ICON[c.status];
                  return (
                    <li key={c.document} data-status={c.status} className={`doc-item doc-${c.status}`}>
                      <Icon size={20} className="doc-icon" />
                      <span>
                        <strong>{c.document.replace(/_/g, ' ')}</strong>
                        {DOCUMENT_DESCRIPTIONS[c.document] ? `: ${DOCUMENT_DESCRIPTIONS[c.document]}` : ''}. <em>{STATUS_TEXT[c.status]}.</em>
                      </span>
                    </li>
                  );
                })}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
