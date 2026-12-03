import { useState } from 'react';
import { FIELD_META, type FieldMeta } from '../../generated/fields.ts';
import { emptyFacts, validateFacts } from '../../core/validate.ts';
import { fieldLabel } from '../../core/labels.ts';

export const META_BY_NAME = new Map(FIELD_META.map((m) => [m.name, m]));

function rangeText(m: FieldMeta): string {
  if (m.min !== undefined && m.max !== undefined) return ` from ${m.min} to ${m.max}`;
  if (m.min !== undefined) return ` of ${m.min} or more`;
  return '';
}

export function errorText(m: FieldMeta): string {
  switch (m.kind) {
    case 'integer':
      return `Enter a whole number${rangeText(m)}.`;
    case 'number':
      return `Enter a number${rangeText(m)}.`;
    case 'enum':
      return 'Choose one of the options.';
    default:
      return 'Enter a valid value.';
  }
}

/** Validate one field value on its own, using the shared schema. */
export function fieldIsValid(name: string, value: unknown): boolean {
  const r = validateFacts({ ...emptyFacts(), [name]: value });
  return r.ok || !r.errors.some((e) => e.field === name);
}

function toRaw(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

interface Props {
  meta: FieldMeta;
  value: unknown;
  /** Called with a valid value, or null when the user clears the field. Never called with an invalid value. */
  onCommit: (value: unknown) => void;
  id: string;
  /** Hint shown in an empty text or number box. */
  placeholder?: string;
  /** Extra id(s) for aria-describedby, for example a status chip. */
  describedBy?: string;
}

export function FieldInput({ meta, value, onCommit, id, placeholder = 'Unknown', describedBy }: Props) {
  const [raw, setRaw] = useState<string | null>(null); // null: follow the value prop
  const [error, setError] = useState<string | null>(null);
  const errId = `${id}-err`;

  if (meta.kind === 'multiselect') {
    const opts = meta.options ?? [];
    const unknown = value === null || value === undefined;
    const selected = new Set<string>(Array.isArray(value) ? (value as string[]) : []);
    return (
      <fieldset className="multi" aria-label={fieldLabel(meta.name)}>
        <label>
          <input
            type="checkbox"
            checked={unknown}
            onChange={(e) => onCommit(e.target.checked ? null : [])}
          />{' '}
          Unknown
        </label>
        {opts.map((o) => (
          <label key={o}>
            <input
              type="checkbox"
              disabled={unknown}
              checked={selected.has(o)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(o);
                else next.delete(o);
                onCommit(opts.filter((x) => next.has(x)));
              }}
            />{' '}
            {o.replace(/_/g, ' ')}
          </label>
        ))}
        {!unknown && selected.size === 0 && <small>None of these documents.</small>}
      </fieldset>
    );
  }

  if (meta.kind === 'enum') {
    return (
      <select
        id={id}
        className="input"
        aria-describedby={describedBy}
        value={toRaw(value)}
        onChange={(e) => onCommit(e.target.value === '' ? null : e.target.value)}
      >
        <option value="">Unknown</option>
        {(meta.options ?? []).map((o) => (
          <option key={o} value={o}>
            {o.replace(/_/g, ' ')}
          </option>
        ))}
      </select>
    );
  }

  const numeric = meta.kind === 'integer' || meta.kind === 'number';
  const shown = raw ?? toRaw(value);
  return (
    <>
      <input
        id={id}
        type={numeric ? 'number' : 'text'}
        step={meta.kind === 'integer' ? 1 : 'any'}
        min={meta.min}
        max={meta.max}
        value={shown}
        placeholder={placeholder}
        className="input"
        aria-invalid={error ? true : undefined}
        aria-describedby={[error ? errId : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined}
        onChange={(e) => {
          const text = e.target.value;
          setRaw(text);
          if (text.trim() === '') {
            setError(null);
            onCommit(null);
            return;
          }
          const parsed = numeric ? Number(text) : text.trim();
          if ((numeric && Number.isNaN(parsed)) || !fieldIsValid(meta.name, parsed)) {
            setError(errorText(meta)); // keep the previous valid value
            return;
          }
          setError(null);
          onCommit(parsed);
        }}
        onBlur={() => {
          setRaw(null);
          setError(null);
        }}
      />
      {error && (
        <div id={errId} role="alert" className="field-error">
          {error}
        </div>
      )}
    </>
  );
}
