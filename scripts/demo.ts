// Records a narrated demo video of the running app (http://127.0.0.1:5173). At least 2 minutes 40 seconds long.
// MADE-UP text only. One real LLM call. Output: demo/prolog-necromancer-demo.webm and demo/step-*.png
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Locator, type Page } from '@playwright/test';

const BASE = 'http://127.0.0.1:5173';
const OUT = join(process.cwd(), 'demo');
const MIN_SECONDS = 172; // target 2:40 plus a small safety margin
const PARAGRAPH =
  'My aunt (made-up example) is 64 and a widow. She has lived in Sample State for 12 years. ' +
  'She earns maybe 2500 a month from sewing, not sure. She has an age certificate.';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let step = 0;
let started = 0;

/** Caption bar at the bottom. It ignores the mouse, so it never blocks the app. */
async function caption(page: Page, text: string, hold = 4000) {
  await page.evaluate((t) => {
    let el = document.getElementById('demo-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'demo-caption';
      el.setAttribute('aria-hidden', 'true');
      Object.assign(el.style, {
        position: 'fixed', left: '0', right: '0', bottom: '0', zIndex: '9999', pointerEvents: 'none',
        background: 'rgba(22,19,42,0.92)', color: '#fff', font: '600 21px "Inter Variable", system-ui, sans-serif',
        padding: '16px 28px', textAlign: 'center', lineHeight: '1.35', borderTop: '3px solid #a895ff',
      });
      document.body.appendChild(el);
    }
    el.textContent = t;
  }, text);
  step++;
  await page.screenshot({ path: join(OUT, `step-${String(step).padStart(2, '0')}.png`) });
  await pause(hold);
}

async function show(target: Locator, block: ScrollLogicalPosition = 'start') {
  await target.first().evaluate((el, b) => el.scrollIntoView({ behavior: 'smooth', block: b }), block);
  await pause(1100);
}

/** Slowly scroll the page by a distance, so the viewer can follow. */
async function glide(page: Page, dy: number, ms = 2500) {
  const steps = 25;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dy / steps);
    await pause(ms / steps);
  }
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true, slowMo: 90 });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  colorScheme: 'light',
  recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
});
const page = await context.newPage();
started = Date.now();

try {
  await page.goto(BASE);
  await page.getByText(/Covers one state/).waitFor();
  await page.addStyleTag({ content: 'body { padding-bottom: 96px; }' }); // room for the caption bar

  // ---- Intro ----
  await caption(page, 'Prolog Necromancer: an LLM only reads the facts. Prolog rules alone decide, with a proof.', 6000);
  await caption(page, 'This is a demo with SAMPLE rules and MADE-UP data. Informational tool. Confirm with the issuing office.', 5500);
  await show(page.getByRole('navigation', { name: 'Progress' }), 'center');
  await caption(page, 'Four steps: Describe → Review facts → Results → Refine.', 5000);

  // ---- Step 1: Describe ----
  await show(page.locator('#input-heading'));
  await caption(page, 'Step 1 · Describe: type a messy paragraph in your own words.', 3000);
  await page.getByLabel('Your text').click();
  await page.getByLabel('Your text').pressSequentially(PARAGRAPH, { delay: 35 });
  await pause(1000);
  await page.locator('.mic-btn').hover();
  await caption(page, 'You can also speak instead of typing. Speech becomes text in the browser; the app never stores audio.', 5000);
  await page.locator('.dropzone').hover();
  await show(page.locator('.dropzone'), 'center');
  await caption(page, 'Or drop a photo or PDF of a document here. It is read, never saved.', 4500);

  await show(page.locator('#input-heading'));
  await caption(page, 'Press "Read the facts". A skeleton shows while the language model reads.', 1800);
  await page.getByRole('button', { name: 'Read the facts from my text' }).click();
  await page.getByLabel('age', { exact: true }).waitFor({ timeout: 90_000 });

  // ---- Step 2: Review facts ----
  await show(page.locator('#facts-heading'));
  await caption(page, 'Step 2 · Review facts: the model filled a fixed form. It never decides eligibility.', 5000);
  await page.getByLabel('yearly income (in rupees)').hover();
  await caption(page, '"maybe 2500 a month, not sure" is hedged, so income stays Unknown. Nothing is guessed.', 5500);
  await caption(page, 'Every empty box gets an "Unknown" chip, and you can fill or correct any fact yourself.', 5000);
  await show(page.getByRole('radiogroup', { name: 'age proof' }), 'center');
  await caption(page, 'Documents: Has it / Doesn’t have / Unknown. Only the age certificate was mentioned…', 5000);
  await caption(page, '…so the disability certificate is Unknown, not "doesn’t have". Silence never counts as a no.', 5000);

  // ---- Step 3: Results ----
  await caption(page, 'Step 3 · Results: the Prolog rules run on these facts.', 2000);
  await page.getByRole('button', { name: 'Check eligibility' }).click();
  await page.getByRole('article').first().waitFor();
  await show(page.locator('#results-heading'));
  await caption(page, 'A summary strip on top. Three-valued answers: likely eligible, likely not eligible, or need more information.', 6000);
  await caption(page, 'Each card says it in words and with an icon, never by colour alone. Here every scheme needs one more fact.', 5500);
  const widow = page.getByRole('article', { name: /Widow/ });
  await show(widow, 'start');
  await widow.locator('.badge').focus();
  await caption(page, 'The UNVERIFIED RULE badge appears once. Its tooltip explains: sample values, no official source yet.', 6000);
  await page.keyboard.press('Escape'); // dismiss the tooltip
  await widow.locator('.needs').hover();
  await caption(page, '"Still needed" chips list exactly what is missing for this scheme.', 4500);

  // ---- Proof ----
  await widow.getByRole('button', { name: 'Show how this was worked out' }).click();
  await show(widow.getByRole('tree'), 'start');
  await caption(page, 'The proof is a timeline: ✓ met, ✕ not met, ? unknown. Each step is a plain sentence first.', 6000);
  await widow.getByRole('treeitem').nth(1).focus();
  await page.keyboard.press('ArrowRight');
  await pause(800);
  await page.keyboard.press('ArrowDown');
  await caption(page, 'It works with the keyboard too: arrow keys move and open steps.', 4500);
  await widow.getByRole('button', { name: 'Details' }).nth(2).click();
  await caption(page, '"Details" shows the facts used, the source citation and the rule id behind each sentence.', 6000);
  await widow.getByRole('button', { name: 'Expand all' }).click();
  await glide(page, 520, 3000);
  await caption(page, 'Expanded: "Check: 64 is at least 30. Yes."  The income rule is waiting: "We need to know: yearly income".', 6500);

  // ---- Step 4: Refine ----
  await show(page.locator('#followups-heading'));
  await caption(page, 'Step 4 · Refine: follow-up questions come only from what is missing.', 5000);
  const follow = page.getByRole('region', { name: 'A few more questions' });
  await follow.getByRole('group', { name: /^Do you have a disability certificate\?/ }).getByText('No', { exact: true }).click();
  await pause(800);
  await follow.getByLabel('What is your total income for one year, in rupees?').click();
  await follow.getByLabel('What is your total income for one year, in rupees?').pressSequentially('30000', { delay: 120 });
  await pause(800);
  await caption(page, 'Answer: no disability certificate, income 30000. Skip any question you cannot answer.', 5000);
  await caption(page, 'Press "Update my result". The rules run again. The language model is not called.', 2500);
  await follow.getByRole('button', { name: 'Update my result' }).click();
  await widow.and(page.locator('[data-outcome="eligible"]')).waitFor();

  await show(page.locator('#results-heading'));
  await caption(page, '"What changed": Elderly and Widow moved from "need more information" to "likely eligible".', 6500);
  await caption(page, 'Changed cards are highlighted. Disability still needs the percentage, so it stays a question.', 5500);

  // ---- Checklist ----
  await show(page.locator('#checklist-heading'));
  await caption(page, 'Documents to have ready, read from the rule files only. The "No" answer is now recorded.', 5500);

  // ---- Stepper navigation ----
  await show(page.getByRole('navigation', { name: 'Progress' }), 'center');
  await caption(page, 'The stepper now shows Refine. Click any reached step to jump back.', 3500);
  await page.getByRole('navigation', { name: 'Progress' }).getByRole('button', { name: /Review facts/ }).click();
  await pause(1500);
  await caption(page, 'Back on "Review facts". Change a fact, then check again: results always come from the rules.', 5000);

  // ---- Dark theme ----
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await pause(800);
  await caption(page, 'Light and dark themes. The choice lives in memory only: nothing is stored in your browser.', 5000);
  await page.getByRole('navigation', { name: 'Progress' }).getByRole('button', { name: /Results/ }).click();
  await pause(1400);
  await glide(page, 700, 3500);
  await caption(page, 'Same meaning in both themes: icon + words for every result, clear focus rings, large touch targets.', 5500);
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await pause(800);

  // ---- Outro ----
  await show(page.locator('#results-heading'));
  await caption(page, 'Every answer here comes from Prolog rules with a full proof, and the LLM never decides.', 5500);
  const elapsed = (Date.now() - started) / 1000;
  const finalHold = Math.max(6000, (MIN_SECONDS - elapsed) * 1000);
  await caption(page, 'Informational tool. Confirm with the issuing office.', finalHold);
} finally {
  await context.close(); // finishes writing the video
  await browser.close();
}

const seconds = Math.round((Date.now() - started) / 1000);
const video = readdirSync(OUT).find((f) => f.endsWith('.webm'));
if (video) renameSync(join(OUT, video), join(OUT, 'prolog-necromancer-demo.webm'));
console.log(`demo saved: ${join(OUT, 'prolog-necromancer-demo.webm')} (${step} steps, about ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')})`);
