# Tasks: Prolog Necromancer

Status: APPROVED. MVP implemented (groups 0 to 9). Stretch (group 10) is also built. Open items are marked `[ ]` below: 9.3 needs your key and one real run, 7.3 needs a write to `.kiro/settings/`, 8.3 needs a new session.

Order follows your MVP list. Each group ends with a checkpoint where all tests written so far must pass. Task groups 1 to 6 are the six MVP items. Groups 0 and 7 to 9 hold setup, MCP, Kiro artifacts and cross-cutting tests. Group 10 (stretch) starts only after group 9 passes.

Conventions: `Req` lists requirement ids from requirements.md. `Test` names the test file from design.md section 14. Write the test with the code in the same task.

---

## Group 0. Project setup

- [x] 0.1 Initialize the package: `package.json`, `tsconfig.json`, `vitest` config, scripts `gen`, `dev`, `build`, `test`, `test:rules`, `mcp`. Dependencies: `tau-prolog@0.3.4`, `ajv`, `fastify`, `@modelcontextprotocol/sdk`, `react`, `vite`, `json-schema-to-typescript`, `tsx`, `vitest`. Add `.gitignore` (`node_modules`, `dist`, `.env`). Add `.env.example` with `LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL` and no real values.
  - Req: R5.2, R10.8
- [x] 0.2 Create the four steering files in `.kiro/steering/` (content as in design section 13).
  - Req: R10.1 to R10.5
- [x] 0.3 Add `config/app.config.json` with `{ "state": "SAMPLE_STATE" }` and a README note that the state is chosen later.
  - Req: R8.8
- [x] 0.4 Add a README with the line "Informational tool. Confirm with the issuing office." and a short "UNVERIFIED rules" notice.
  - Req: R8.7

## Group 1. Fact schema (MVP 1)

- [x] 1.1 Write `schema/facts.schema.json` (draft 2020-12): 8 fields, all required keys, all nullable, constraints from R2.4, `additionalProperties: false`, a `description` per field.
  - Req: R2.1 to R2.4
- [x] 1.2 Write `schema/vocabulary.json` with placeholder document ids and plain descriptions (for example `disability_certificate`, `age_proof`, `income_proof`). Mark as sample, to be edited later.
  - Req: R2.4
- [x] 1.3 Write `scripts/gen.ts`: generate `src/generated/facts.d.ts` and `src/generated/extraction-prompt.ts` from the schema and vocabulary. The prompt must say "null for anything not stated, never guess, JSON only" and must not read `rules/`.
  - Req: R2.7, R1.4, R5.7, R5.8
- [x] 1.4 Write `src/core/validate.ts`: Ajv 2020 validator, vocabulary check, branded `ValidatedFacts`, `FieldError` list.
  - Req: R2.6, R1.5
- [x] 1.5 Tests: valid object, every field null, each constraint boundary (age 130 and 131, percentage 0 and 100 and 101), unknown field rejected, missing key rejected, empty `documents_held` differs from null, unknown document id rejected.
  - Test: `tests/schema.test.ts`. Req: R2.2 to R2.6
- [x] 1.6 Checkpoint: `npm run gen` is idempotent (second run changes nothing) and tests pass.

## Group 2. Prolog engine with proof trees (MVP 2)

- [x] 2.1 Add `src/core/tau.d.ts` (local types for the tau-prolog calls used) and `src/core/prolog-bridge.ts`: create session with step limit, load the `lists` module, consult files, assert facts, run a query as a promise, convert result terms to JSON. No decision logic here.
  - Req: R3.1, R3.9
- [x] 2.2 Write `engine/core.pl`: dynamic declarations, whitelist of built-in goals, `fact/2` and `unknown_fact/1` handling, meta-interpreter over `clause/2` producing proof nodes (kinds, goal text, facts used, rule id, source).
  - Req: R3.3, R3.4, R3.5
- [x] 2.3 Write the three placeholder rule files `rules/sample_elderly.pl`, `rules/sample_widow.pl`, `rules/sample_disability.pl` following design section 5. Every value commented `UNVERIFIED placeholder`. Every `rule_source` has empty fields.
  - Req: R3.2, R8.1, R8.2, R8.9
- [x] 2.4 Write `src/core/lint.ts` and wire it into rule loading. A file that fails lint or parse is reported by name and skipped, other files still load.
  - Req: R3.8
- [x] 2.5 Write `src/core/engine.ts`: per-call isolated session, canonicalize state strings, assert non-null facts and `unknown_fact` for nulls, load rules, return raw results. Accept only `ValidatedFacts`, throw `InvalidFactsError` otherwise.
  - Req: R3.6, R3.7, R1.5
- [x] 2.6 Tests: parse and load of each rule file, `:- dynamic(...)` present for every defined predicate, session isolation (two evaluations in a row do not leak facts), step limit raises `EngineLimitError`, lint failures with one bad-file fixture per lint rule, determinism (same input twice gives identical JSON).
  - Test: `tests/lint.test.ts`, `tests/engine-core.test.ts`. Req: R3.1 to R3.10
- [x] 2.7 Checkpoint: all tests pass.

## Group 3. Three-valued outcome (MVP 3)

- [x] 3.1 In `engine/core.pl`, implement the status algebra from design 6.3: clause required-facts analysis, clause status, rule status (OR over clauses), scheme status (strict AND), missing-fact union.
  - Req: R4.1 to R4.4
- [x] 3.2 In `engine.ts`, build `Decision` objects: outcome, `missingFacts` (de-duplicated, schema order), `verification` computed from `unverified` flags in the tree, `proof` required, disclaimer constant. Evaluate all schemes per call.
  - Req: R4.5 to R4.9, R1.6, R8.7
- [x] 3.3 Create `tests/fixtures/` synthetic rule set (AND, OR clauses, nested user predicates, array fact) for semantics tests that do not depend on placeholder values.
  - Req: R11.5
- [x] 3.4 Semantics tests on the fixture: all-known pass, one fail, one null, null plus a failing known fact (stays `needs_info`), OR with one passing clause and one clause missing facts (passes), OR with no passing clause and one unknown, null never defaulted (0 and empty list are not substituted), missing list complete, ordered, de-duplicated, proof shows which rule needed which missing fact.
  - Test: `tests/engine-semantics.test.ts`. Req: R4, R11.5
- [x] 3.5 Table-driven cases for the real placeholder schemes: at least 5 `eligible`, 5 `not_eligible`, 5 `needs_info` per scheme in `tests/cases/<scheme>.json`, plus `tests/table.test.ts` (each case runs twice and compares JSON). Include state-mismatch and null-state cases.
  - Test: `tests/table.test.ts`. Req: R11.1, R8.9
- [x] 3.6 Checkpoint: all tests pass.

## Group 4. Fact extraction (MVP 4)

- [x] 4.1 Write `src/llm/provider.ts` (`LlmProvider` interface) and `src/llm/mock.ts` (`MockProvider` with queued raw strings).
  - Req: R5.1, R5.11
- [x] 4.2 Write `src/llm/extractor.ts`: length limit, API key check from environment, call, `JSON.parse`, `validateFacts`, one retry with a note listing failed field paths only, typed errors, return `{ facts } | { error }`.
  - Req: R5.2 to R5.6, R5.12, R1.1
- [x] 4.3 Tests: valid output; invalid then valid; invalid twice returns `ExtractionError` and no facts; non-JSON; extra field `eligible` rejected; missing key gives `ConfigError` with zero provider calls; input over limit; retry note contains no values or user text.
  - Test: `tests/extractor.test.ts`. Req: R11.6, R11.4a
- [x] 4.4 Write `tests/parity.test.ts`: two mock providers returning the same facts in different raw formatting; assert identical `Decision[]` including proofs.
  - Req: R11.2
- [x] 4.5 Write `tests/hard-principle.test.ts`: (a) extra-field rejection, (b) static import boundary scan, (c) `evaluate()` throws on invalid input, (d) generated prompt contains no rule ids, parameter names or numbers from `rules/`.
  - Req: R1.1 to R1.7, R11.4
- [x] 4.6 Provider adapter. Built as a generic OpenAI-compatible adapter (`src/llm/adapters/openai-compatible.ts`) so no vendor had to be chosen: it reads `LLM_API_KEY`, `LLM_MODEL` and `LLM_BASE_URL`, uses JSON mode, supports images and PDFs, refuses plain http to non-local hosts, and reports HTTP status only on errors.
  - Tested against a real local HTTP server. **Not yet run against a real provider.** That needs your key (task 9.3).
  - Req: R5.1, R5.2
- [x] 4.7 Checkpoint: all tests pass.

## Group 5. Proof viewer and web app (MVP 5)

- [x] 5.1 Write `src/core/presentation.ts` (`present(decision)`) and `src/core/explain.ts` (deterministic text from a proof node).
  - Req: R6.5, R6.6, R9.4
- [x] 5.2 Write Fastify server `src/server/`: `POST /api/extract`, `POST /api/evaluate`, `GET /api/config`. Body logging disabled, error logs contain only class and route. Serve built UI statically.
  - Req: R8.4, R8.5, R5.3
- [x] 5.3 Build the React UI: `InputPanel` (third-party LLM notice, disclaimer), `FactsEditor` (null shown as "Unknown", per-field validation, edits replace extracted values), `ResultCard` per scheme.
  - Req: R5.9, R5.10, R6.1, R8.3, R8.7
- [x] 5.4 Build `ProofTree`: ARIA tree roles, `aria-expanded`, arrow-key and Enter/Space handling, root expanded and the rest collapsed, per-node rule id, text, goal, status, facts used, citation or "UNVERIFIED RULE" badge, missing-fact display.
  - Req: R6.2, R6.3, R6.4, R6.7, R6.8
- [x] 5.5 Tests: presenter never returns verified tone or banned words (`official`, `confirmed`, `approved`) for unverified decisions; rendered component tests for badge on unverified rules, expand and collapse by keyboard, citation shown when the source is complete (use the fixture rule set for the complete-source case); `tests/sources.test.ts` (every rule has a complete source or is flagged; the flagged set equals the set with empty or incomplete sources).
  - Test: `tests/presentation.test.ts`, `tests/proof-tree.test.tsx`, `tests/sources.test.ts`. Req: R11.3, R11.8
- [x] 5.6 Checkpoint: all tests pass. Run the app once and confirm the badge is visible on every placeholder result.

## Group 6. Follow-up questions (MVP 6)

- [x] 6.1 Write `src/core/followups.ts`: question template table keyed by field, union of missing facts in schema order, enum options from the schema.
  - Req: R7.1 to R7.4
- [x] 6.2 Return `followUps` from `/api/evaluate`. Build the `FollowUps` panel: typed inputs, validation, skip button, re-evaluation after each answer, hidden when empty.
  - Req: R7.5 to R7.8
- [x] 6.3 Tests: follow-up fields equal the missing-facts union exactly; no question for a non-null fact; none when no scheme is `needs_info`; invalid answer keeps the field null; skip keeps it null; answering the last missing fact removes the question and changes the outcome.
  - Test: `tests/followups.test.ts`. Req: R11.7
- [x] 6.4 End-to-end test with the mock provider through the HTTP API: messy paragraph, extraction, evaluation with `needs_info`, one answer, re-evaluation to a final outcome.
  - Test: `tests/e2e.test.ts`. Req: Definition of done
- [x] 6.5 Checkpoint: all tests pass.

## Group 7. MCP server

- [x] 7.1 Write `src/mcp/server.ts` with the five tools, each with an input schema and typed errors, reusing `core` and `llm` modules.
  - Req: R9.1 to R9.3, R9.5, R9.7, R9.9
- [x] 7.2 `explain_proof` uses `explain.ts` only. `run_rule_tests` runs `vitest run --reporter=json` as a child process and returns counts and failing test names only.
  - Req: R9.4, R9.6, R9.10
- [ ] 7.3 Register in `.kiro/settings/mcp.json` with no key in the file. Confirm how Kiro passes environment variables and record the result in the README.
  - **Blocked:** a permission rule denies writes to `.kiro/settings/`. The same config is in `mcp.json.example` at the repo root. Copy it to `.kiro/settings/mcp.json` (or approve the write). The API key stays out of the file: `src/mcp/main.ts` loads a git-ignored `.env` from the repo root. `tests/mcp.test.ts` checks the example now and checks `.kiro/settings/mcp.json` as soon as it exists.
  - Req: R9.8
- [x] 7.4 Tests: each tool with valid and invalid input, outputs include the disclaimer, no input text in server stderr.
  - Test: `tests/mcp.test.ts`. Req: R9
- [x] 7.5 Checkpoint: all tests pass.

## Group 8. Kiro hooks

- [x] 8.1 Create the hook that runs `npm run test:rules` on save of `rules/*.pl`. Confirm the hook file format against Kiro's schema before writing.
  - Req: R10.6
- [x] 8.2 Create the hook that runs `npm run gen` then `npm run test:rules` on change to `schema/*.json`.
  - Req: R10.7
- [x] 8.3 Verify both hooks fire: save a rule file and a schema file, check the output, then revert the trivial edits.
  - **Partly done:** hooks are created with Kiro's `createHook` tool and become active at the next session start, so a live firing is not possible in this session. Verified instead: both matcher regexes against Windows and POSIX sample paths (including that `tests/fixtures/**/fixture.pl` and `engine/core.pl` do not match), and both commands run and pass. Remaining: save a file in a new session and confirm the output.
  - **Schema hook fired for real:** saving `schema/facts.schema.json` at 17:47:00.051 regenerated `src/generated/*` at 17:47:00.70, before any manual `npm run gen`. The rules hook uses the same `PostFileSave` trigger; its test run leaves no file behind, so it was not observed directly.
  - Req: R10.6, R10.7

## Group 9. Cross-cutting tests and definition of done

- [x] 9.1 Write `tests/privacy.test.ts`: a sentinel string in the input must not appear in console output, server logs, or any `fs` write during extract, evaluate and MCP calls. Also assert the UI code does not reference `localStorage`, `sessionStorage`, `indexedDB` or cookies.
  - Test: `tests/privacy.test.ts`. Req: R8.4, R8.5, R11.9
- [x] 9.2 Confirm `npm test` runs every test file and passes with one command.
  - Req: R11.10
- [x] 9.3 Manual run through the definition of done: paste a messy paragraph, see three-valued results with UNVERIFIED badges, open a proof, answer a follow-up, see the updated result. Needs your LLM provider and key (task 4.6).
  - **Real model, command line: passed.** `npm run smoke:llm` with Gemini `gemini-4-hydrogen` (free tier, made-up text). Valid facts on the first try in about 17 s, three-valued results from the rules, one follow-up question. Finding: hedged values ("67 i think", "maybe 20 yrs", "around 4000 a month") were extracted as numbers instead of null.
  - **Fixed:** the extraction prompt now says hedged or approximate values are null (test in `tests/hard-principle.test.ts`). Rerun with `gemini-2.5-flash`: the three hedged values came back null and became follow-up questions; the same facts stated plainly were still extracted. `gemini-4-hydrogen` returned HTTP 503 (overloaded) at the time, so `.env` now uses `gemini-2.5-flash`.
  - **Real server over HTTP: passed.** The server loaded `.env`, served the built UI, extracted facts through Gemini ("maybe 3000 a month, not sure" gave income null), evaluated, returned follow-ups, and re-evaluated after an income answer (elderly and widow became eligible, disability still needs the percentage). All results unverified, all with proofs.
  - **Browser: passed.** `npm run test:browser` (Playwright, installed Microsoft Edge, real Gemini, made-up text) runs the whole definition of done: paragraph, facts (hedged income left unknown), three unverified results, proof opened by mouse and keyboard, invalid follow-up refused, valid answer updates the result, nothing stored, no console or HTTP errors. Screenshots go to `test-results/screens/` (git-ignored).
  - Req: Definition of done
- [x] 9.4 Traceability check: every requirement id in requirements.md is referenced by at least one test or task. Fix gaps.
  - Done by script: 12 requirements, 102 sub-requirements. Only R8.6 (no accounts, no database, no legal advice) had no task reference. It is covered by `tests/privacy.test.ts` ("no database or storage packages", "no accounts").

## Group 10. Stretch (start only after group 9 passes and you confirm)

- [x] 10.1 Document photo or PDF input through a vision-capable provider, with the same validation, retry and null rules.
  - Built on a VisionProvider interface and tested with MockVisionProvider. No real vision adapter exists until you name a provider (task 4.6).
  - Req: R12.1
- [x] 10.2 Voice input through browser speech recognition, with no audio sent to the server.
  - Tested with a fake recognizer in jsdom. Not tried in a real browser or with a real microphone.
  - Req: R12.2
- [x] 10.3 Document checklist derived from the rule files only.
  - Req: R12.3
- [x] 10.4 Re-run the full suite and confirm R1 to R11 are unchanged.
  - Req: R12.4

---

## Your inputs needed later

| Item | Needed by |
|---|---|
| LLM provider name | Task 4.6 |
| State name for `config/app.config.json` | Before real rules |
| Official orders for each scheme (document, section, date, thresholds) | After MVP works with placeholders |
| Document id vocabulary for the chosen state | With real rules |
