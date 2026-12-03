% rules/sample_elderly.pl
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
:- dynamic(min_residence_years/2).

scheme(sample_elderly, 'Sample Elderly Pension (UNVERIFIED SAMPLE)').

% Parameters
min_age(sample_elderly, 60).                % UNVERIFIED placeholder
max_income(sample_elderly, 100000).         % UNVERIFIED placeholder
min_residence_years(sample_elderly, 3).     % UNVERIFIED placeholder

scheme_rule(sample_elderly, r_elderly_state).
scheme_rule(sample_elderly, r_elderly_min_age).
scheme_rule(sample_elderly, r_elderly_max_income).
scheme_rule(sample_elderly, r_elderly_residence_years).

% Rule: lives in the state this tool covers
rule_text(r_elderly_state, 'The applicant lives in the state this tool covers').
rule_source(r_elderly_state, '', '', '').
holds(r_elderly_state) :-
    fact(residence_state, S), configured_state(C), S == C.

% Rule: minimum age
rule_text(r_elderly_min_age, 'The applicant is at least the minimum age').
rule_source(r_elderly_min_age, '', '', '').
holds(r_elderly_min_age) :-
    fact(age, A), min_age(sample_elderly, M), A >= M.

% Rule: income limit
rule_text(r_elderly_max_income, 'The applicant''s yearly income is at or below the limit').
rule_source(r_elderly_max_income, '', '', '').
holds(r_elderly_max_income) :-
    fact(annual_income, I), max_income(sample_elderly, X), I =< X.

% Rule: years of residence
rule_text(r_elderly_residence_years, 'The applicant has lived in the state for at least the minimum number of years').
rule_source(r_elderly_residence_years, '', '', '').
holds(r_elderly_residence_years) :-
    fact(residence_years, Y), min_residence_years(sample_elderly, M), Y >= M.
