% engine/core.pl
% Three-valued evaluation, missing-fact detection and proof-tree building.
% This file is trusted engine code. It is not rule-authored.
% It defines HOW rules are evaluated. The rules themselves live in rules/*.pl.
%
% Statuses: pass | fail | unknown
% Outcomes: eligible | not_eligible | needs_info
%
% Proof node: node(Kind, Goal, Status, Props, Children)
%   Kind  : scheme | rule | clause | applicant_fact | rule_param | comparison
%           | document | user | missing_fact
%   Props : list of used(Name, Value, Origin), missing(List), missing_docs(List),
%           ruleid(Id), text(Atom), source(Doc, Section, Date), unverified(Bool), ...
%
% Facts supplied by the host for each evaluation (asserted as clauses):
%   fact(Name, Value)        applicant fact that is known
%   unknown_fact(Name)       applicant fact that is null (unknown)
%   configured_state(Atom)   the one state this tool covers
%   field_order(Name, Index) schema order, used to order missing facts
%   doc_order(Id, Index)     vocabulary order, used to order missing documents
%
% Documents are three-valued per document, never per list:
%   held      the id is in documents_held
%   not_held  the id is in documents_not_held
%   unknown   the text did not mention it (in neither list)
% Rules ask with has_document(Id). They never read the document lists directly.

:- use_module(library(lists)).
:- dynamic(fact/2).
:- dynamic(unknown_fact/1).
:- dynamic(configured_state/1).
:- dynamic(field_order/2).
:- dynamic(doc_order/2).

% Defined by rules/*.pl. Declared here so evaluation works with zero rule files.
:- dynamic(scheme/2).
:- dynamic(scheme_rule/2).
:- dynamic(holds/1).
:- dynamic(rule_text/2).
:- dynamic(rule_source/4).

% ---------------------------------------------------------------------
% Helpers
% ---------------------------------------------------------------------

has(X, [X|_]) :- !.
has(X, [_|T]) :- has(X, T).

cmp_op('>=').
cmp_op('=<').
cmp_op('<').
cmp_op('>').
cmp_op('=:=').
cmp_op('=\\=').
cmp_op('==').
cmp_op('\\==').

is_cmp(G) :- functor(G, N, 2), cmp_op(N).

% Arithmetic comparisons need two numbers. Anything else fails (never an error).
% == and \== compare any two terms.
cmp_holds(G) :-
    G =.. [Op, L, R],
    (   arith_op(Op)
    ->  number(L), number(R), call(G)
    ;   call(G)
    ).

arith_op('>=').
arith_op('=<').
arith_op('<').
arith_op('>').
arith_op('=:=').
arith_op('=\\=').

% Per-document status. Held wins only if listed there; validation rejects an id in both lists.
doc_status(D, held) :- fact(documents_held, L), has(D, L), !.
doc_status(D, not_held) :- fact(documents_not_held, L), has(D, L), !.
doc_status(_, unknown).

% ---------------------------------------------------------------------
% Static analysis: which applicant facts and documents can a clause body need?
% Walks the body and every user predicate it calls.
% ---------------------------------------------------------------------

requires(Body, Fs) :-
    findall(F, body_fact(Body, F), L0),
    sort(L0, Fs).

body_fact(true, _) :- !, fail.
body_fact((A, B), F) :- !, ( body_fact(A, F) ; body_fact(B, F) ).
body_fact(fact(F, _), F) :- !.
body_fact(G, _) :- is_cmp(G), !, fail.
body_fact(has_document(_), _) :- !, fail.
body_fact(G, F) :- clause(G, B), body_fact(B, F).

body_doc(true, _) :- !, fail.
body_doc((A, B), D) :- !, ( body_doc(A, D) ; body_doc(B, D) ).
body_doc(has_document(D), D) :- !, atom(D).
body_doc(fact(_, _), _) :- !, fail.
body_doc(G, _) :- is_cmp(G), !, fail.
body_doc(G, D) :- clause(G, B), body_doc(B, D).

missing_of(Fs, Missing) :-
    findall(F, ( member(F, Fs), unknown_fact(F) ), Missing).

% doc_status/2 uses cuts, so call it with an unbound status and compare after.
% Calling doc_status(D, unknown) directly would skip the cut clauses and always succeed.
docs_unknown(Body, Docs) :-
    findall(D, ( body_doc(Body, D), doc_status(D, St), St == unknown ), L),
    sort(L, Docs).

missing_nodes([], []).
missing_nodes([F|Fs], [node(missing_fact, F, unknown, [missing([F])], [])|Ns]) :-
    missing_nodes(Fs, Ns).

missing_doc_nodes([], []).
missing_doc_nodes([D|Ds], [node(missing_fact, documents_held, unknown, [missing([documents_held]), missing_docs([D])], [])|Ns]) :-
    missing_doc_nodes(Ds, Ns).

% ---------------------------------------------------------------------
% Meta-interpreter. Runs a clause body whose needed facts are all known.
% prove_body stops at the first failing goal and returns the nodes so far.
% ---------------------------------------------------------------------

prove_body(true, pass, []) :- !.
prove_body((A, B), Status, Nodes) :- !,
    prove_body(A, S1, N1),
    (   S1 == pass
    ->  prove_body(B, Status, N2),
        append(N1, N2, Nodes)
    ;   Status = S1,
        Nodes = N1
    ).
prove_body(G, Status, [Node]) :-
    prove_goal(G, Status, Node).

prove_goal(fact(F, V), Status, Node) :- !,
    (   fact(F, V0)
    ->  (   V = V0
        ->  Status = pass,
            Node = node(applicant_fact, fact(F, V0), pass, [used(F, V0, applicant)], [])
        ;   Status = fail,
            Node = node(applicant_fact, fact(F, V0), fail, [used(F, V0, applicant), expected(V)], [])
        )
    ;   Status = fail,
        Node = node(applicant_fact, fact(F, V), fail, [], [])
    ).
% Note: catch/3 costs about 30 ms per call in tau-prolog, so guards are used instead.
prove_goal(G, Status, Node) :- is_cmp(G), !,
    (   cmp_holds(G)
    ->  Status = pass
    ;   Status = fail
    ),
    Node = node(comparison, G, Status, [], []).
% Only reached when the document is known (eval_clause checks unknown documents first).
prove_goal(has_document(D), Status, Node) :- !,
    doc_status(D, St),
    (   St == held
    ->  Status = pass,
        Field = documents_held
    ;   Status = fail,
        Field = documents_not_held
    ),
    Node = node(document, has_document(D), Status, [used(Field, D, applicant), document(D, St)], []).
prove_goal(G, Status, Node) :-
    findall(c(G, B), clause(G, B), Cs),
    prove_clauses(Cs, G, Status, Node).

prove_clauses([], G, fail, node(user, G, fail, [], [])).
prove_clauses([c(G1, B)|Cs], G, Status, Node) :-
    prove_body(B, S1, Kids),
    (   S1 == pass
    ->  G = G1,
        Status = pass,
        user_node(G1, B, Kids, Node)
    ;   prove_clauses(Cs, G, Status, Node)
    ).

user_node(G, true, _, node(rule_param, G, pass, [used(Name, Val, rule)], [])) :- !,
    G =.. [Name|Args],
    (   Args == []
    ->  Val = true
    ;   last(Args, Val)
    ).
user_node(G, _, Kids, node(user, G, pass, [], Kids)).

% ---------------------------------------------------------------------
% Clause, rule and scheme evaluation
% ---------------------------------------------------------------------

% A clause is unknown if any fact it can need is null, or any document it asks about
% is not mentioned. Otherwise it is run. An unknown document is reported as the
% missing fact documents_held, plus the document id in MissingDocs.
eval_clause(Idx, Body, Status, Missing, MissingDocs,
            node(clause, clause(Idx), Status, [missing(Missing), missing_docs(MissingDocs)], Kids)) :-
    requires(Body, Req),
    missing_of(Req, M1),
    docs_unknown(Body, MissingDocs),
    (   MissingDocs == []
    ->  Missing = M1
    ;   append(M1, [documents_held], Missing)
    ),
    (   Missing \== []
    ->  Status = unknown,
        missing_nodes(M1, K1),
        missing_doc_nodes(MissingDocs, K2),
        append(K1, K2, Kids)
    ;   prove_body(Body, Status, Kids)
    ).

eval_clauses([], _, [], [], [], []).
eval_clauses([B|Bs], I, [S|Ss], [M|Ms], [D|Ds], [N|Ns]) :-
    eval_clause(I, B, S, M, D, N),
    I1 is I + 1,
    eval_clauses(Bs, I1, Ss, Ms, Ds, Ns).

% A rule passes if any clause passes (alternatives).
rule_status(Sts, pass) :- has(pass, Sts), !.
rule_status(Sts, unknown) :- has(unknown, Sts), !.
rule_status(_, fail).

% Union of the lists that belong to unknown clauses.
union_unknown([], [], []).
union_unknown([unknown|Ss], [M|Ms], All) :- !,
    union_unknown(Ss, Ms, R),
    append(M, R, All).
union_unknown([_|Ss], [_|Ms], All) :-
    union_unknown(Ss, Ms, All).

rule_source_parts(R, D, S, Dt) :-
    (   rule_source(R, D, S, Dt)
    ->  true
    ;   D = '', S = '', Dt = ''
    ).

rule_props(R, Missing, MissingDocs,
           [ruleid(R), text(T), source(D, S, Dt), unverified(U), missing(Missing), missing_docs(MissingDocs)]) :-
    (   rule_text(R, T) -> true ; T = '' ),
    rule_source_parts(R, D, S, Dt),
    (   D \== '', S \== '', Dt \== ''
    ->  U = false
    ;   U = true
    ).

eval_rule(R, Status, Missing, MissingDocs, node(rule, R, Status, Props, Kids)) :-
    findall(B, clause(holds(R), B), Bodies),
    eval_clauses(Bodies, 1, Sts, Ms, Ds, Kids),
    rule_status(Sts, Status),
    (   Status == unknown
    ->  union_unknown(Sts, Ms, M0),
        sort(M0, Missing),
        union_unknown(Sts, Ds, D0),
        sort(D0, MissingDocs)
    ;   Missing = [],
        MissingDocs = []
    ),
    rule_props(R, Missing, MissingDocs, Props).

eval_rules([], [], [], [], []).
eval_rules([R|Rs], [S|Ss], [M|Ms], [D|Ds], [N|Ns]) :-
    eval_rule(R, S, M, D, N),
    eval_rules(Rs, Ss, Ms, Ds, Ns).

% Strict AND over the rules of a scheme.
%   any unknown -> needs_info   (even if another rule already fails)
%   else any fail -> not_eligible
%   else eligible
scheme_outcome(Sts, needs_info, unknown) :- has(unknown, Sts), !.
scheme_outcome(Sts, not_eligible, fail) :- has(fail, Sts), !.
scheme_outcome(_, eligible, pass).

flatten_lists([], []).
flatten_lists([M|Ms], All) :- flatten_lists(Ms, R), append(M, R, All).

order_by(OrderPred, M0, M) :-
    findall(I-F, ( member(F, M0), call(OrderPred, F, I) ), P0),
    sort(P0, P),
    strip_order(P, M).

strip_order([], []).
strip_order([_-F|T], [F|R]) :- strip_order(T, R).

verification(Kids, unverified) :-
    member(node(rule, _, _, Props, _), Kids),
    member(unverified(true), Props), !.
verification(_, verified).

eval_scheme(S, result(S, Label, Outcome, Missing, MissingDocs, Verification, Tree)) :-
    (   scheme(S, Label) -> true ; Label = S ),
    findall(R, scheme_rule(S, R), Rules),
    eval_rules(Rules, Sts, Ms, Ds, Kids),
    scheme_outcome(Sts, Outcome, SStatus),
    flatten_lists(Ms, M0),
    order_by(field_order, M0, Missing),
    flatten_lists(Ds, D0),
    order_by(doc_order, D0, MissingDocs),
    verification(Kids, Verification),
    Tree = node(scheme, S, SStatus,
                [label(Label), outcome(Outcome), missing(Missing), missing_docs(MissingDocs), verification(Verification)],
                Kids).

eval_each([], []).
eval_each([S|Ss], [R|Rs]) :- eval_scheme(S, R), eval_each(Ss, Rs).

% ---------------------------------------------------------------------
% Document checklist. Derived from the rule files only:
% every document id that a rule body asks about with has_document(Doc).
% ---------------------------------------------------------------------

scheme_docs(S, Docs) :-
    findall(D, ( scheme_rule(S, R), clause(holds(R), B), body_doc(B, D) ), L0),
    sort(L0, L),
    order_by(doc_order, L, Docs).

checklist_all(Items) :-
    findall(item(S, D, St),
            ( scheme(S, _), scheme_docs(S, Docs), member(D, Docs), doc_status(D, St) ),
            Items).

% Entry point: one result per declared scheme, in declaration order.
eval_all(Results) :-
    findall(S, scheme(S, _), Ss),
    eval_each(Ss, Results).
