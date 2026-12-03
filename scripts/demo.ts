// Records a narrated demo video of the running app (http://127.0.0.1:5173), with a spoken voice-over.
// At least 2 minutes 40 seconds long. MADE-UP text only. One real LLM call.
//
// Voice-over: Windows built-in offline voices (System.Speech) via scripts/tts.ps1. No speech service is called.
// Mixing and encoding: ffmpeg on PATH.
// Output in demo/ (git-ignored):
//   prolog-necromancer-demo.webm   VP8 video + Opus voice-over
//   prolog-necromancer-demo.mp4    H.264 + AAC, for players that cannot open WebM
//   prolog-necromancer-demo.vtt    subtitles (the captions, timed)
//   step-NN.png                    one screenshot per caption
// Options (environment): DEMO_VOICE="Microsoft David Desktop", DEMO_RATE=0 (-10..10), DEMO_MP4=off
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Locator, type Page } from '@playwright/test';

const BASE = 'http://127.0.0.1:5173';
const OUT = join(process.cwd(), 'demo');
const VOICE_DIR = join(OUT, 'voice');
const MIN_SECONDS = 172; // target 2:40 plus a margin
const VOICE = process.env.DEMO_VOICE ?? 'Microsoft Zira Desktop';
const RATE = Number(process.env.DEMO_RATE ?? 0);
const LEAD_MS = 250; // the voice starts just after the caption appears
const TAIL_MS = 700; // a short breath after each line
const PARAGRAPH =
  'My aunt (made-up example) is 64 and a widow. She has lived in Sample State for 12 years. ' +
  'She earns maybe 2500 a month from sewing, not sure. She has an age certificate.';

// ---------------------------------------------------------------------------
// Script: on-screen caption, and what the voice says (when it should differ).
// ---------------------------------------------------------------------------
const LINES = {
  intro1: { text: 'Prolog Necromancer: an LLM only reads the facts. Prolog rules alone decide, with a proof.',
    say: 'This is Prolog Necromancer. A language model only reads the facts. Prolog rules alone make the decision, and every answer comes with a proof.' },
  intro2: { text: 'This is a demo with SAMPLE rules and MADE-UP data. Informational tool. Confirm with the issuing office.',
    say: 'This demo uses sample rules and made-up data. It is an informational tool. Always confirm with the issuing office.' },
  stepper: { text: 'Four steps: Describe → Review facts → Results → Refine.',
    say: 'There are four steps: describe, review the facts, see the results, and refine.' },
  describe: { text: 'Step 1 · Describe: type a messy paragraph in your own words.',
    say: 'Step one. Describe the person in your own words. Messy is fine.' },
  mic: { text: 'You can also speak instead of typing. Speech becomes text in the browser; the app never stores audio.',
    say: 'You can also speak instead of typing. Your browser turns speech into text, and the app never stores audio.' },
  upload: { text: 'Or drop a photo or PDF of a document here. It is read, never saved.',
    say: 'Or drop in a photo or a PDF of a document. It is read, and never saved.' },
  read: { text: 'Press "Read the facts". A skeleton shows while the language model reads.',
    say: 'Press read the facts. A placeholder shows while the language model reads.' },
  facts1: { text: 'Step 2 · Review facts: the model filled a fixed form. It never decides eligibility.',
    say: 'Step two. Review the facts. The model filled in a fixed form. It never decides eligibility.' },
  facts2: { text: '"maybe 2500 a month, not sure" is hedged, so income stays Unknown. Nothing is guessed.',
    say: 'The text said maybe twenty five hundred a month, not sure. That is a hedge, so income stays unknown. Nothing is guessed.' },
  facts3: { text: 'Every empty box gets an "Unknown" chip, and you can fill or correct any fact yourself.',
    say: 'Every empty box is marked unknown, and you can fill in or correct any fact yourself.' },
  docs1: { text: 'Documents: Has it / Doesn’t have / Unknown. Only the age certificate was mentioned…',
    say: 'Each document is either has it, does not have it, or unknown. Only the age certificate was mentioned.' },
  docs2: { text: '…so the disability certificate is Unknown, not "doesn’t have". Silence never counts as a no.',
    say: 'So the disability certificate is unknown, not missing. Silence never counts as a no.' },
  check: { text: 'Step 3 · Results: the Prolog rules run on these facts.',
    say: 'Step three. The Prolog rules run on these facts.' },
  summary: { text: 'A summary strip on top. Three-valued answers: likely eligible, likely not eligible, or need more information.',
    say: 'A summary sits on top. Every answer has three possible values: likely eligible, likely not eligible, or we need more information.' },
  cards: { text: 'Each card says it in words and with an icon, never by colour alone. Here every scheme needs one more fact.',
    say: 'Each card says its answer in words and with an icon, never by colour alone. Right now, every scheme needs one more fact.' },
  badge: { text: 'The UNVERIFIED RULE badge appears once. Its tooltip explains: sample values, no official source yet.',
    say: 'The unverified rule badge appears once. Its tooltip explains that these are sample values, with no official source yet.' },
  needs: { text: '"Still needed" chips list exactly what is missing for this scheme.',
    say: 'Still needed lists exactly what is missing for this scheme.' },
  proof1: { text: 'The proof is a timeline: ✓ met, ✕ not met, ? unknown. Each step is a plain sentence first.',
    say: 'The proof is a timeline. A tick means met, a cross means not met, and a question mark means unknown. Each step reads as a plain sentence.' },
  proof2: { text: 'It works with the keyboard too: arrow keys move and open steps.',
    say: 'It works with the keyboard too. The arrow keys move between steps and open them.' },
  proof3: { text: '"Details" shows the facts used, the source citation and the rule id behind each sentence.',
    say: 'Details shows the facts that were used, the source citation, and the rule behind each sentence.' },
  proof4: { text: 'Expanded: "Check: 64 is at least 30. Yes."  The income rule is waiting: "We need to know: yearly income".',
    say: 'Fully expanded, you can read every check. Sixty four is at least thirty. Yes. The income rule is still waiting for the yearly income.' },
  refine1: { text: 'Step 4 · Refine: follow-up questions come only from what is missing.',
    say: 'Step four. Refine. The follow-up questions come only from what is missing.' },
  refine2: { text: 'Answer: no disability certificate, income 30000. Skip any question you cannot answer.',
    say: 'Here we answer no disability certificate, and an income of thirty thousand. You can skip any question you cannot answer.' },
  update: { text: 'Press "Update my result". The rules run again. The language model is not called.',
    say: 'Press update my result. The rules run again. The language model is not called.' },
  changed1: { text: '"What changed": Elderly and Widow moved from "need more information" to "likely eligible".',
    say: 'What changed shows the difference. The elderly and widow pensions moved from need more information to likely eligible.' },
  changed2: { text: 'Changed cards are highlighted. Disability still needs the percentage, so it stays a question.',
    say: 'Changed cards are highlighted. The disability pension still needs the disability percentage, so it stays a question.' },
  checklist: { text: 'Documents to have ready, read from the rule files only. The "No" answer is now recorded.',
    say: 'The document checklist comes from the rule files only. The answer no is now recorded.' },
  nav1: { text: 'The stepper now shows Refine. Click any reached step to jump back.',
    say: 'The progress bar now shows refine. Click any step you have reached to jump back.' },
  nav2: { text: 'Back on "Review facts". Change a fact, then check again: results always come from the rules.',
    say: 'Back on review facts, you can change any fact and check again. The results always come from the rules.' },
  dark1: { text: 'Light and dark themes. The choice lives in memory only: nothing is stored in your browser.',
    say: 'There are light and dark themes. The choice is kept in memory only. Nothing is stored in your browser.' },
  dark2: { text: 'Same meaning in both themes: icon + words for every result, clear focus rings, large touch targets.',
    say: 'Both themes keep the same meaning: an icon and words for every result, clear focus rings, and large touch targets.' },
  outro1: { text: 'Every answer here comes from Prolog rules with a full proof, and the LLM never decides.',
    say: 'Every answer here comes from Prolog rules, with a full proof. The language model never decides.' },
  outro2: { text: 'Informational tool. Confirm with the issuing office.',
    say: 'Prolog Necromancer is an informational tool. Please confirm with the issuing office. Thank you for watching.' },
} as const;
type Key = keyof typeof LINES;
const KEYS = Object.keys(LINES) as Key[];

// ---------------------------------------------------------------------------
// WAV helpers (PCM 16-bit mono, as written by tts.ps1)
// ---------------------------------------------------------------------------
interface Wav { rate: number; samples: Int16Array }
function readWav(path: string): Wav {
  const b = readFileSync(path);
  let rate = 22050;
  let i = 12;
  while (i + 8 <= b.length) {
    const id = b.toString('ascii', i, i + 4);
    const size = b.readUInt32LE(i + 4);
    if (id === 'fmt ') rate = b.readUInt32LE(i + 12);
    if (id === 'data') {
      const data = b.subarray(i + 8, i + 8 + size);
      return { rate, samples: new Int16Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length)) };
    }
    i += 8 + size + (size % 2);
  }
  throw new Error(`no audio data in ${path}`);
}
function writeWav(path: string, rate: number, samples: Int16Array) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + samples.length * 2, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(samples.length * 2, 40);
  writeFileSync(path, Buffer.concat([h, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)]));
}

// ---------------------------------------------------------------------------
// 1. Voice every line before recording, so each caption can wait for its narration
// ---------------------------------------------------------------------------
rmSync(OUT, { recursive: true, force: true });
mkdirSync(VOICE_DIR, { recursive: true });
writeFileSync(join(VOICE_DIR, 'lines.json'), JSON.stringify(KEYS.map((k) => LINES[k].say)), 'utf8');
console.log(
  execFileSync('powershell', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join('scripts', 'tts.ps1'),
    '-LinesFile', join(VOICE_DIR, 'lines.json'), '-OutDir', VOICE_DIR, '-Voice', VOICE, '-Rate', String(RATE),
  ], { encoding: 'utf8' }).trim(),
);
const clips = new Map<Key, Wav>(KEYS.map((k, i) => [k, readWav(join(VOICE_DIR, `${String(i).padStart(2, '0')}.wav`))]));
const clipMs = (k: Key) => { const c = clips.get(k)!; return (c.samples.length / c.rate) * 1000; };

// ---------------------------------------------------------------------------
// 2. Record
// ---------------------------------------------------------------------------
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let step = 0;
let t0 = 0;
const timeline: { key: Key; at: number; until: number }[] = [];

/** Show a caption, start its narration, and hold until the narration has finished (and at least minHold). */
async function say(page: Page, key: Key, minHold = 3000) {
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
  }, LINES[key].text);
  const at = Date.now() - t0;
  step++;
  await page.screenshot({ path: join(OUT, `step-${String(step).padStart(2, '0')}.png`) });
  const hold = Math.max(minHold, LEAD_MS + clipMs(key) + TAIL_MS) - (Date.now() - t0 - at);
  await pause(Math.max(0, hold));
  timeline.push({ key, at, until: Date.now() - t0 });
}

async function show(target: Locator, block: ScrollLogicalPosition = 'start') {
  await target.first().evaluate((el, b) => el.scrollIntoView({ behavior: 'smooth', block: b }), block);
  await pause(1100);
}

async function glide(page: Page, dy: number, ms = 2500) {
  const steps = 25;
  for (let i = 0; i < steps; i++) {
    await page.mouse.wheel(0, dy / steps);
    await pause(ms / steps);
  }
}

const browser = await chromium.launch({ channel: 'msedge', headless: true, slowMo: 90 });
const context = await browser.newContext({
  viewport: { width: 1280, height: 800 },
  colorScheme: 'light',
  recordVideo: { dir: OUT, size: { width: 1280, height: 800 } },
});
const page = await context.newPage();
t0 = Date.now(); // the recording starts with the page

try {
  await page.goto(BASE);
  await page.getByText(/Covers one state/).waitFor();
  await page.addStyleTag({ content: 'body { padding-bottom: 96px; }' }); // room for the caption bar

  // ---- Intro ----
  await say(page, 'intro1', 5000);
  await say(page, 'intro2', 5000);
  await show(page.getByRole('navigation', { name: 'Progress' }), 'center');
  await say(page, 'stepper', 4500);

  // ---- Step 1: Describe ----
  await show(page.locator('#input-heading'));
  await say(page, 'describe', 2500);
  await page.getByLabel('Your text').click();
  await page.getByLabel('Your text').pressSequentially(PARAGRAPH, { delay: 35 });
  await pause(800);
  await page.locator('.mic-btn').hover();
  await say(page, 'mic', 4500);
  await page.locator('.dropzone').hover();
  await show(page.locator('.dropzone'), 'center');
  await say(page, 'upload', 4000);

  await show(page.locator('#input-heading'));
  await say(page, 'read', 1500);
  await page.getByRole('button', { name: 'Read the facts from my text' }).click();
  await page.getByLabel('age', { exact: true }).waitFor({ timeout: 90_000 });

  // ---- Step 2: Review facts ----
  await show(page.locator('#facts-heading'));
  await say(page, 'facts1', 4500);
  await page.getByLabel('yearly income (in rupees)').hover();
  await say(page, 'facts2', 5000);
  await say(page, 'facts3', 4500);
  await show(page.getByRole('radiogroup', { name: 'age proof' }), 'center');
  await say(page, 'docs1', 4500);
  await say(page, 'docs2', 4500);

  // ---- Step 3: Results ----
  await say(page, 'check', 1500);
  await page.getByRole('button', { name: 'Check eligibility' }).click();
  await page.getByRole('article').first().waitFor();
  await show(page.locator('#results-heading'));
  await say(page, 'summary', 5500);
  await say(page, 'cards', 5000);
  const widow = page.getByRole('article', { name: /Widow/ });
  await show(widow, 'start');
  await widow.locator('.verify-line .badge').focus();
  await say(page, 'badge', 5500);
  await page.keyboard.press('Escape'); // dismiss the tooltip
  await widow.locator('.needs').hover();
  await say(page, 'needs', 4000);

  // ---- Proof ----
  await widow.getByRole('button', { name: 'Show how this was worked out' }).click();
  await show(widow.getByRole('tree'), 'start');
  await say(page, 'proof1', 5500);
  await widow.getByRole('treeitem').nth(1).focus();
  await page.keyboard.press('ArrowRight');
  await pause(800);
  await page.keyboard.press('ArrowDown');
  await say(page, 'proof2', 4000);
  await widow.getByRole('button', { name: 'Details' }).nth(2).click();
  await say(page, 'proof3', 5500);
  await widow.getByRole('button', { name: 'Expand all' }).click();
  await glide(page, 520, 3000);
  await say(page, 'proof4', 6000);

  // ---- Step 4: Refine ----
  await show(page.locator('#followups-heading'));
  await say(page, 'refine1', 4500);
  const follow = page.getByRole('region', { name: 'A few more questions' });
  await follow.getByRole('group', { name: /^Do you have a disability certificate\?/ }).getByText('No', { exact: true }).click();
  await pause(800);
  await follow.getByLabel('What is your total income for one year, in rupees?').click();
  await follow.getByLabel('What is your total income for one year, in rupees?').pressSequentially('30000', { delay: 120 });
  await pause(800);
  await say(page, 'refine2', 4500);
  await say(page, 'update', 2000);
  await follow.getByRole('button', { name: 'Update my result' }).click();
  await widow.and(page.locator('[data-outcome="eligible"]')).waitFor();

  await show(page.locator('#results-heading'));
  await say(page, 'changed1', 6000);
  await say(page, 'changed2', 5000);

  // ---- Checklist ----
  await show(page.locator('#checklist-heading'));
  await say(page, 'checklist', 5000);

  // ---- Stepper navigation ----
  await show(page.getByRole('navigation', { name: 'Progress' }), 'center');
  await say(page, 'nav1', 3000);
  await page.getByRole('navigation', { name: 'Progress' }).getByRole('button', { name: /Review facts/ }).click();
  await pause(1500);
  await say(page, 'nav2', 4500);

  // ---- Dark theme ----
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await pause(800);
  await say(page, 'dark1', 4500);
  await page.getByRole('navigation', { name: 'Progress' }).getByRole('button', { name: /Results/ }).click();
  await pause(1400);
  await glide(page, 700, 3500);
  await say(page, 'dark2', 5000);
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await pause(800);

  // ---- Outro ----
  await show(page.locator('#results-heading'));
  await say(page, 'outro1', 5000);
  const remaining = MIN_SECONDS * 1000 - (Date.now() - t0);
  await say(page, 'outro2', Math.max(6000, remaining));
} finally {
  await context.close(); // finishes writing the video
  await browser.close();
}
const videoMs = Date.now() - t0;

// ---------------------------------------------------------------------------
// 3. Build the voice-over track and join it to the video
// ---------------------------------------------------------------------------
const silent = readdirSync(OUT).find((f) => f.endsWith('.webm'));
if (!silent) throw new Error('no video was recorded');
renameSync(join(OUT, silent), join(OUT, 'silent.webm'));

const rate = clips.get(KEYS[0])!.rate;
const track = new Int16Array(Math.ceil(((videoMs + 2000) / 1000) * rate));
for (const t of timeline) {
  const clip = clips.get(t.key)!;
  const start = Math.round(((t.at + LEAD_MS) / 1000) * rate);
  for (let i = 0; i < clip.samples.length && start + i < track.length; i++) {
    track[start + i] = Math.max(-32768, Math.min(32767, track[start + i] + clip.samples[i]));
  }
}
writeWav(join(VOICE_DIR, 'narration.wav'), rate, track);

const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'inherit' });
const webm = join(OUT, 'prolog-necromancer-demo.webm');
ff(['-i', join(OUT, 'silent.webm'), '-i', join(VOICE_DIR, 'narration.wav'),
  '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'libopus', '-b:a', '64k', '-shortest', webm]);
if ((process.env.DEMO_MP4 ?? 'on') !== 'off') {
  ff(['-i', webm, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', join(OUT, 'prolog-necromancer-demo.mp4')]);
}

// Subtitles: the on-screen captions, timed to the voice.
const stamp = (ms: number) => {
  const d = new Date(Math.max(0, ms));
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}.${String(d.getUTCMilliseconds()).padStart(3, '0')}`;
};
writeFileSync(
  join(OUT, 'prolog-necromancer-demo.vtt'),
  'WEBVTT\n\n' + timeline.map((t, i) => `${i + 1}\n${stamp(t.at)} --> ${stamp(t.until)}\n${LINES[t.key].text}\n`).join('\n'),
  'utf8',
);

rmSync(join(OUT, 'silent.webm'), { force: true });
rmSync(VOICE_DIR, { recursive: true, force: true });
const s = Math.round(videoMs / 1000);
console.log(`demo saved with voice-over (${VOICE}): ${webm} (${step} captions, about ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')})`);
