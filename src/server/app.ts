// HTTP API. Stateless: nothing is stored on the server. Request bodies are never logged.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { evaluate, loadConfiguredState, ROOT } from '../core/engine.ts';
import { EngineLimitError } from '../core/errors.ts';
import { followUps } from '../core/followups.ts';
import { DISCLAIMER } from '../core/types.ts';
import { validateFacts } from '../core/validate.ts';
import {
  extractFacts,
  extractFactsFromDocument,
  resolveProvider,
  MAX_DOCUMENT_BYTES,
  MAX_INPUT_CHARS,
  type ExtractionError,
} from '../llm/extractor.ts';
import { isVisionProvider, type LlmProvider } from '../llm/provider.ts';

export const PRIVACY_NOTICE =
  'The text you type is sent to a third-party language model service to read out facts. Nothing is saved on this server.';

export interface AppOptions {
  /** Test hook: supply a provider instead of reading environment variables. */
  providerResolver?: () => { ok: true; provider: LlmProvider } | { ok: false; error: ExtractionError };
  /** Test hook: override the covered state. */
  state?: string;
  rulesDir?: string;
}

const STATUS_FOR: Record<ExtractionError['code'], number> = {
  config: 503,
  input_empty: 400,
  input_too_long: 400,
  extraction_failed: 422,
  provider_error: 502,
  unsupported_file: 415,
  file_too_large: 413,
  vision_unsupported: 501,
};

/** Log the error class and route only. Never the body, the text or any values. */
function logError(route: string, e: unknown): void {
  const cls = e instanceof Error ? e.name : 'Error';
  console.error(`[error] ${route} ${cls}`);
}

export async function buildApp(options: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 64 * 1024 }) // logger off: no request or body logging;
  const resolver = options.providerResolver ?? (() => resolveProvider());

  app.get('/api/config', async () => ({
    state: options.state ?? loadConfiguredState(),
    disclaimer: DISCLAIMER,
    privacyNotice: PRIVACY_NOTICE,
    maxInputChars: MAX_INPUT_CHARS,
    extractionConfigured: resolver().ok,
    documentExtractionConfigured: (() => {
      const r = resolver();
      return r.ok && isVisionProvider(r.provider);
    })(),
    maxDocumentBytes: MAX_DOCUMENT_BYTES,
  }));

  app.post('/api/extract', async (req, reply) => {
    const body = req.body as { text?: unknown } | null;
    if (!body || typeof body.text !== 'string') {
      return reply.code(400).send({ error: { code: 'bad_request', message: 'Send { "text": "..." }.' } });
    }
    const resolved = resolver();
    if (!resolved.ok) return reply.code(STATUS_FOR[resolved.error.code]).send({ error: resolved.error });
    const result = await extractFacts(body.text, resolved.provider);
    if (!result.ok) return reply.code(STATUS_FOR[result.error.code]).send({ error: result.error });
    return { facts: result.facts, disclaimer: DISCLAIMER };
  });

  // Photo or PDF. The file is held in memory for this request only. It is never written or logged.
  app.post('/api/extract-document', { bodyLimit: Math.ceil(MAX_DOCUMENT_BYTES * 1.4) + 4096 }, async (req, reply) => {
    const body = req.body as { mimeType?: unknown; dataBase64?: unknown } | null;
    if (!body || typeof body.mimeType !== 'string' || typeof body.dataBase64 !== 'string') {
      return reply.code(400).send({ error: { code: 'bad_request', message: 'Send { "mimeType": "...", "dataBase64": "..." }.' } });
    }
    const resolved = resolver();
    if (!resolved.ok) return reply.code(STATUS_FOR[resolved.error.code]).send({ error: resolved.error });
    const result = await extractFactsFromDocument({ mimeType: body.mimeType, dataBase64: body.dataBase64 }, resolved.provider);
    if (!result.ok) return reply.code(STATUS_FOR[result.error.code]).send({ error: result.error });
    return { facts: result.facts, disclaimer: DISCLAIMER };
  });

  app.post('/api/evaluate', async (req, reply) => {
    const body = req.body as { facts?: unknown } | null;
    const v = validateFacts(body?.facts);
    if (!v.ok) {
      return reply.code(400).send({
        error: { code: 'invalid_facts', message: 'Some answers are not valid.', fields: v.errors },
      });
    }
    try {
      const r = await evaluate(v.facts, { state: options.state, rulesDir: options.rulesDir });
      return {
        decisions: r.decisions,
        ruleErrors: r.ruleErrors,
        followUps: followUps(r.decisions),
        checklist: r.checklist,
        disclaimer: DISCLAIMER,
      };
    } catch (e) {
      logError('/api/evaluate', e);
      const code = e instanceof EngineLimitError ? 'engine_limit' : 'engine_error';
      return reply.code(500).send({ error: { code, message: 'The rule engine could not finish. Please try again.' } });
    }
  });

  app.setErrorHandler((e, req, reply) => {
    logError(req.routeOptions?.url ?? 'unknown', e);
    const status = typeof (e as { statusCode?: number }).statusCode === 'number' ? (e as { statusCode: number }).statusCode : 500;
    reply.code(status >= 400 && status < 600 ? status : 500).send({
      error: { code: 'server_error', message: 'Something went wrong. Please try again.' },
    });
  });

  const webDir = join(ROOT, 'dist', 'web');
  if (existsSync(webDir)) await app.register(fastifyStatic, { root: webDir });

  return app;
}
