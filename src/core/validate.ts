import Ajv2020Module from 'ajv/dist/2020.js';
import schema from '../../schema/facts.schema.json';
import { DOCUMENT_IDS } from '../generated/fields.ts';
import type { Facts } from '../generated/facts';

export type { Facts };

declare const validatedBrand: unique symbol;

/** A fact object that passed `validateFacts`. The engine accepts only this type. */
export type ValidatedFacts = Facts & { readonly [validatedBrand]: true };

export interface FieldError {
  field: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; facts: ValidatedFacts }
  | { ok: false; errors: FieldError[] };

// Ajv ships CommonJS; resolve the constructor under both ESM and CJS loaders.
const Ajv2020 = ((Ajv2020Module as unknown as { default?: unknown }).default ?? Ajv2020Module) as new (
  opts: object,
) => {
  compile: (s: object) => {
    (data: unknown): boolean;
    errors?: { instancePath: string; keyword: string; message?: string; params: Record<string, unknown> }[] | null;
  };
};

const ajv = new Ajv2020({ allErrors: true, strict: true });
const validator = ajv.compile(schema);
const documentIds = new Set<string>(DOCUMENT_IDS);

function fieldFromPath(instancePath: string, params: Record<string, unknown>, keyword: string): string {
  if (keyword === 'additionalProperties' && typeof params.additionalProperty === 'string') {
    return params.additionalProperty;
  }
  if (keyword === 'required' && typeof params.missingProperty === 'string') {
    return params.missingProperty;
  }
  const first = instancePath.split('/').filter(Boolean)[0];
  return first ?? '(root)';
}

/** Validate unknown input against the fact schema and the document vocabulary. */
export function validateFacts(input: unknown): ValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: [{ field: '(root)', message: 'must be a JSON object' }] };
  }
  const errors: FieldError[] = [];
  if (!validator(input)) {
    for (const e of validator.errors ?? []) {
      const field = fieldFromPath(e.instancePath, e.params, e.keyword);
      let message = e.message ?? 'is not valid';
      if (e.keyword === 'additionalProperties') message = 'is not an allowed field';
      if (e.keyword === 'required') message = 'is missing (use null if unknown)';
      errors.push({ field, message });
    }
  } else {
    const f = input as Facts;
    for (const field of ['documents_held', 'documents_not_held'] as const) {
      const docs = f[field];
      if (docs && docs.some((id) => !documentIds.has(id))) {
        errors.push({ field, message: 'contains an id that is not in the allowed list' });
      }
    }
    // A document cannot be both held and not held. The text contradicts itself, so neither is known.
    if (f.documents_held && f.documents_not_held && f.documents_held.some((id) => f.documents_not_held!.includes(id))) {
      errors.push({ field: 'documents_not_held', message: 'lists a document that is also in documents_held' });
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  // Copy and freeze so later edits cannot bypass validation.
  const copy = JSON.parse(JSON.stringify(input)) as Facts;
  return { ok: true, facts: Object.freeze(copy) as ValidatedFacts };
}

/** A fact object with every field set to null. */
export function emptyFacts(): Facts {
  return {
    age: null,
    annual_income: null,
    residence_state: null,
    residence_years: null,
    category: null,
    disability_percentage: null,
    marital_status: null,
    documents_held: null,
    documents_not_held: null,
  };
}
