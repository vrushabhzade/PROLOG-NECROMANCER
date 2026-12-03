# Requirements: Prolog Necromancer

Status: APPROVED. Refined after design review (R2.4 vocabulary ids, R3.8 lint, R4.4 alternative clauses).

## Introduction

Prolog Necromancer is a web app for checking likely eligibility for social-assistance pension schemes (elderly, widow, disability) in one Indian state, to be chosen later. A user types a messy paragraph. An LLM converts it into a fixed JSON fact object. A Prolog rule engine alone decides eligibility and produces a proof.

Disclaimer shown in the UI and returned by every MCP tool result: **"Informational tool. Confirm with the issuing office."**

## Glossary

- **Fact object**: JSON object conforming to the fact schema. Every field is nullable. `null` means "unknown".
- **Scheme**: One social-assistance pension scheme, defined by a set of rules in `rules/*.pl`.
- **Rule**: One Prolog clause or fact set with a `source` record (document name, section, date).
- **Outcome**: One of `eligible`, `not_eligible`, `needs_info`.
- **Proof tree**: Tree of rule applications, the facts each used, and each rule's source citation.
- **Unverified rule**: A rule whose `source` is empty or incomplete. It is shown with an "UNVERIFIED RULE" badge.
- **Engine**: The tau-prolog-based evaluator plus the meta-interpreter.
- **Extractor**: The module that calls the LLM provider and returns a validated fact object.
- **App**: The web UI and its server-side API.
- **MCP server**: The MCP server in this repo.

## Assumptions

1. Stack is TypeScript on Node.js. The web framework is chosen in design.md.
2. Rules ship with placeholder values marked UNVERIFIED. No real thresholds are written from memory.
3. A scheme's required facts are the facts its rule conditions reference. A scheme is eligible only if all conditions hold.
4. The LLM provider receives the user's text. This is disclosed in the UI (see R8.3).

## Open questions (default shown; reply to change)

1. **Strict vs. short-circuit `needs_info`.** Default (strict, as you wrote it): if any required fact is null, the outcome is `needs_info`, even when another known fact already fails a condition. Alternative: return `not_eligible` when a known fact already fails, since more answers cannot change it. Strict is used below.
2. **LLM provider.** Default: the interface is provider-agnostic and one adapter is shipped, selected by environment variable. Tell me which provider you want first.
3. **UI language.** Default: English only for MVP.

---

## R1. Hard principle: the LLM never decides

**User story:** As a user, I want decisions to come only from auditable rules, so that no model guess can change my result.

1. The Extractor SHALL output only a fact object and SHALL NOT output or return any eligibility outcome, scheme name, rule name, or reasoning text to any caller.
2. The fact schema SHALL set `additionalProperties: false`, so that any extra field from the LLM (for example `eligible`) causes validation failure.
3. The Engine and rule-evaluation modules SHALL NOT import, call, or receive the LLM provider or Extractor. A static check SHALL fail the test suite if that import boundary is violated.
4. The extraction prompt SHALL NOT contain rule text, thresholds, or scheme criteria, and SHALL NOT ask the LLM for a decision.
5. The evaluation function SHALL accept only a schema-validated fact object. IF the input is not valid, THEN the evaluation function SHALL throw a typed error and return no outcome.
6. WHEN any outcome is produced, the App SHALL ensure it originated from the Engine, by attaching a proof tree to every outcome. An outcome without a proof tree SHALL NOT be rendered.
7. The test suite SHALL include a test that fails if any of R1.1 to R1.6 is violated (see R11.4).

## R2. Fact schema

**User story:** As a developer, I want one fixed fact schema, so that extraction, evaluation and UI share one contract.

1. The App SHALL define the fact schema as a JSON Schema file (draft 2020-12) at a single canonical path.
2. The schema SHALL contain exactly these fields: `age`, `annual_income`, `residence_state`, `residence_years`, `category`, `disability_percentage`, `marital_status`, `documents_held`, `documents_not_held`.
3. Every field SHALL accept `null`, and `null` SHALL mean "unknown".
4. The schema SHALL constrain types as follows. `age`: integer, 0 to 130. `annual_income`: number, 0 or more (INR). `residence_state`: string. `residence_years`: number, 0 or more. `category`: enum of `elderly`, `widow`, `disability`. `disability_percentage`: number, 0 to 100. `marital_status`: enum of `single`, `married`, `widowed`, `divorced`, `separated`. `documents_held` and `documents_not_held`: each an array of unique snake_case ids present in `schema/vocabulary.json`, or `null`. The vocabulary lists ids and plain descriptions only, with no eligibility criteria.
5. The system SHALL treat each document as three-valued: held WHEN its id is in `documents_held`, not held WHEN its id is in `documents_not_held`, and unknown otherwise. A list SHALL NOT imply anything about documents it does not name, so an empty or partial `documents_held` never means "does not have". IF an id appears in both lists, THEN validation SHALL fail. Rules SHALL ask about a document only through `has_document(Id)`, and an unknown document SHALL make the clause unknown, report `documents_held` as missing, and name the document in the result's missing documents. (Changed after the browser review: the earlier rule, where an empty or partial list meant "no other documents", let the model's silence count as "does not have".)
6. The system SHALL provide a validator that returns either a valid fact object or a list of field-level errors.
7. WHEN the fact schema file changes, TypeScript types and the extraction prompt SHALL be regenerated from it (see R10.2).

## R3. Prolog engine and proof trees

**User story:** As a reviewer, I want rules in plain Prolog with a proof for each result, so that I can check every step.

1. The Engine SHALL use tau-prolog (pure JavaScript) and SHALL NOT require any system-level Prolog install.
2. Rule files SHALL live in `rules/*.pl`, with one file per scheme.
3. Rule predicates SHALL be declared `:- dynamic`, so that the meta-interpreter can inspect clauses.
4. The Engine SHALL include a meta-interpreter that solves a goal and returns a proof tree.
5. Each proof tree node SHALL contain: the goal, the rule identifier, the facts used (name and value), the node result, the child nodes, and the rule's `source` record.
6. WHEN the Engine loads a fact object, it SHALL assert each non-null field as a Prolog fact and SHALL NOT assert null fields.
7. The Engine SHALL load each fact object into an isolated Prolog session, so that one evaluation cannot affect another.
8. WHEN a rule file is loaded, the Engine SHALL lint it. IF a rule file fails to parse or fails lint (disallowed constructs, missing `dynamic` declaration, missing `rule_text` or `rule_source`, duplicate rule ids, unknown document ids), THEN the Engine SHALL report the file name and error, and SHALL NOT evaluate any scheme from that file. Other valid files SHALL still load.
9. The Engine SHALL terminate each evaluation within a bounded step or time limit. IF the limit is exceeded, THEN the Engine SHALL return an error and no outcome.
10. The Engine SHALL give identical outcomes and identical proof trees for identical fact objects (deterministic).

## R4. Three-valued outcome

**User story:** As a user, I want to know when the system cannot decide, so that I am not given a false yes or no.

1. For each scheme, the Engine SHALL return exactly one of `eligible`, `not_eligible`, `needs_info`.
2. WHEN every required fact for a scheme is non-null and all rule conditions hold, the Engine SHALL return `eligible`.
3. WHEN every required fact for a scheme is non-null and at least one rule condition fails, the Engine SHALL return `not_eligible`.
4. IF any fact required by a scheme's rules is `null`, THEN the Engine SHALL return `needs_info` for that scheme, together with the list of missing fact names. A rule with several clauses (alternatives) is satisfied when any one clause passes, even if another clause needs a null fact. Within one clause, and across the rules of a scheme, any null required fact gives `needs_info`.
5. The Engine SHALL NOT substitute a default, an estimate, or an inferred value for a null fact.
6. The missing-facts list SHALL contain only schema field names, without duplicates, in schema order.
7. WHEN `needs_info` is returned, the proof tree SHALL show which condition needed which missing fact.
8. The Engine SHALL evaluate every scheme for every request and return one result per scheme.
9. WHILE any rule in a scheme's proof tree is unverified, the Engine SHALL set the result's `verification` field to `unverified`, and otherwise to `verified`.

## R5. Fact extraction

**User story:** As a user, I want to type messy text and have facts pulled out, so that I do not have to fill in a form.

1. The Extractor SHALL call the LLM through a provider interface with one method that takes text and returns a raw string.
2. The Extractor SHALL read the provider API key from an environment variable and SHALL NOT read it from source code, config files committed to the repo, or the browser.
3. IF the API key environment variable is missing, THEN the App SHALL show a clear configuration error and SHALL NOT call the provider.
4. The Extractor SHALL request strict JSON output and SHALL validate the response against the fact schema.
5. IF the response is not valid JSON or fails schema validation, THEN the Extractor SHALL reject it and retry the call once.
6. IF the retry also fails validation, THEN the Extractor SHALL return a typed extraction error and no fact object. The App SHALL show the error and SHALL NOT evaluate eligibility.
7. The extraction prompt SHALL instruct the LLM to use `null` for any value not stated in the text, and never to guess.
8. WHEN the user's text states a value ambiguously or contradicts itself, the extraction prompt SHALL instruct the LLM to use `null` for that field.
9. The App SHALL show the extracted fact object to the user, and SHALL let the user correct any field before evaluation.
10. WHEN the user corrects a field, the corrected value SHALL be validated against the schema and used in place of the extracted value.
11. The Extractor SHALL be replaceable by a mock provider with no change to Engine code.
12. The Extractor SHALL apply a maximum input length and SHALL reject longer input with a clear message.

## R6. Proof viewer

**User story:** As a user or caseworker, I want to open a proof, so that I can see why a result was given.

1. The App SHALL display one result card per scheme with the outcome, the verification status, and the disclaimer.
2. The App SHALL render each proof tree as an expandable tree, with every node collapsed except the root.
3. Each node SHALL display the rule identifier, the facts used with values, the node result, and the source citation (document name, section, date).
4. WHERE a rule's `source` is empty or incomplete, the node SHALL display a visible "UNVERIFIED RULE" badge.
5. WHEN a scheme's result has `verification` equal to `unverified`, the result card SHALL display an "UNVERIFIED RULE" badge and the text "Sample rules. Not an official result.", and SHALL NOT use the styling used for verified results.
6. The App SHALL NOT describe an unverified scheme's result as "official", "confirmed" or "approved". The only permitted use of these words in such a result is the negated notice in R6.5 ("Not an official result").
7. The proof viewer SHALL be operable by keyboard and SHALL expose expanded and collapsed state to assistive technology.
8. WHERE a node is a missing-fact node, the viewer SHALL show which fact is missing.

## R7. Follow-up questions

**User story:** As a user, I want to be asked only for what is missing, so that I answer fewer questions.

1. WHEN any scheme returns `needs_info`, the App SHALL generate one follow-up question per missing fact, taken from the union of missing-facts lists.
2. Follow-up questions SHALL be generated only from the missing-facts list. The App SHALL NOT ask about any fact that is already non-null.
3. Question text SHALL come from a fixed template table keyed by schema field name, so that the LLM is not needed to write questions.
4. WHERE a fact has a constrained type (enum), the App SHALL present the allowed options as choices.
5. WHEN the user answers a question, the App SHALL validate the answer against the schema, set that field in the fact object, and re-evaluate all schemes.
6. WHEN a user answer is invalid, the App SHALL show a field-level message and SHALL keep the field null.
7. WHEN no scheme returns `needs_info`, the App SHALL show no follow-up questions.
8. The user SHALL be able to skip a question. A skipped fact SHALL stay null.

## R8. Rule provenance, privacy and scope limits

**User story:** As the project owner, I want sources and privacy rules enforced, so that unverified or personal data is never misused.

1. Each rule SHALL carry a `source` record with fields `document`, `section`, `date`.
2. Placeholder rule files SHALL use sample scheme names (for example `sample_scheme`), SHALL label every placeholder value `UNVERIFIED` in a comment and in data, and SHALL leave `source` empty.
3. The UI SHALL tell the user, before extraction, that the text is sent to a third-party LLM provider.
4. The App SHALL NOT persist any user input, fact object, outcome or proof to disk, a database, browser storage, cookies, or logs. State SHALL exist only in memory for the session.
5. The App and MCP server SHALL NOT write user-supplied text or fact values to logs or error reports.
6. The App SHALL NOT include user accounts, a database, multi-state coverage, or any statement presented as legal advice.
7. Every result view and every MCP result SHALL include the line "Informational tool. Confirm with the issuing office."
8. The App SHALL support exactly one state, set in a single config value.
9. WHERE `residence_state` differs from the configured state, the Engine SHALL return `not_eligible` with a proof node stating the state mismatch, and WHERE `residence_state` is null, the Engine SHALL return `needs_info`.

## R9. MCP server

**User story:** As a Kiro user, I want the engine available as MCP tools, so that I can run it from the IDE.

1. The repo SHALL contain an MCP server exposing these tools: `extract_facts`, `evaluate_eligibility`, `explain_proof`, `list_rules`, `run_rule_tests`.
2. `extract_facts` SHALL take text and return a validated fact object or a typed error, with the same retry-once behavior as R5.
3. `evaluate_eligibility` SHALL take a fact object, validate it, and return the per-scheme outcomes, missing facts and proof trees from the Engine.
4. `explain_proof` SHALL take a fact object and a scheme name and return the proof as plain-language text produced from the proof tree by a deterministic formatter, without calling the LLM.
5. `list_rules` SHALL return each rule's identifier, scheme, source record, and verification status.
6. `run_rule_tests` SHALL run the rule test suite and return pass and fail counts with failing case names.
7. Each tool SHALL define an input schema and SHALL reject invalid input with a typed error.
8. The MCP server SHALL be registered in `.kiro/settings/mcp.json` and SHALL NOT store the API key in that file.
9. The MCP server SHALL reuse the same Engine and Extractor modules as the web app, without duplicate logic.
10. The MCP server SHALL obey R8.4 and R8.5 (no persistence, no personal data in logs).

## R10. Kiro artifacts

**User story:** As the project owner, I want steering and hooks in the repo, so that the rules of the project are applied automatically.

1. The repo SHALL contain `.kiro/steering/` files: `rules-are-source-of-truth.md`, `no-guessing.md`, `privacy.md`, `plain-language.md`.
2. `rules-are-source-of-truth.md` SHALL state that eligibility logic lives only in `rules/*.pl`, never in TypeScript or prompts.
3. `no-guessing.md` SHALL state that `null` is preferred over invention, and that legal values SHALL NOT be written from memory or fabricated.
4. `privacy.md` SHALL state that no personal data is persisted and state is in-memory only.
5. `plain-language.md` SHALL state the reading level and wording rules for UI text and proof explanations.
6. The repo SHALL contain a hook in `.kiro/hooks/` that runs the rule test suite WHEN any `rules/*.pl` file is saved.
7. The repo SHALL contain a hook in `.kiro/hooks/` that regenerates TypeScript types and the extraction prompt WHEN the fact schema file changes.
8. This spec SHALL use EARS format, with one task group per MVP item in tasks.md.

## R11. Tests

**User story:** As a maintainer, I want tests that lock in the hard principle and the rules, so that regressions are caught.

1. The suite SHALL include table-driven tests with at least 5 `eligible`, 5 `not_eligible` and 5 `needs_info` cases per scheme, each declaring the expected outcome and (for `needs_info`) the expected missing facts.
2. The suite SHALL include a test that swaps the LLM provider for a mock returning the same fact object across runs, and asserts that the outcome and proof tree are identical to a run with a different mock returning the same facts.
3. The suite SHALL include a test that every rule has a complete `source` or is flagged `UNVERIFIED`, and that the UI badge flag is set for exactly those rules whose source is empty or incomplete.
4. The suite SHALL include hard-principle tests: (a) an LLM response containing `eligible` or any extra field is rejected; (b) the Engine modules have no import path to the LLM modules; (c) evaluation with an invalid fact object throws; (d) the extraction prompt contains no rule text.
5. The suite SHALL include tests that null facts are never defaulted (R4.5) and that the missing-facts list is complete, de-duplicated and in schema order.
6. The suite SHALL include extraction tests for: valid output, invalid output then valid retry, invalid output twice (error surfaced, no evaluation).
7. The suite SHALL include a test that follow-up questions match the missing-facts list exactly.
8. The suite SHALL include a test that an unverified scheme's result never renders with verified styling, and that the words in R6.6 appear only inside the R6.5 notice.
9. The suite SHALL include a test that no user input appears in logs or files after a request (R8.4, R8.5).
10. WHEN all requirements are met, ALL tests SHALL pass with a single command.

## R12. Stretch (only after R1 to R11 pass end to end)

1. WHERE document photo or PDF input is enabled, the Extractor SHALL accept an image or PDF, use a vision-capable provider to produce a fact object, and apply the same validation, retry and null rules as R5.
2. WHERE voice input is enabled, the App SHALL use browser speech recognition to fill the text box, and SHALL NOT send audio to the server.
3. WHERE the document checklist is enabled, the App SHALL list documents a scheme's rules require and are absent from `documents_held`, derived from the rule files only.
4. Stretch features SHALL NOT change any requirement in R1 to R11.

## Definition of done

A user can type a messy paragraph, get a three-valued result per scheme with a clickable proof, and answer follow-up questions for missing facts. All tests pass.

## Traceability to MVP items

| MVP item | Requirement |
|---|---|
| 1. Fact schema | R2 |
| 2. Prolog engine | R3 |
| 3. Three-valued outcome | R4 |
| 4. Fact extraction | R5 |
| 5. Proof viewer | R6 |
| 6. Follow-up questions | R7 |
| Hard principle | R1 |
| Provenance, privacy, scope | R8 |
| MCP server | R9 |
| Kiro artifacts | R10 |
| Tests | R11 |
| Stretch | R12 |
