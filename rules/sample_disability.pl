% rules/sample_disability.pl
% ALL VALUES IN THIS FILE ARE UNVERIFIED PLACEHOLDERS. They exist only to exercise the engine.
% To verify a rule: replace the value from an official government order and fill
% rule_source(RuleId, Document, Section, Date). While any source field is empty,
% the UI shows an "UNVERIFIED RULE" badge and never presents the result as official.

:- use_module(library(lists)).
:- dynamic(scheme/2).
:- dynamic(scheme_rule/2).
:- dynamic(holds/1).
:- dynamic(rule_text/2).
:- dynamic(rule_source/4).
:- dynamic(min_disability_percentage/2).
:- dynamic(max_income/2).

scheme(sample_disability, 'Sample Disability Pension (UNVERIFIED SAMPLE)').

% Parameters
min_disability_percentage(sample_disability, 55).   % UNVERIFIED placeholder
max_income(sample_disability, 120000).              % UNVERIFIED placeholder

scheme_rule(sample_disability, r_disability_state).
scheme_rule(sample_disability, r_disability_percentage).
scheme_rule(sample_disability, r_disability_max_income).
scheme_rule(sample_disability, r_disability_certificate).

% Rule: lives in the state this tool covers
rule_text(r_disability_state, 'The applicant lives in the state this tool covers').
rule_source(r_disability_state, '', '', '').
holds(r_disability_state) :-
    fact(residence_state, S), configured_state(C), S == C.

% Rule: disability percentage
rule_text(r_disability_percentage, 'The applicant''s disability is at or above the minimum percentage').
rule_source(r_disability_percentage, '', '', '').
holds(r_disability_percentage) :-
    fact(disability_percentage, P), min_disability_percentage(sample_disability, M), P >= M.

% Rule: income limit
rule_text(r_disability_max_income, 'The applicant''s yearly income is at or below the limit').
rule_source(r_disability_max_income, '', '', '').
holds(r_disability_max_income) :-
    fact(annual_income, I), max_income(sample_disability, X), I =< X.

% Rule: holds a disability certificate
rule_text(r_disability_certificate, 'The applicant has a disability certificate').
rule_source(r_disability_certificate, '', '', '').
holds(r_disability_certificate) :-
    has_document(disability_certificate).
