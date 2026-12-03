// Vercel serverless entry. A thin wrapper: it hands each request to the same Fastify app as `npm start`.
// No logic lives here. Settings (LLM_*) come from the Vercel project's environment variables.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/server/app.ts';
import { registerAllAdapters } from '../src/llm/adapters/index.ts';

let ready: Promise<FastifyInstance> | null = null;

function app(): Promise<FastifyInstance> {
  if (!ready) {
    registerAllAdapters();
    ready = buildApp().then(async (a) => {
      await a.ready();
      return a;
    });
  }
  return ready;
}

/** Vercel rewrites /api/<path> to /api?__p=<path>. Put the original path back before Fastify routes it. */
export function restoreUrl(url: string): string {
  const u = new URL(url, 'http://local');
  const p = u.searchParams.get('__p');
  if (p === null) return url;
  u.searchParams.delete('__p');
  const q = u.searchParams.toString();
  return `/api/${p}${q ? `?${q}` : ''}`;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  req.url = restoreUrl(req.url ?? '/');
  const a = await app();
  a.server.emit('request', req, res);
}
