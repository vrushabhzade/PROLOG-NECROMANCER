// Real-model check (task 9.3). Sends MADE-UP text to the configured LLM, then lets the Prolog rules decide.
// Prints the extracted facts and outcomes. Never prints the key. Uses fake data only, so printing is safe.
// Sets process.exitCode instead of calling process.exit, so open network handles close cleanly on Windows.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, evaluate } from '../src/core/engine.ts';
import { followUps } from '../src/core/followups.ts';
import { registerAllAdapters } from '../src/llm/adapters/index.ts';
import { extractFacts, resolveProvider } from '../src/llm/extractor.ts';
import type { LlmProvider } from '../src/llm/provider.ts';

const envFile = join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
registerAllAdapters();

const FAKE_TEXT =
  'ok so this is about my aunt (made-up example). shes 67 now i think, her husband passed away two years back. ' +
  'she lives in Sample State, has been there maybe 20 yrs. she gets around 4000 rupees a month from tailoring. ' +
  'she has her aadhaar and an age certificate but no income certificate yet.';

async function run(provider: LlmProvider): Promise<number> {
  console.log(`Provider: ${provider.name}, model: ${process.env.LLM_MODEL ?? '(none)'}`);
  console.log(`Text (made up): ${FAKE_TEXT}\n`);

  const t0 = Date.now();
  const ex = await extractFacts(FAKE_TEXT, provider);
  console.log(`Extraction took ${Date.now() - t0} ms`);
  if (!ex.ok) {
    const fields = ex.error.fields ? ` fields=${ex.error.fields.join(',')}` : '';
    console.error(`Extraction failed: [${ex.error.code}] ${ex.error.message}${fields}`);
    return 1;
  }
  console.log('Extracted facts (null = unknown):');
  console.log(JSON.stringify(ex.facts, null, 2));

  const r = await evaluate(ex.facts);
  console.log('\nDecisions (from the Prolog rules, not the model):');
  for (const d of r.decisions) {
    const missing = d.missingFacts.length ? `, missing: ${d.missingFacts.join(', ')}` : '';
    console.log(`- ${d.scheme}: ${d.outcome} [${d.verification}]${missing}`);
  }
  const q = followUps(r.decisions);
  console.log(`\nFollow-up questions: ${q.length ? q.map((x) => x.field).join(', ') : 'none'}`);
  console.log('\nInformational tool. Confirm with the issuing office.');
  return 0;
}

const resolved = resolveProvider();
if (!resolved.ok) {
  console.error(`Not configured: ${resolved.error.message}`);
  process.exitCode = 2;
} else {
  process.exitCode = await run(resolved.provider);
}
