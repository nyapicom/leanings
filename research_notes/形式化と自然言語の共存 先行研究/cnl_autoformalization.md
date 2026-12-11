# Controlled-natural-language proof systems and LLM autoformalization (prior work for Leanings)

Notation: "[verified]" means the claim was confirmed through a search or fetch in this session. "[known]" means it comes from background knowledge of well-known papers, with a canonical URL, but the page was not re-fetched in this session. The report writer should treat [known] items as reliable but unverified here. Items under Inferences are my own analysis.

Short reference to the Leanings design: everyday prose, formalized only partly. Unformalized sentences become opaque `Stmt "…"`. The user never sees Lean. UI operations map mechanically to Lean. AI is an optional helper. Arrows between sentences are extracted from the formal layer.

## Q1. Which systems allow partial formalization (free prose mixed with formal parts), and which require the whole text in a controlled language? System-by-system notes

### Takeaway
Almost every CNL proof system (Naproche/ForTheL, Naproche-ZF, Diproche, Verbose Lean, Waterproof, ACE/RACE, Mizar) requires that every checked sentence be in the controlled fragment. Free prose survives only as non-checked material outside the checked text: comments, LaTeX prose around ForTheL environments, or Isabelle text blocks. None of them treats an unformalized sentence as a first-class opaque proposition that takes part in reasoning, as Leanings' `Stmt "…"` does. The nearest analogues are Isabelle/Isar and Lean proof sketches that use `sorry`/`oops`, LLM "draft-sketch-prove" pipelines, and Explanation-Refiner-style formalization of NL explanations.

### Cited Findings

**Naproche / ForTheL / SAD**
- Naproche is a natural-language proof assistant. It takes input in ForTheL, a controlled natural language for mathematics, and checks it for logical correctness. It is integrated into Isabelle/PIDE, which supports editing and asynchronous checking. Its LaTeX dialect of ForTheL typesets into documents that look like ordinary mathematics. [verified] — [Naproche in Isabelle, CICM/Springer 2021](https://link.springer.com/chapter/10.1007/978-3-030-79876-5_36); [Koepke, "The Naproche system"](https://gast-wlan2.ipv4.math.uni-bonn.de/people/koepke/Preprints/The_Naproche_system.pdf)
- ForTheL descends from SAD (System for Automated Deduction), developed over decades in the Kyiv "Evidence Algorithm" project. The Bonn group adopted it in 2017 as Naproche-SAD. It translates ForTheL into first-order logic and discharges proof steps with ATPs (E prover). Type correctness is checked before the logical steps. [verified] — [Naproche in Isabelle (Springer)](https://link.springer.com/content/pdf/10.1007%2F978-3-030-79876-5_36.pdf); [Koepke FoMM 2020 slides](https://www.andrew.cmu.edu/user/avigad/meetings/fomm2020/slides/fomm_koepke.pdf); [Naproche ForTheL tutorial](https://www.math.uni-bonn.de/ag/logik/teaching/2021SS/TUTORIAL.ftl.pdf)
- Only text inside ForTheL environments (for example `\begin{forthel}`) is checked. LaTeX prose outside those environments is ignored by the checker. This is coarse-grained mixing: whole paragraphs are either checked or ignored. [known; consistent with the tutorial format] — [Naproche tutorial](https://www.math.uni-bonn.de/ag/logik/teaching/2021SS/TUTORIAL.ftl.pdf)
- Cramer's dissertation on Naproche covers proof-checking natural-language mathematics, including the handling of discourse, presuppositions and implicit dynamic function introduction, building on DRT-style linguistics. [verified as source exists] — [Cramer, doctoral thesis](https://icr.uni.lu/mcramer/downloads/doktor.pdf)

**Naproche-ZF**
- Naproche-ZF is an experimental, open-source natural theorem prover based on set theory. Input is a CNL that is a formally specified subset of mathematical English. ATPs fill proof gaps. It translates into set theory in HOL with Henkin semantics, using generalized de Bruijn indices for binders. Its aim is to scale beyond chapter-sized formalizations. [verified] — [Springer chapter (CICM 2024)](https://link.springer.com/chapter/10.1007/978-3-031-63498-7_7)
- De Lon's 2025 slides describe a declarative, grammar-oriented parser that makes the CNL easier to extend, with "smart paradigms" in place of manual synonym lists. [verified] — [De Lon, NaFoMa 2025 slides](https://naproche.github.io/school/NaFoMa%202025-06-04%20(4)%20-%20Adrian%20De%20Lon%20-%20Naproche-ZF.pdf); [De Lon, "NLU in Natural Proof Checking" MCLP slides](https://europroofnet.github.io/_pages/MCLP/slides-MCLP/De_Lon_Natural_Language_Understanding_In_Natural_Proof_Checking.pdf)
- The EuroProofNet WG5 has a CNL white paper (Deliverable 14, 2025) that surveys CNLs for mathematics. It is a useful overview to cite. [verified as existing] — [EPN CNL white paper](https://europroofnet.github.io/_pages/WG5/EPN_Deliverable_14___CNL_white_paper.pdf)

**Diproche (Didactical Proof Checking)**
- Diproche, by Merlin Carl (Flensburg), is a didactic offshoot of Naproche. It checks beginners' proofs written in a controlled fragment of German. Its features are a logic check, a type check for undeclared variables, a goal tracer, strategy hints, and an "anti-ATP" that uses common formal fallacies to diagnose student mistakes. [verified] — [Carl, arXiv:2002.05083](https://arxiv.org/abs/2002.05083); [Carl, arXiv:2006.01794](https://arxiv.org/abs/2006.01794)
- It was used in a one-semester beginners' course with 228 participants. [verified] — [arXiv:2202.08131](https://arxiv.org/abs/2202.08131)
- Carl (2023/24) explored prompting LLMs to autoformalize free text into Diproche's CNL, with encouraging first results. In this setup an LLM sits in front of a CNL checker. [verified] — [arXiv:2303.17513](https://arxiv.org/abs/2303.17513)

**Isabelle/Isar and Mizar (readable formal proof languages)**
- Isar (Wenzel) is a structured, declarative proof language. Its proofs read like textbook proofs (`assume`, `have … by`, `show`, `obtain`). It is not a CNL. Isabelle theory files can interleave free-text blocks (`text ‹…›`, `section`) that are not checked, and `sorry`/`oops` can leave steps open. [known] — [Wenzel, Isar reference manual](https://isabelle.in.tum.de/doc/isar-ref.pdf)
- Mizar uses a semi-English, declarative proof language and has a very large library (MML). Every article is written entirely in the Mizar language. [known] — [Mizar project](http://mizar.org/); [Survey of languages for formalizing mathematics, arXiv:2005.12876](https://arxiv.org/abs/2005.12876)

**Lean-based natural-language projects**
- Verbose Lean (Patrick Massot) is a teaching library. It is a CNL layer of Lean 4 tactics, first written in French for Université Paris-Saclay. Its stated goal is to make Lean code easier to transfer to a paper proof, not easier to write. It has three layers: tactics at paper-proof granularity, the CNL, and a "help" layer. Its keywords become reserved tokens, so mixing it with ordinary Mathlib tactics is unlikely to work. [verified] — [Massot, ITP 2024, LIPIcs 309:27](https://drops.dagstuhl.de/storage/00lipics/lipics-vol309-itp2024/LIPIcs.ITP.2024.27/LIPIcs.ITP.2024.27.pdf); [verbose-lean4 GitHub](https://github.com/PatrickMassot/verbose-lean4)
- The Lean Natural Number Game is a gamified tutorial with ordinary Lean tactics. Its "natural language" is explanatory prose around the formal steps, not a CNL. [known] — [NNG4](https://adam.math.hhu.de/#/g/leanprover-community/nng4)
- GFLean (Pathak, 2024) uses GF to parse a ForTheL-like CNL and linearizes the result into Lean code. It is a rule-based autoformalization from a CNL into Lean. [verified] — [GFLean, arXiv:2404.01234](https://arxiv.org/abs/2404.01234)
- LeanAide (Gadgil et al.) uses an LLM to translate natural-language statements into Lean. It is a Lean-native autoformalization tool. [known] — [LeanAide GitHub](https://github.com/siddhartha-gadgil/LeanAide)

**Waterproof (Coq/Rocq for education)**
- Waterproof is educational software on Coq (now Rocq). Proof steps use controlled natural language and the proof structure is made explicit by enforced signposting. Its library, coq-waterproof, extends tactics with Ltac2. It targets first-year students. [verified] — [Waterproof, arXiv:2211.13513](https://arxiv.org/abs/2211.13513); [coq-waterproof](https://ocaml.org/p/coq-waterproof/latest/README.html)
- 2026: the Waterproof Editor was split off as a general educational environment for proof assistants and programming languages. Waterproof documents interleave free-text (Markdown) blocks with proof blocks, and teachers can lock the prose while students fill input areas. A 2026 quasi-experimental classroom study found that students write more explicit proofs. [verified for the editor paper and study; the description of interleaved Markdown is known] — [Waterproof Editor, arXiv:2606.01875](https://arxiv.org/abs/2606.01875); [Classroom study, arXiv:2606.26809](https://arxiv.org/abs/2606.26809)

**GF / Informath (Aarne Ranta)**
- Informath uses an interlingual architecture. Dedukti is the hub between proof systems (Agda, Lean, Rocq), and GF handles linguistic correctness and variation in English, French, German and Swedish. Release Informath-0.2 came out on 4 March 2026. [verified] — [Informath project page](https://grammaticalframework.github.io/informath); [Under the hood](https://grammaticalframework.github.io/informath/doc/informath-under-the-hood.html); [Dedukti-GF 2025](https://grammaticalframework.github.io/informath/doc/dedukti-gf-2025.pdf); [Ranta MathCompLing 2025 slides](https://europroofnet.github.io/_pages/MCLP/slides-MCLP/ranta-informath-mathcompling-2025.pdf)
- "Symbolic Informalization: Fluent, Productive, Multilingual" (Huang, Smallbone, Ranta, 2026) builds a 400K "4-to-3" parallel corpus over 4 formal languages and 3 natural languages. It does symbolic (non-LLM) informalization, from formal to natural. [verified] — [arXiv:2606.16893](https://arxiv.org/abs/2606.16893)

**Attempto Controlled English (ACE) / RACE (non-mathematical CNL)**
- ACE is a subset of English that translates unambiguously into first-order logic. It is used for specifications and knowledge representation. APE parses ACE into Discourse Representation Structures (DRS, after Kamp and Reyle). Later versions added modal statements, negation as failure and sentence subordination through extended DRSs. [verified] — [Attempto tech reports](https://simon.ifi.uzh.ch/hkunz/techreports/TR-2006/ifi-2006.10.pdf); [ACE logical background slides](https://attempto.ifi.uzh.ch/site/courses/files/ACE.Course.UniZH.1206.Logical_Background.pdf)
- RACE (Reasoning in ACE) checks whether one ACE text follows from another, and also does consistency checking and query answering. It was built on the Satchmo model generator with auxiliary FOL axioms. [verified] — [Fuchs & Schwertel, RACE report](https://simon.ifi.uzh.ch/hkunz/techreports/TR-2002/ifi-2002.01.pdf); [RACE course slides](https://attempto.ifi.uzh.ch/site/courses/files/ACE.Course.UniZH.1206.Reasoning.pdf)
- ACE has no opaque-sentence mechanism. Every sentence must parse, and the editors (for example AceWiki) guide users with predictive input instead. [known] — [AceWiki](https://attempto.ifi.uzh.ch/acewiki/)

### Inferences
- Partial formalization is the gap Leanings fills. CNL systems give up openness (everything must parse) to gain mechanical translation. LLM pipelines give up determinism to gain openness. Leanings takes a third route: open prose, with mechanical translation of only the skeleton the user marks. Opaque `Stmt` atoms are what make this possible. I found no CNL system that admits an unparsed sentence as a propositional atom in the checked logic.
- Two features come closest in spirit. One is Isar/Lean proofs with `sorry` and `text` blocks, where the structure is checked and the content is left open. The other is the Naproche/Waterproof document model, where prose and checked blocks are interleaved. Leanings goes further than both, because prose itself becomes a node in the formal graph.
- Diproche's "anti-ATP" (fallacy patterns to diagnose mistakes) maps directly onto a possible Leanings feature: flag an arrow that matches a known invalid pattern, such as affirming the consequent, without any AI.
- Informath's direction (formal to natural, symbolic, multilingual) is the inverse of autoformalization. It is relevant to Leanings' "the user never sees Lean" goal, because generated Lean could be rendered back into natural sentences deterministically.
- Verbose Lean's lesson, that CNL keywords collide with standard tactics, suggests that Leanings should keep its generated Lean in plain Lean with a small DSL, and do its "naturalness" in the UI rather than in the Lean syntax.

### Gaps
- I did not confirm whether Naproche-ZF allows interleaving informal, unchecked sentences inside a proof. The sources only state CNL input.
- I did not fetch the Diproche LLM paper's quantitative results.

## Q2. Has autoformalization been applied to everyday arguments and essays, and how does it differ from a user-driven, mechanical mapping?

### Takeaway
Yes, but only in narrow forms: NLI explanations, logic-puzzle and benchmark premises (FOLIO, ProofWriter), fallacy classification, and statutes. These pipelines formalize whole passages automatically into FOL or Isabelle and use a prover as a judge. The main failure mode, which they all report, is unfaithful translation. No work I found targets essays or personal notes with user-controlled partial formalization. Mathematical autoformalization (Wu 2022 through DeepSeek-Prover-V2, Kimina, Goedel) is mature, but it is aimed at competition and textbook mathematics.

### Cited Findings

**Mathematical autoformalization (background)**
- Wu et al. (NeurIPS 2022), "Autoformalization with Large Language Models": LLMs translated about 25% of competition problems perfectly into Isabelle/HOL. [known] — [arXiv:2205.12615](https://arxiv.org/abs/2205.12615)
- Draft, Sketch, and Prove (Jiang et al., ICLR 2023): an LLM turns an informal proof into a formal sketch in Isabelle, with open gaps closed by automation. This is the closest LLM analogue to "formalize the skeleton, leave the leaves open". [known] — [arXiv:2210.12283](https://arxiv.org/abs/2210.12283)
- Lean Copilot (Song, Yang, Anandkumar 2024) brings LLM tactic suggestion and premise selection into Lean as an in-editor helper. It is "AI as optional helper", like Leanings' slash commands. [known] — [arXiv:2404.12534](https://arxiv.org/abs/2404.12534)
- DeepSeek-Prover-V2 ([arXiv:2504.21801](https://arxiv.org/abs/2504.21801)), Kimina-Prover ([arXiv:2504.11354](https://arxiv.org/abs/2504.11354)) and Goedel-Prover ([arXiv:2502.07640](https://arxiv.org/abs/2502.07640)) are Lean 4 provers trained on large autoformalized corpora and evaluated on miniF2F, ProofNet and Putnam. [known for the URLs; their inclusion in survey tables verified] — [Weng et al., "Autoformalization in the Era of LLMs: A Survey", arXiv:2505.23486](https://arxiv.org/abs/2505.23486)
- MASA (Oct 2025) is a multi-agent autoformalization framework that combines prover feedback ("hard critiques") with LLM-as-judge feedback ("soft critiques"). [verified] — [arXiv:2510.08988](https://arxiv.org/abs/2510.08988)

**Non-mathematical text: NLI explanations, everyday reasoning**
- Explanation-Refiner (Quan, Valentino, Dennis, Freitas; EMNLP 2024) pairs LLMs with Isabelle to verify and refine NL explanations for NLI. Sentences are formalized into FOL with Neo-Davidsonian event semantics, and a syntactic refiner fixes Isabelle syntax errors. With GPT-4, logically valid explanations rose from 36% to 84% (e-SNLI), 12% to 55% (QASC) and 2% to 37% (WorldTree), with about 5 refinement iterations on average. Open models refined only 3–5% of WorldTree explanations. [verified] — [arXiv:2405.01379](https://arxiv.org/abs/2405.01379); [ACL Anthology 2024.emnlp-main.172](https://aclanthology.org/2024.emnlp-main.172); [code](https://github.com/neuro-symbolic-ai/explanation_refinement)
- Quan et al. (ACL 2025), "Faithful and Robust LLM-Driven Theorem Proving for NLI Explanations": translation loses meaning and LLM formalizations are imprecise. They propose interventions such as quantifier refinement and logical-consistency checks. [verified] — [arXiv:2505.24264](https://arxiv.org/abs/2505.24264); [ACL 2025 PDF](https://eprints.whiterose.ac.uk/id/eprint/231199/1/2025.acl-long.867.pdf)
- Quan et al. (2026), "Decompose-and-Formalise": premises are split into atomic propositions before formalizing, because a single local error (negation scope, quantifiers) breaks the whole proof. Verification runs recursively over entailment trees. [verified via search snippet only] — [arXiv:2601.19605](https://www.arxiv.org/pdf/2601.19605)
- LINC (Olausson et al., EMNLP 2023): the LLM acts only as a semantic parser into FOL, and Prover9 decides True/False/Uncertain. K=10 translations are sampled and majority-voted. With GPT-4 it scores 26% over chain-of-thought on ProofWriter and is comparable on FOLIO. Translation errors are unrecoverable by the prover. [verified] — [arXiv:2310.15164](https://arxiv.org/abs/2310.15164); [ACL 2023.emnlp-main.313](https://aclanthology.org/2023.emnlp-main.313)
- Logic-LM (Pan et al., Findings EMNLP 2023): an LLM formulates the problem symbolically for one of several solvers (logic programming, FOL prover, CSP, SAT), with self-refinement driven by solver error messages. [known] — [arXiv:2305.12295](https://arxiv.org/abs/2305.12295)
- NL2LOGIC (2026) reports improvements when it replaces Logic-LM's unconstrained FOL translation module. [verified via snippet only] — [arXiv:2602.13237](https://www.arxiv.org/pdf/2602.13237)

**Arguments, fallacies, legal text**
- NL2FOL (Lalwani et al.; Findings IJCNLP 2025): an LLM translates arguments to FOL and an SMT solver checks validity to classify fallacies, with the LLM explaining counterexamples. F1 is 78% on LOGIC and 80% on LOGICCLIMATE. [verified via abstract] — [arXiv:2405.02318](https://arxiv.org/abs/2405.02318); [IJCNLP Findings](https://preview.aclanthology.org/vol-to-evt/2025.findings-ijcnlp.8.pdf)
- MATP (Dec 2025) translates LLM reasoning chains into FOL and checks step validity with ATPs. [verified via abstract] — [arXiv:2512.23511](https://arxiv.org/abs/2512.23511)
- Legal autoformalization: an LLM translates legal provisions into Defeasible Deontic Logic (Horner et al., v3 December 2025). An LLM produces PROLEG/Prolog for GDPR Art. 6 (Jan 2026). A May 2026 paper argues that LLM formalizations embed hidden interpretive choices and proposes comparing several formalizations with SAT. I found no Lean-based statute formalization. [verified via search snippets] — [arXiv:2506.08899](https://arxiv.org/abs/2506.08899); [arXiv:2601.01477](https://arxiv.org/abs/2601.01477); [arXiv:2605.25186](https://arxiv.org/abs/2605.25186)
- The Catala language (Merigoux et al.) is a counterpoint: a literate programming language for law. Lawyers and programmers co-write code paragraph by paragraph next to the statute text, with default logic built in. This is human-driven, not AI-driven, and it keeps the prose alongside the code. [known] — [Catala, ICFP 2021, arXiv:2103.03198](https://arxiv.org/abs/2103.03198)

### Inferences
- **How the AI-driven approach differs from Leanings.**
  1. *Who decides granularity.* LLM pipelines choose the predicates and quantifiers themselves (the Neo-Davidsonian event decomposition in Explanation-Refiner is a fine-grained example). In Leanings the user decides what stays opaque, so translation error at the atom level is zero by construction: an opaque `Stmt "…"` is trivially faithful.
  2. *Where unfaithfulness lives.* The Quan, LINC and legal papers all name translation faithfulness as the bottleneck. A mechanical UI-to-Lean mapping moves the risk from the translation into the user's structuring choices. These are visible and editable.
  3. *Role of the prover.* In these pipelines the prover is a judge of an automatically produced formalization. In Leanings it is a structure checker and an arrow extractor for a user-built skeleton.
  4. *AI placement.* The closest match to Leanings' optional-helper stance is Lean Copilot (in-editor suggestions) and Diproche's LLM front end to a CNL. Leanings' slash commands could likewise propose a formalization that the user accepts, so the result is still recorded as a mechanical UI operation.
- Decompose-and-Formalise (atomic propositions first) independently confirms the Leanings design choice of one sentence per unit, with sentence-level atoms.
- Catala is arguably the closest prior work in spirit for non-math text. It is human-authored, the prose and the formalization sit side by side, and defaults handle exceptions. It deserves its own comparison in the final report.

### Gaps
- I found no work that formalizes personal essays or notes. It could not be confirmed whether any "argument mapping + Lean" system exists. Searches returned nothing.
- The TAIR CEUR paper (Bowers and Ludäscher, CEUR Vol-4157, apparently Gonzaga and UIUC) reportedly builds argument graphs with support and attack relations from LLM output, using defeasible argumentation for law and formal proofs for mathematics. The PDF could not be text-extracted, so the details are unverified. — [CEUR Vol-4157 paper6](https://ceur-ws.org/Vol-4157/paper6.pdf)
- The numbers for Logic-LM, Wu 2022, DSP and the provers were not re-verified in this session.

## Q3. Is defeasible or typical reasoning treated in these systems?

### Takeaway
Defeasible reasoning is essentially absent from the math-CNL and Lean/Isabelle autoformalization lines, which are classical and monotonic. It appears in the legal-formalization line (Defeasible Deontic Logic, PROLEG, Catala's default logic) and in ACE (negation as failure), and argumentation frameworks appear only in workshop-level LLM work. Leanings' choice to encode rules of thumb as explicit hypotheses (arguments) is a monotonic workaround that has no direct precedent in these systems.

### Cited Findings
- ACE 6.5+ supports negation as failure and modal statements through extended DRSs. This is a limited, closed-world style of non-monotonicity. [verified] — [Attempto TR (extended DRS)](https://simon.ifi.uzh.ch/hkunz/techreports/TR-2007/ifi-2007.05.pdf); [Attempto TR 2009](https://simon.ifi.uzh.ch/hkunz/techreports/TR-2009/ifi-2009.04.pdf)
- LLM translation of legal text into Defeasible Deontic Logic handles exceptions and obligations. [verified] — [arXiv:2506.08899](https://arxiv.org/abs/2506.08899)
- A 2026 study reports that frontier LLMs fail on "A holds unless B, unless C overrides B" exception chains, which is exactly the pattern defeasible logic was built for. [verified via snippet] — [arXiv:2607.23386](https://arxiv.org/abs/2607.23386)
- Catala builds prioritized default logic into the language for statutory exceptions. [known] — [arXiv:2103.03198](https://arxiv.org/abs/2103.03198)
- Naproche, Diproche, Verbose Lean, Waterproof, Mizar and Isar are all classical deductive systems with no defeasibility. Explanation-Refiner, LINC and NL2FOL use classical FOL. LINC's "Uncertain" label means "not entailed", not "defeasibly entailed". [verified for LINC] — [arXiv:2310.15164](https://arxiv.org/abs/2310.15164)

### Inferences
- Explanation-Refiner adds missing "common-sense" premises until the proof goes through. This is functionally close to Leanings' "rules of thumb as explicit hypotheses": typical-case knowledge becomes a named, inspectable assumption instead of a built-in default. Leanings could adopt their refinement loop as an optional AI command that suggests the missing hypothesis.
- If Leanings ever needs real defeasibility (rebuttal and undercutting of arrows), the legal line (DDL, Catala defaults, ASPIC+-style argumentation) is the relevant precedent, not math CNLs. In Lean this would most likely be modelled at the descriptive layer, as data about arguments and attacks, consistent with the project's `Believes`-style approach. Lean's logic itself would not be changed.

### Gaps
- I found no Lean or Isabelle formalization of defeasible argumentation frameworks (for example Dung AFs or ASPIC+) aimed at end users. Some may exist in the AFP or Mathlib-adjacent repositories, but they were not searched.
