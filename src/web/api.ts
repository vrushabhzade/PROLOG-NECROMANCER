import type { ChecklistItem, Decision, RuleFileError } from '../core/types.ts';
import type { FollowUp } from '../core/followups.ts';
import type { Facts } from '../core/validate.ts';

export interface ApiError {
  code: string;
  message: string;
  fields?: { field: string; message: string }[];
}
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export interface ConfigResponse {
  state: string;
  disclaimer: string;
  privacyNotice: string;
  maxInputChars: number;
  extractionConfigured: boolean;
  documentExtractionConfigured: boolean;
  maxDocumentBytes: number;
}
export interface ExtractResponse {
  facts: Facts;
}
export interface EvaluateResponse {
  decisions: Decision[];
  ruleErrors: RuleFileError[];
  followUps: FollowUp[];
  checklist: ChecklistItem[];
}

async function call<T>(url: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, init);
    const body = (await res.json().catch(() => null)) as (T & { error?: ApiError }) | null;
    if (res.ok && body) return { ok: true, data: body };
    return { ok: false, error: body?.error ?? { code: 'http_error', message: 'The server did not respond as expected.' } };
  } catch {
    return { ok: false, error: { code: 'network', message: 'Could not reach the server. Please try again.' } };
  }
}

const post = (url: string, body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  config: () => call<ConfigResponse>('/api/config'),
  extract: (text: string) => call<ExtractResponse>('/api/extract', post('/api/extract', { text })),
  extractDocument: (mimeType: string, dataBase64: string) =>
    call<ExtractResponse>('/api/extract-document', post('/api/extract-document', { mimeType, dataBase64 })),
  evaluate: (facts: Facts) => call<EvaluateResponse>('/api/evaluate', post('/api/evaluate', { facts })),
};
