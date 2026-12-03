% Synthetic rules for engine semantics tests. NOT real rules. Numbers are arbitrary test values.
% This file never changes when the real placeholder rules are replaced.
:- use_module(library(lists)).
:- dynamic(scheme/2).
:- dynamic(scheme_rule/2).
:- dynamic(holds/1).
:- dynamic(rule_text/2).
:- dynamic(rule_source/4).
:- dynamic(is_adult/0).

% --- fx_and: two independent rules (strict AND) -----------------
scheme(fx_and, 'Fixture AND').
scheme_rule(fx_and, r_and_age).
scheme_rule(fx_and, r_and_income).
rule_text(r_and_age, 'age at least 10').
rule_source(r_and_age, '', '', '').
holds(r_and_age) :- fact(age, A), A >= 10.
rule_text(r_and_income, 'income at most 100').
rule_source(r_and_income, '', '', '').
holds(r_and_income) :- fact(annual_income, I), I =< 100.

% --- fx_or: one rule with two alternative clauses ---------------
scheme(fx_or, 'Fixture OR').
scheme_rule(fx_or, r_or).
rule_text(r_or, 'age at least 65, or disability at least 40').
rule_source(r_or, '', '', '').
holds(r_or) :- fact(age, A), A >= 65.
holds(r_or) :- fact(disability_percentage, P), P >= 40.

% --- fx_nested: needed fact is behind a helper predicate --------
scheme(fx_nested, 'Fixture nested').
scheme_rule(fx_nested, r_nested).
rule_text(r_nested, 'is an adult (through a helper)').
rule_source(r_nested, '', '', '').
is_adult :- fact(age, A), A >= 18.
holds(r_nested) :- is_adult.

% --- fx_docs: array fact ----------------------------------------
scheme(fx_docs, 'Fixture documents').
scheme_rule(fx_docs, r_docs).
rule_text(r_docs, 'holds an income proof').
rule_source(r_docs, '', '', '').
holds(r_docs) :- has_document(income_proof).

% --- fx_dup: two rules need the same fact -----------------------
scheme(fx_dup, 'Fixture duplicate need').
scheme_rule(fx_dup, r_dup_1).
scheme_rule(fx_dup, r_dup_2).
rule_text(r_dup_1, 'age at least 1').
rule_source(r_dup_1, '', '', '').
holds(r_dup_1) :- fact(age, A), A >= 1.
rule_text(r_dup_2, 'age at most 200').
rule_source(r_dup_2, '', '', '').
holds(r_dup_2) :- fact(age, A), A =< 200.

% --- fx_order: rule order differs from schema order -------------
scheme(fx_order, 'Fixture order').
scheme_rule(fx_order, r_ord_income).
scheme_rule(fx_order, r_ord_state).
scheme_rule(fx_order, r_ord_age).
rule_text(r_ord_income, 'income at most 100').
rule_source(r_ord_income, '', '', '').
holds(r_ord_income) :- fact(annual_income, I), I =< 100.
rule_text(r_ord_state, 'state is the covered state').
rule_source(r_ord_state, '', '', '').
holds(r_ord_state) :- fact(residence_state, S), configured_state(C), S == C.
rule_text(r_ord_age, 'age at least 10').
rule_source(r_ord_age, '', '', '').
holds(r_ord_age) :- fact(age, A), A >= 10.

% --- fx_verified: complete source on every rule ------------------
scheme(fx_verified, 'Fixture verified').
scheme_rule(fx_verified, r_ver).
rule_text(r_ver, 'age at least 10 (has a complete source)').
rule_source(r_ver, 'Test Order 1', 'Section 2', '2000-01-01').
holds(r_ver) :- fact(age, A), A >= 10.

% --- fx_mixed: one verified rule, one rule with an incomplete source
scheme(fx_mixed, 'Fixture mixed').
scheme_rule(fx_mixed, r_mix_ok).
scheme_rule(fx_mixed, r_mix_partial).
rule_text(r_mix_ok, 'age at least 10 (complete source)').
rule_source(r_mix_ok, 'Test Order 1', 'Section 2', '2000-01-01').
holds(r_mix_ok) :- fact(age, A), A >= 10.
rule_text(r_mix_partial, 'income at most 100 (date missing)').
rule_source(r_mix_partial, 'Test Order 1', 'Section 3', '').
holds(r_mix_partial) :- fact(annual_income, I), I =< 100.
