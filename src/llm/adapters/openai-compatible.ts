// Adapter for any server that speaks the OpenAI-style "chat completions" API
// (OpenAI, OpenRouter, a local Ollama or vLLM server, and others).
// It returns raw text only. The Extractor parses and validates it. It never sees rules and never decides anything.
//
// Settings (environment only):
//   LLM_PROVIDER=openai-compatible
//   LLM_API_KEY=...            sent as a Bearer token, never logged
//   LLM_MODEL=...              required
//   LLM_BASE_URL=https://.../v1   required. Plain http is allowed only for localhost.
//   LLM_JSON_MODE=off          optional. Turns off response_format for servers that reject it.
//
// This adapter does not log requests, responses or keys, and errors carry only the HTTP status.
import { AdapterConfigError, type DocumentInput, type VisionProvider } from '../provider.ts';

export class ProviderHttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = 'ProviderHttpError';
    this.status = status;
  }
}

export class ProviderResponseError extends Error {
  constructor() {
    super('The provider response had no text');
    this.name = 'ProviderResponseError';
  }
}

const TIMEOUT_MS = 60_000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** Validate the base URL. A key is never sent over plain http to a non-local host. */
export function endpointFor(baseUrl: string | undefined): string {
  if (!baseUrl || baseUrl.trim() === '') {
    throw new AdapterConfigError('The server has no LLM_BASE_URL set. Ask the administrator to set it.');
  }
  let u: URL;
  try {
    u = new URL(baseUrl.trim());
  } catch {
    throw new AdapterConfigError('LLM_BASE_URL is not a valid URL.');
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))) {
    throw new AdapterConfigError('LLM_BASE_URL must use https (http is allowed only for localhost).');
  }
  if (u.username || u.password) {
    throw new AdapterConfigError('LLM_BASE_URL must not contain a user name or password.');
  }
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}/chat/completions`;
}

type Content = string | Record<string, unknown>[];

export function createOpenAiCompatible(cfg: {
  apiKey: string;
  model: string | undefined;
  env: Record<string, string | undefined>;
}): VisionProvider {
  if (!cfg.model) throw new AdapterConfigError('The server has no LLM_MODEL set. Ask the administrator to set it.');
  const endpoint = endpointFor(cfg.env.LLM_BASE_URL);
  const model = cfg.model;
  const jsonMode = cfg.env.LLM_JSON_MODE?.trim().toLowerCase() !== 'off';

  async function send(system: string, userContent: Content): Promise<string> {
    const body: Record<string, unknown> = {
      model,
      temperature: 0,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: userContent },
      ],
    };
    if (jsonMode) body.response_format = { type: 'json_object' };
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new ProviderHttpError(res.status); // status only: the body may echo the request
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (typeof text !== 'string') throw new ProviderResponseError();
    return text;
  }

  function documentPart(doc: DocumentInput): Record<string, unknown> {
    const url = `data:${doc.mimeType};base64,${doc.dataBase64}`;
    return doc.mimeType === 'application/pdf'
      ? { type: 'file', file: { filename: 'document.pdf', file_data: url } }
      : { type: 'image_url', image_url: { url } };
  }

  return {
    name: 'openai-compatible',
    complete: ({ system, user }) => send(system, user),
    completeWithDocument: ({ system, user, document }) =>
      send(system, [{ type: 'text', text: user }, documentPart(document)]),
  };
}
