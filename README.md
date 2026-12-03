<div align="center">

# ✦ Prolog Necromancer

**Plain facts in, a checkable answer out.**

An eligibility checker for social-assistance pensions (elderly, widow, disability) where a language model only *reads* messy text into fixed facts and a **Prolog rule engine alone decides**, with a full, clickable proof.

![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Prolog](https://img.shields.io/badge/Prolog-tau--prolog%200.3.4-74283c)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![Tests](https://img.shields.io/badge/tests-370%20unit%20%2B%209%20browser-2f9e5f)
![MCP](https://img.shields.io/badge/MCP-5%20tools-5a3fd1)
![Accessibility](https://img.shields.io/badge/a11y-keyboard%20%C2%B7%2044px%20targets%20%C2%B7%20reduced%20motion-5a3fd1)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

> **Informational tool. Confirm with the issuing office.**
> All rules in this repository are **UNVERIFIED samples** with placeholder values. They are not real government thresholds.

<img src="docs/images/3-results.png" alt="Results screen: a summary strip with 2 likely eligible, 0 likely not eligible, 1 needs more information; a 'What changed' box; result cards with icons, an UNVERIFIED RULE badge and 'Still needed' chips" width="820">

</div>

---

## Table of contents

- [Why this exists](#why-this-exists)
- [How it works](#how-it-works)
- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Connect a language model](#connect-a-language-model)
- [Commands](#commands)
- [Writing rules](#writing-rules)
- [The fact schema](#the-fact-schema)
- [Testing](#testing)
- [MCP server](#mcp-server)
- [Built with Kiro](#built-with-kiro)
- [Privacy](#privacy)
- [Accessibility](#accessibility)
- [Project structure](#project-structure)
- [Non-goals](#non-goals)
- [Before real use](#before-real-use)
- [License](#license)

---

## Why this exists

Eligibility decisions should be **auditable**. A language model is good at reading "my aunt is 64, widowed, earns maybe 2500 a month" but it should never be the one saying *yes* or *no*.

So the work is split, and the split is enforced in code and tests:

| Step | Done by | Can it decide? |
|---|---|---|
| Read messy text, a photo or a PDF into fixed JSON facts | LLM | **No.** Output must match a strict schema; anything else (for example `"eligible": true`) is rejected |
| Decide each scheme: eligible / not eligible / needs info | Prolog rules | Yes, and every answer carries a proof tree |
| Explain the answer, ask follow-up questions | Fixed templates | No. Questions come only from the list of missing facts |

**Unknown is never guessed.** A hedged value ("maybe 2500, not sure") stays `null`. A document the text never mentions is *unknown*, not "doesn't have". Missing facts give **"We need more information"** and a follow-up question, never a default.

## How it works

```mermaid
flowchart LR
  T[Messy text / photo / PDF] --> X[Extractor]
  X -->|prompt has no rules| L[(LLM provider)]
  L -->|raw string| X
  X -->|JSON Schema check, retry once| F[Validated facts]
  F --> E[Prolog engine<br/>tau-prolog + core.pl]
  R[rules/*.pl<br/>with source citations] --> E
  E -->|outcome + proof tree| UI[Results, proof, checklist]
  E -->|missing facts only| Q[Follow-up questions]
  Q -->|answers| F
```

- **Three-valued logic.** Each rule clause is `pass`, `fail` or `unknown`. A clause whose facts are `null` is *unknown* and is not run. A scheme is an AND of its rules (any unknown → needs info); alternative clauses of one rule are an OR.
- **Proof trees.** A small meta-interpreter in `engine/core.pl` walks the rules with `clause/2` and records every check, the facts it used and the rule's source.
- **Provenance.** Every rule has `rule_source(Id, Document, Section, Date)`. If any part is empty, the rule is flagged **UNVERIFIED RULE** and the result is never presented as official.

## Features

**Core**
- Fixed fact schema (JSON Schema 2020-12), every field nullable; TypeScript types and the extraction prompt are generated from it
- Prolog engine in pure JavaScript (no system Prolog install), one isolated session per request, step limit, deterministic output
- Rule linter: rejects bad syntax, undeclared predicates, recursion, cuts, negation, unknown fact fields and unknown document ids
- Per-document three-valued status: `documents_held` / `documents_not_held` / not mentioned
- LLM behind a provider interface; strict JSON, schema validation, one retry that repeats no values, then a typed error

**Interface**
- 4-step flow: **Describe → Review facts → Results → Refine**
- Voice input (browser speech recognition) and drag-and-drop photo / PDF upload
- Editable facts with "Unknown" chips and segmented controls for documents (Has it / Doesn't have / Unknown)
- Result cards with icon + words, "Still needed" chips, a single UNVERIFIED badge with tooltip
- Proof timeline (✓ met · ✕ not met · ? unknown) with plain sentences first and Details for facts, source and rule id
- After answering follow-ups, a **"What changed"** summary (for example *Elderly Pension: We need more information → Likely eligible*)
- Document checklist derived from the rule files only
- Light and dark themes, Inter + Noto Sans Devanagari (bundled, no font CDN)

## Screenshots

| Describe | Review facts |
|---|---|
| <img src="docs/images/1-describe.png" alt="Step 1: large text box with a messy made-up paragraph, a mic button and a drag-and-drop upload zone" width="420"> | <img src="docs/images/2-review-facts.png" alt="Step 2: two-column facts grid with an 'Unknown · not stated clearly' chip and segmented document controls" width="420"> |
| **Proof timeline with Details** | **Dark theme** |
| <img src="docs/images/4-proof.png" alt="Proof timeline: each rule as a sentence with a check icon, 'Met' label and UNVERIFIED RULE marker; one rule's Details open showing facts used, source and rule id" width="420"> | <img src="docs/images/5-dark.png" alt="Results in the dark theme with amber 'need more information' cards" width="420"> |

<p align="center"><img src="docs/images/6-mobile.png" alt="Results on a 360px wide phone screen: summary strip stacked, a card with 'Still needed' chips" width="240"><br><em>Mobile-first, tested at 360px wide</em></p>

All screenshots use made-up data.

## Quick start

**Requirements:** Node.js 20.12 or later (developed on Node 24). No Prolog install needed.

```bash
git clone https://github.com/vrushabhzade/PROLOG-NECROMANCER.git
cd PROLOG-NECROMANCER
npm install
npm test          # 370 unit tests
npm run dev       # API on http://127.0.0.1:3000, UI on http://127.0.0.1:5173
```

Open **http://127.0.0.1:5173**. Without a language model you can still use everything: choose **"Enter facts by hand"**.

## Connect a language model

Copy `.env.example` to `.env` and fill it in. The key is read from the environment only; `.env` is git-ignored and the key is never logged.

| Variable | Meaning |
|---|---|
| `LLM_PROVIDER` | `openai-compatible` (the shipped adapter) |
| `LLM_API_KEY` | Your key. Sent as a Bearer token |
| `LLM_MODEL` | Model name. Use a vision model for photo / PDF upload |
| `LLM_BASE_URL` | API base URL. Plain `http` is accepted only for `localhost` |
| `LLM_JSON_MODE` | Optional. `off` if your server rejects `response_format` |

The adapter speaks the OpenAI-style chat completions API, so it works with many servers. Two free options:

```ini
# Local and private: Ollama on your own machine (nothing leaves it)
LLM_PROVIDER=openai-compatible
LLM_API_KEY=ollama
LLM_MODEL=llama3.2
LLM_BASE_URL=http://localhost:11434/v1
```

```ini
# Google Gemini free tier
LLM_PROVIDER=openai-compatible
LLM_API_KEY=your-key-from-aistudio.google.com
LLM_MODEL=gemini-2.5-flash
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
```

> ⚠️ On Gemini's **free** tier, Google's terms say submitted content may be used to improve its products and read by human reviewers. Use made-up text only. For real people, use a paid tier or a local model.

Check the connection with made-up text: `npm run smoke:llm`.

## Deploy to Vercel

The repo includes `vercel.json`. Vercel runs `npm run build:vercel`, which writes a [Build Output API](https://vercel.com/docs/build-output-api) bundle: the UI as static files, and the API as one Node function that carries the rule and engine files it reads.

1. Import the GitHub repo in Vercel. Leave Framework, Build Command and Output Directory on their defaults; `vercel.json` sets them.
2. Optional: add `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` and `LLM_BASE_URL` under **Settings → Environment Variables**, then redeploy. Without them the site still works with **"Enter facts by hand"**.
3. Test locally first with `npm run build:vercel`.

> ⚠️ A public site with a key set lets **anyone** spend your LLM quota and send text to that provider. Do not use a free-tier key on a public URL where real people may type real details.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | API and UI with live reload |
| `npm run build` / `npm start` | Build the UI into `dist/web` and serve it from the API |
| `npm test` | All unit, engine, API, MCP and component tests |
| `npm run test:rules` | Rule tests only: lint, semantics, table cases, sources (used by the save hook) |
| `npm run test:browser` | Real-browser tests with Playwright on installed Microsoft Edge (needs `npm run dev`) |
| `npm run gen` | Regenerate types, field metadata and the extraction prompt from `schema/` |
| `npm run smoke:llm` | One real LLM call with a made-up paragraph |
| `npm run demo` | Record a demo video with captions and a spoken voice-over (about 5:40) into `demo/` (git-ignored): WebM, MP4 and `.vtt` subtitles. Uses the offline Windows voices and `ffmpeg`; set `DEMO_VOICE="Microsoft David Desktop"` for a male voice |
| `npm run mcp` | Start the MCP server on stdio |

## Writing rules

Rules live in `rules/*.pl`, one file per scheme. Every predicate must be declared with `:- dynamic(Name/Arity).` (tau-prolog syntax). Every rule needs plain text and a source.

```prolog
scheme(sample_elderly, 'Sample Elderly Pension (UNVERIFIED SAMPLE)').

min_age(sample_elderly, 60).                % UNVERIFIED placeholder
scheme_rule(sample_elderly, r_elderly_min_age).

rule_text(r_elderly_min_age, 'The applicant is at least the minimum age').
rule_source(r_elderly_min_age, '', '', '').  % empty -> shown as UNVERIFIED RULE
holds(r_elderly_min_age) :-
    fact(age, A), min_age(sample_elderly, M), A >= M.
```

- Ask about documents with `has_document(disability_certificate)`; never read the document lists directly (the linter rejects it).
- Express alternatives as several `holds/1` clauses (OR). No `;`, `->`, `\+`, `!`, assert or recursion.
- To verify a rule, replace the placeholder value from the official government order and fill `rule_source(Id, 'Order name', 'Section', 'YYYY-MM-DD')`. Then update the boundary cases in `tests/cases/<scheme>.json`.
- The one covered state is set in `config/app.config.json`.

## The fact schema

`schema/facts.schema.json` defines nine nullable fields: `age`, `annual_income`, `residence_state`, `residence_years`, `category`, `disability_percentage`, `marital_status`, `documents_held`, `documents_not_held`. `null` always means unknown. Extra fields are rejected, so the LLM cannot slip in a decision.

## Testing

| Suite | Covers |
|---|---|
| Hard principle | LLM output with `eligible` or any extra field is rejected; `src/core` cannot import `src/llm`; the prompt contains no rule ids, names or values; invalid facts throw |
| Table-driven cases | ≥ 5 eligible, ≥ 5 not eligible, ≥ 5 needs info per scheme, each run twice for determinism |
| Engine semantics | Fixed synthetic rules: strict AND, OR clauses, helper predicates, per-document status, missing-fact order |
| LLM swap parity | Two mock providers with the same facts give identical decisions and proofs |
| Sources | Every rule is fully sourced or flagged UNVERIFIED, exactly |
| Privacy | A sentinel string never reaches logs or disk; no browser storage |
| Extractor and adapter | Retry once, typed errors, no key or text in messages, real local HTTP server |
| UI and browser | Components, the whole app flow, 360px layout, 44px targets, focus rings, reduced motion, dark theme |

```bash
npm test               # 370 tests
npm run test:browser   # 9 browser tests (the full flow makes one real LLM call)
```

## MCP server

`src/mcp/main.ts` exposes the same engine as MCP tools over stdio:

| Tool | Purpose |
|---|---|
| `extract_facts` | Text → validated facts (never a decision) |
| `evaluate_eligibility` | Facts → outcomes, missing facts, proofs, follow-ups, checklist |
| `explain_proof` | Plain-language proof for one scheme, without the LLM |
| `list_rules` | Every rule with its source and verification status |
| `run_rule_tests` | Runs the rule suite and returns counts and failing test names |

To register it in Kiro, copy `mcp.json.example` to `.kiro/settings/mcp.json`. It contains no key.

## Built with Kiro

This project was built spec-first with [Kiro](https://kiro.dev):

- **Spec:** `.kiro/specs/prolog-necromancer/` holds requirements (EARS format), design and tasks
- **Steering:** `.kiro/steering/` holds `rules-are-source-of-truth.md`, `no-guessing.md`, `privacy.md` and `plain-language.md`
- **Hooks:** `.kiro/hooks/` runs the rule tests when a `rules/*.pl` file is saved, and regenerates types and the prompt when the schema changes

## Privacy

- No accounts, no database. Nothing about a person is saved on the server or in the browser (no localStorage, sessionStorage, cookies or IndexedDB; the theme choice is kept in memory only).
- Logs contain the error class and route only, never text or facts.
- The text you type, or a file you upload, is sent to the LLM provider you configure. The UI says so.
- Fonts are bundled, so the page makes no third-party font requests.

## Accessibility

Keyboard-operable proof tree (arrow keys, Enter, Home, End) with roving focus · visible focus rings · 44px minimum touch targets · results announced through a polite live region · outcomes shown by icon **and** words, never colour alone · `prefers-reduced-motion` turns off animation · skip link · works from 360px wide.

## Project structure

```
engine/core.pl            three-valued evaluation, proof trees, checklist (trusted engine code)
rules/*.pl                one file per scheme (sample, UNVERIFIED)
schema/                   facts.schema.json, vocabulary.json (document ids)
config/app.config.json    the one covered state
src/core/                 engine bridge, validator, linter, presentation, follow-ups, explanations
src/llm/                  provider interface, extractor, OpenAI-compatible adapter, mocks
src/server/               Fastify API (stateless)
src/mcp/                  MCP server
src/web/                  React UI
src/generated/            generated from schema/ by `npm run gen`
tests/                    unit, engine, API, MCP and component tests
e2e-browser/              Playwright browser tests
scripts/                  generator, LLM smoke test, demo recorder
docs/images/              README screenshots (made-up data)
```

## Non-goals

No user accounts, no database, no multi-state coverage, no legal advice.

## Before real use

1. Choose the state in `config/app.config.json`.
2. Replace every placeholder value in `rules/*.pl` from official government orders, and fill each `rule_source`.
3. Update the document vocabulary in `schema/vocabulary.json` and the table cases in `tests/cases/`.
4. Use a paid LLM tier or a local model, not a free tier that may keep what is sent.

## License

[MIT](LICENSE) © 2026 Vrushabh Zade. The license covers the code. It does not make the sample rules official, and the tool gives no legal advice.

<div align="center">

**Informational tool. Confirm with the issuing office.**

</div>
