% rules/sample_widow.pl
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
:- dynamic(min_age/2).
:- dynamic(max_income/2).

scheme(sample_widow, 'Sample Widow Pension (UNVERIFIED SAMPLE)').

% Parameters
min_age(sample_widow, 30).                  % UNVERIFIED placeholder
max_income(sample_widow, 80000).            % UNVERIFIED placeholder

scheme_rule(sample_widow, r_widow_state).
scheme_rule(sample_widow, r_widow_status).
scheme_rule(sample_widow, r_widow_min_age).
scheme_rule(sample_widow, r_widow_max_income).

% Rule: lives in the state this tool covers
rule_text(r_widow_state, 'The applicant lives in the state this tool covers').
rule_source(r_widow_state, '', '', '').
holds(r_widow_state) :-
    fact(residence_state, S), configured_state(C), S == C.

% Rule: widowed
rule_text(r_widow_status, 'The applicant is widowed').
rule_source(r_widow_status, '', '', '').
holds(r_widow_status) :-
    fact(marital_status, widowed).

% Rule: minimum age
rule_text(r_widow_min_age, 'The applicant is at least the minimum age').
rule_source(r_widow_min_age, '', '', '').
holds(r_widow_min_age) :-
    fact(age, A), min_age(sample_widow, M), A >= M.

% Rule: income limit
rule_text(r_widow_max_income, 'The applicant''s yearly income is at or below the limit').
rule_source(r_widow_max_income, '', '', '').
holds(r_widow_max_income) :-
    fact(annual_income, I), max_income(sample_widow, X), I =< X.
