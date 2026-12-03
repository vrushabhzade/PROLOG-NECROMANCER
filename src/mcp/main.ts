// Entry point for the stdio MCP server. stdout carries the protocol, so nothing else may write to it.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ROOT } from '../core/engine.ts';
import { registerAllAdapters } from '../llm/adapters/index.ts';
import { createMcpServer } from './server.ts';

// Optional local .env in the repo root. It is git-ignored. The API key is never stored in .kiro/settings/mcp.json.
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

registerAllAdapters();
await createMcpServer().connect(new StdioServerTransport());
