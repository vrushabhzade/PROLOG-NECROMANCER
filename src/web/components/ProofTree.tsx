import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { ProofNode } from '../../core/types.ts';
import { describeNode } from '../../core/explain.ts';
import { documentLabel, fieldLabel, formatValue, STATUS_LABEL } from '../../core/labels.ts';
import { presentRule } from '../../core/presentation.ts';
import { IconChevron, StatusIcon } from './Icons.tsx';

interface Props {
  root: ProofNode;
  /** Used to make element ids unique when several trees are on the page. */
  idPrefix?: string;
}

function allPaths(node: ProofNode, path = '0'): string[] {
  return [path, ...node.children.flatMap((c, i) => allPaths(c, `${path}.${i}`))];
}

export function ProofTree({ root, idPrefix = 'proof' }: Props) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(['0'])); // only the root is open
  const [focusPath, setFocusPath] = useState('0');
  // Rule "Details" (facts used, source, rule id) are closed by default; the plain sentence comes first.
  const [details, setDetails] = useState<Set<string>>(() => new Set());
  const toggleDetails = (path: string) =>
    setDetails((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const treeRef = useRef<HTMLUListElement>(null);

  const toggle = useCallback((path: string, force?: boolean) => {
    setOpen((prev) => {
      const next = new Set(prev);
      const want = force ?? !next.has(path);
      if (want) next.add(path);
      else next.delete(path);
      return next;
    });
  }, []);

  const parentsWithChildren = useMemo(() => {
    const out: string[] = [];
    const walk = (n: ProofNode, p: string) => {
      if (n.children.length > 0) out.push(p);
      n.children.forEach((c, i) => walk(c, `${p}.${i}`));
    };
    walk(root, '0');
    return out;
  }, [root]);

  const focusItem = (el: Element | null | undefined) => {
    if (el instanceof HTMLElement) {
      el.focus();
      const p = el.dataset.path;
      if (p) setFocusPath(p);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('role') !== 'treeitem') return; // ignore keys from inner controls
    const items = Array.from(treeRef.current?.querySelectorAll('[role="treeitem"]') ?? []);
    const idx = items.indexOf(target);
    const path = target.dataset.path ?? '0';
    const expandable = target.hasAttribute('aria-expanded');
    const expanded = target.getAttribute('aria-expanded') === 'true';
    switch (e.key) {
      case 'ArrowDown':
        focusItem(items[idx + 1]);
        break;
      case 'ArrowUp':
        focusItem(items[idx - 1]);
        break;
      case 'Home':
        focusItem(items[0]);
        break;
      case 'End':
        focusItem(items[items.length - 1]);
        break;
      case 'ArrowRight':
        if (expandable && !expanded) toggle(path, true);
        else if (expandable && expanded) focusItem(items[idx + 1]);
        break;
      case 'ArrowLeft':
        if (expandable && expanded) toggle(path, false);
        else focusItem(target.parentElement?.closest('[role="treeitem"]'));
        break;
      case 'Enter':
      case ' ':
        if (expandable) toggle(path);
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  const renderNode = (node: ProofNode, path: string, level: number) => {
    const hasKids = node.children.length > 0;
    const isOpen = open.has(path);
    const rowId = `${idPrefix}-row-${path.replace(/\./g, '-')}`;
    const rule = node.kind === 'rule' ? presentRule(node) : null;
    const label = node.kind === 'rule' ? node.text || node.ruleId || node.goal : describeNode(node);
    return (
      <li
        key={path}
        role="treeitem"
        aria-level={level}
        aria-expanded={hasKids ? isOpen : undefined}
        aria-labelledby={rowId}
        data-path={path}
        data-status={node.status}
        tabIndex={path === focusPath ? 0 : -1}
        onFocus={(e) => {
          if (e.target === e.currentTarget) setFocusPath(path);
        }}
        className={`node node-${node.kind} status-${node.status}`}
      >
        <div
          id={rowId}
          className="node-row"
          onClick={() => {
            if (hasKids) toggle(path);
          }}
        >
          <span className={`tl-icon status-${node.status}`} aria-hidden="true">
            <StatusIcon status={node.status} size={20} />
          </span>
          <span className="node-text">
            <span className="node-label">{label}</span>{' '}
            <span className={`status status-${node.status}`}>{STATUS_LABEL[node.status]}</span>
            {rule?.badge && (
              <>
                {' '}
                <span className="badge badge-unverified badge-sm">{rule.badge}</span>
              </>
            )}
          </span>
          {hasKids && (
            <span aria-hidden="true" className={`caret${isOpen ? ' is-open' : ''}`}>
              <IconChevron size={16} />
            </span>
          )}
        </div>
        {node.kind === 'rule' && rule && (
          <div className="node-detail">
            {node.missing && node.missing.length > 0 && (
              <div className="missing">
                We need:{' '}
                {[
                  ...node.missing.filter((m) => m !== 'documents_held' || !node.missingDocuments?.length).map(fieldLabel),
                  ...(node.missingDocuments ?? []).map((d) => `whether you have a ${documentLabel(d)}`),
                ].join(', ')}
              </div>
            )}
            <button
              type="button"
              className="btn-link details-toggle"
              aria-expanded={details.has(path)}
              aria-controls={`${rowId}-details`}
              onClick={() => toggleDetails(path)}
            >
              {details.has(path) ? 'Hide details' : 'Details'}
            </button>
            {details.has(path) && (
              <dl id={`${rowId}-details`} className="details">
                <div>
                  <dt>Facts used</dt>
                  <dd className="facts-used">
                    {node.factsUsed.length > 0
                      ? node.factsUsed
                          .map((f) => `${f.origin === 'applicant' ? fieldLabel(f.name) : f.name.replace(/_/g, ' ')} = ${formatValue(f.value)}${f.origin === 'rule' ? ' (rule)' : ''}`)
                          .join('; ')
                      : 'None yet'}
                  </dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd className="citation">Source: {rule.citation}</dd>
                </div>
                <div>
                  <dt>Rule</dt>
                  <dd>
                    <code>{node.ruleId}</code>
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}
        {hasKids && isOpen && (
          <ul role="group">{node.children.map((c, i) => renderNode(c, `${path}.${i}`, level + 1))}</ul>
        )}
      </li>
    );
  };

  return (
    <div className="proof">
      <div className="proof-tools">
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => {
            setOpen(new Set(allPaths(root)));
            setDetails(new Set(allPaths(root)));
          }}
        >
          Expand all
        </button>
        <button
          type="button"
          className="btn btn-quiet btn-sm"
          onClick={() => {
            setOpen(new Set(['0']));
            setDetails(new Set());
          }}
        >
          Collapse all
        </button>
        <span className="sr-only"> {parentsWithChildren.length} expandable steps.</span>
      </div>
      <ul role="tree" className="timeline" aria-label="How this result was worked out" ref={treeRef} onKeyDown={onKeyDown}>
        {renderNode(root, '0', 1)}
      </ul>
    </div>
  );
}
