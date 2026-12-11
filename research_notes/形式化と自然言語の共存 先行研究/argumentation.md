# Argument mapping, argumentation frameworks, and formalizing everyday/philosophical arguments in proof assistants (prior work for Leanings)

Notation: **[V]** means I checked it in this session (fetched the page or saw a search excerpt from the primary/secondary source). **[BK]** means it comes from background knowledge and was not re-checked this session. I give the canonical URL so it can be checked. Inferences are kept in the "Inferences" subsections.

---

## Q1. Does any tool let authors write prose with only parts formalized, and derive the argument graph from machine-checked formal content?

### Takeaway
No tool I found does all of this. **Argdown** is the closest on the authoring side. It is plain-text prose and markup, it has statement *equivalence classes*, an `@` "mention without asserting" marker, and argument-map relations *derived* from premise–conclusion structures (PCS). But the derivation works on declared labels and is never logically checked. On the checking side, **Benzmüller/Fuenmayor's computational hermeneutics** encodes both arguments and their attack/support relations in HOL (Isabelle). That is machine-checked, but it is a researcher workflow, not prose authoring. DebateLab's newer **Argunauts** line (Argdown plus inline formalization plus Z3, produced by LLMs) is the nearest combination of the two, but it targets LLM training, not human authoring.

### Cited findings

**Argdown (Betz, DebateLab KIT; argdown.org)**
- A plain-text format whose blocks are statements, arguments, PCS, headings and lists. Statements are paragraphs and may carry Markdown, links and `#hashtags`. — [Argdown syntax](https://argdown.org/syntax/) [V]
- **Equivalence classes**: statements share a class through a bracketed title, `[Title]: …`. "Each statement is member of one and only one equivalence class." — [Argdown syntax](https://argdown.org/syntax/) [V]
- **Mention vs. assert**: `@[Title]` / `@<Title>` mentions a statement or argument without adding it as a claim. — [Argdown syntax](https://argdown.org/syntax/) [V]
- **PCS**: numbered premises, an inference line, then a conclusion. The inference can carry rule names (e.g., "Modus Ponens") and YAML metadata. — [Argdown syntax](https://argdown.org/syntax/) [V]
- **Relations**: `+` support, `-` attack, `_` undercut, `><` contradiction. In *loose* mode `+`/`-` mean support/attack. In *strict* mode they mean **entailment / contrariness**. — [Argdown syntax](https://argdown.org/syntax/) [V]
- **Derived relations**: the parser infers argument→argument support when a conclusion *entails or is in the same equivalence class as* a premise. It infers attack when a conclusion is contrary or contradictory to a premise, and undercut from conclusions that undercut an inference. — [Argdown syntax](https://argdown.org/syntax/) [V]
- **No logical checking**: the parser "will not check if the different relations you have defined are logically consistent" and does not check that equivalence-class members really are equivalent. Inference rule names are just labels. — [Argdown syntax](https://argdown.org/syntax/) [V]
- Metadata: YAML `{sources: [...]}` on statements, arguments and inferences; tags colour map nodes; headings become map groups. — [Argdown syntax](https://argdown.org/syntax/) [V]

**DebateLab / Betz: LLM-based deep argument analysis**
- **DeepA2** (Betz & Richardson, arXiv 2110.01509) breaks argument reconstruction into text2text subtasks, including Argdown-style reconstruction and *formalization*. Its ArgumentAnalyst model is a T5 variant. — [arXiv 2110.01509](https://arxiv.org/pdf/2110.01509.pdf) [V, excerpt]
- **Argunauts** (Betz, HF blog, 14 Feb 2025) aims to teach open LLMs to do argument analysis in Argdown, to use parsers and theorem provers, and to "write Z3 code for formalization and validity checks". It plans RL with verifiable rewards using verifiers built on the Argdown parser. The intro post reports no results. — [Argunauts intro](https://huggingface.co/blog/ggbetz/argunauts-intro) [V]
- Argunauts Phase I: synthetic data includes formalizations of premises and conclusions, and "Argdown argument maps with inline formalization info". — [Argunauts Phase I](https://huggingface.co/blog/ggbetz/argunauts-phase-1) [V, excerpt]
- **GAAR / Arguinas** (Ryu, Chu, Yang, Rosé, Welleck, Betz; arXiv 2603.17432, Mar 2026) is a generalized automatic argument reconstruction engine plus a dataset, built on Claude Sonnet 4.5. — [arXiv 2603.17432](https://arxiv.org/html/2603.17432) [V, excerpt only; details not read]
- Related tools linked from Betz: argumentationsanalyse.online and opmap.github.io. — [Argunauts intro](https://huggingface.co/blog/ggbetz/argunauts-intro) [V]
- I could not confirm a "Betz & Cacean" joint paper. The search found none (Cacean is a DebateLab co-developer of Argdown-related tools [BK]).

**Benzmüller & Fuenmayor: computational hermeneutics / HOL as lingua franca**
- Computational hermeneutics uses higher-order automated deduction to search, iteratively, for the most adequate formalization of a natural-language argument. Non-classical logics are shallowly embedded in Isabelle/HOL, and the main worked example is variants of Gödel's ontological argument. They argue that a deductive treatment puts all of an argument's fallibility in its (often implicit) premises. — [Fuenmayor & Benzmüller, arXiv 1906.06582](https://ar5iv.labs.arxiv.org/html/1906.06582) [V, excerpt]; [ResearchGate PDF](https://researchgate.net/profile/Christoph-Benzmueller/publication/327551062_Computational_Hermeneutics_An_Integrated_Approach_for_the_Logical_Analysis_of_Natural-Language_Arguments/links/5b961bbd4585153a5318c3be/Computational-Hermeneutics-An-Integrated-Approach-for-the-Logical-Analysis-of-Natural-Language-Arguments.pdf)
- "Higher-order Logic as Lingua Franca — Integrating Argumentative Discourse and Deep Logical Analysis" (Fuenmayor & Benzmüller, arXiv 2007.01019, July 2020) uses classical HOL to encode *both* the formalized arguments *and* their dialectical attack/support relations. The case study is an excerpt from a climate-engineering debate, and the paper notes this as the case study's source (the debate is reconstructed by Betz in Argdown [BK]). The abstract does not say whether the relations are computed from entailment or stated by hand. — [arXiv 2007.01019](https://arxiv.org/abs/2007.01019) [V]
- **LogiKEy** (Benzmüller, Parent, van der Torre) is a methodology for building object logics, e.g. deontic ones, on a classical HOL meta-logic in Isabelle/HOL, using off-the-shelf provers and model finders. A 2024 ARQNL paper encodes the "Fatio" multi-agent argumentation dialogue protocol in LogiKEy. — [arXiv 1903.10187](https://arxiv.org/pdf/1903.10187); [ARQNL 2024 paper](https://ceur-ws.org/Vol-3875/ARQNL2024_paper4.pdf) [V, excerpt]
- Abstract argumentation (Dung semantics) has been formalized in Isabelle/HOL (Fuenmayor & Steen, arXiv 2110.09174). — [arXiv 2110.09174](https://arxiv.org/pdf/2110.09174) [V, excerpt]

**LLM argument-mining pipelines (2026), for contrast: graph extracted from text, not from formal content**
- Pirozelli et al., "An LLM-Based System for Argument Mining" (arXiv 2605.13793, May 2026): a multi-stage LLM pipeline that turns text into DAG argument graphs with support/attack/undercut and applies "AF constraints". It has no formal logic or proof checking. — [arXiv 2605.13793](https://arxiv.org/html/2605.13793) [V]
- Bąba & Chudziak, "CAF-Gen" (arXiv 2606.06646, Jun 2026): LLM Creator and Reviewer agents enrich mined arguments into Carneades models (premise types, proof standards, Walton schemes). They state the outputs "do not assure absolute correctness"; feeding them to a reasoner or theorem prover is future work. — [arXiv 2606.06646](https://arxiv.org/html/2606.06646) [V]

### Inferences
- Argdown is the closest design match to Leanings and is worth studying in detail. It already has (a) prose-first plain text, (b) "same meaning" as an equivalence class, (c) mention vs. assertion (`@`), (d) **map relations derived from argument internals** rather than drawn by hand, and (e) tags and sources as YAML. The key difference is that Argdown's "entailment" is declared and unchecked. Leanings would make it checked: an arrow exists because a Lean term proves it. Argdown's "strict mode" (`+` = entailment) is roughly a declared version of Leanings' "strict" layer.
- Benzmüller/Fuenmayor show that putting arguments *and* their dialectical relations in one proof-assistant logic is feasible. Their audience, though, is logicians doing hermeneutics, not writers. No prose editor was found.
- Since 2025 the field is moving toward LLMs producing Argdown plus formalization plus solver checks (Argunauts, GAAR). Leanings could reuse such tools as *suggestion* engines, keeping the author's commitment as the source of truth.

### Gaps
- I did not find any editor in which unformalized sentences are opaque atoms and only some are refined into checked logic. This is not a confirmed absence: Argdown sandbox plugins and DebateLab's "argumentationsanalyse.online" were not inspected.
- I did not read the full text of 2007.01019, so it is unconfirmed whether attack/support there is *derived* from HOL entailment or asserted.
- The exact Argunauts "inline formalization" syntax was not found in the intro post.

---

## Q2. How do argumentation tools represent "typical"/defeasible vs. strict inference, and endorsed vs. mentioned claims?

### Takeaway
Structured argumentation has a mature strict/defeasible split. In **ASPIC+**, strict rules entail and defeasible rules create presumptions; attacks target premises, rule applications, or conclusions. In **Carneades**, Walton schemes have critical questions encoded as premise types (ordinary, assumption, exception) and *proof standards* per issue. **Walton schemes** are the standard catalogue of "typical" inference patterns. None of these use KLM System P closure; they are usually rule-based and evaluated with Dung-style semantics. For endorsement vs. mention, **AIF+/IAT** separates locutions (L-nodes: "X said p") from propositions (I-nodes), with illocutionary anchoring (YA). **Argdown** has `@` mentions.

### Cited findings
- **ASPIC+**: arguments are built with **strict rules**, which "logically entail their conclusion", and **defeasible rules**, which "only create a presumption in favour of their conclusion". Arguments can be attacked on uncertain premises, on defeasible inferences (undercut), or on conclusions of defeasible inferences (rebut). Strict arguments contain only strict rules. — [Modgil & Prakken 2014 tutorial, Argument & Computation](https://dspace.library.uu.nl/bitstream/handle/1874/304259/ASPICtutorial.pdf?sequence=1); [publisher](https://content.iospress.com/articles/argument-and-computation/869766) [V, excerpt]
- In ASPIC+ the strict and defeasible rules are *metalevel* rules over well-formed formulas, not part of the object language. — [Modgil & Prakken, Abstract Rule-Based Argumentation](https://webspace.science.uu.nl/~prakk101/pubs/rba.pdf) [V, excerpt]
- **Dung abstract argumentation**: an AF is a set of arguments plus a binary attack relation, evaluated under grounded, preferred, stable and complete extensions. — [Wikipedia: Argumentation framework](https://wikipedia.com/wiki/Argumentation_framework) [V, excerpt]; Dung 1995, AIJ 77 [BK]
- **Assumption-based argumentation (ABA)** (Bondarenko, Dung, Kowalski, Toni): defeasibility sits in *assumptions* with contraries, and all rules are strict. [BK] — e.g. [Toni, "A tutorial on assumption-based argumentation", Argument & Computation 2014](https://doi.org/10.1080/19462166.2013.869764) [BK, URL not checked]
- **Carneades** (Gordon, Prakken, Walton) is a formal model of defeasible argument founded on Walton's schemes. Critical questions are modelled as extra premises of different types, which shift the burden of proof differently. Each issue is resolved by a *proof standard* such as preponderance of evidence, and the standards themselves can be argued about. The software is open source. — [Gordon & Walton CMNA 2006](https://cgi.csc.liv.ac.uk/~floriana/CMNA6/CMNA06Gordon.pdf); [Gordon, Prakken & Walton 2007, AIJ](https://tfgordon.github.io/publications/GordonPrakkenWalton2007b.pdf) [V, excerpt]
- **Walton argumentation schemes**: presumptive patterns (expert opinion, analogy, practical reasoning, etc.), each with critical questions. Hastings introduced critical questions. — [Wikipedia: Argumentation scheme](https://Www.Wikipedia.org/wiki/Argument_scheme) [V, excerpt]. Walton's scheme for *practical reasoning* (goal G, action A is a means to G, therefore do A) [BK] is the direct analogue of Leanings' "wants / means–end" relation.
- **Toulmin model** (claim, data, warrant, backing, qualifier, rebuttal; *The Uses of Argument*, 1958) [BK]. The **qualifier** ("presumably") and **rebuttal** slots are the informal-logic ancestors of "typically" inference.
- **AIF (Argument Interchange Format)**: I-nodes (information) and S-nodes (scheme). The S-nodes are RA (inference or scheme application), CA (conflict) and PA (preference). I-nodes may not connect directly; a scheme node always mediates. — [AIF spec](https://arg-tech.org/wp-content/uploads/2011/09/aif-spec.pdf); [Wikipedia AIF](https://en.wikipedia.org/wiki/Argument_Interchange_Format) [V, excerpt]
- **xAIF / AIF+**: MA nodes mark *rephrase/restatement* between I-nodes (cf. Leanings' "same meaning"/"similar"). L-nodes hold raw utterances, YA nodes give illocutionary force anchoring locutions to propositions, and TA nodes link utterance transitions. This is the IAT (Inference Anchoring Theory) layer. — [xAIF node types](https://mintlify.wiki/arg-tech/xaif/xaif-format/node-types) [V, excerpt]
- **Argdown** has no defeasible-semantics engine. Loose mode gives support/attack, strict mode gives entailment/contrariness, and undercut (`_`) targets inferences. `@[...]` mentions without asserting. — [Argdown syntax](https://argdown.org/syntax/) [V]
- HOL-based approaches (LogiKEy) are classical at the meta-level, so defeasibility must be encoded (e.g., via embedded non-monotonic or deontic logics). — [Benzmüller et al., arXiv 1903.10187](https://arxiv.org/pdf/1903.10187) [V, excerpt]

### Inferences
- Mapping to Leanings:
  - "strict" ≈ ASPIC+ strict rules / Argdown strict-mode entailment.
  - "typically" ≈ ASPIC+ defeasible rules / Walton schemes / Toulmin qualifier. Leanings' choice of **KLM System P closure from records** is unusual in this literature, which mostly evaluates defeasible rules with Dung semantics. A comparison point is that ASPIC+ rationality postulates (closure under strict rules, consistency) play a role similar to System P's soundness guarantees.
  - "mentions (X says p; not endorsed)" ≈ AIF+ L-node/YA anchoring, or Argdown `@`.
  - "same meaning" ≈ Argdown equivalence class / AIF MA.
  - "wants/means–end" ≈ Walton's practical-reasoning scheme.
  - "changed my mind" has no direct analogue in static maps. Belief-revision and dialogue-game work (and AIF+ TA transitions) are the nearest.
- Leanings' rule that "wants" is not closed under implication matches the critical questions of practical reasoning (side effects, alternative means). That is a possible source of design checks.

### Gaps
- I did not verify which tools, if any, *implement* rational closure / System P for argument maps. KLM-based argumentation is a research topic (e.g. links between ASPIC+/ABA and preferential entailment) but I found no tool in this session.
- The full IAT treatment of reported speech ("X said that p") was not retrieved.

---

## Q3. Formalizing philosophical/everyday arguments in proof assistants: what exists, including Lean 4?

### Takeaway
The ontological argument is the canonical testbed. It has been done in Prover9 (Oppenheimer & Zalta), PVS (Rushby), LEO-II/Satallax/Coq and Isabelle (Benzmüller & Woltzenlogel Paleo), and in 2026 **Lean 4** (Benzmüller's port: 30 theories, 548 statements, `#print axioms` per theorem). The payoffs are typically discoveries about *premises*: simplifications, minimal modal logic, question-begging. They are not about the truth of conclusions. Lean 4 work on Dung-style argumentation itself is almost absent. One 2026 Lean 4 conflict-graph model is adjacent.

### Cited findings
- **Oppenheimer & Zalta (2011, AJP 89/2)**: Prover9 found that their representation of Anselm's argument needed only **one** non-logical premise instead of three, a "computationally discovered simplification". — [Stanford Mally page](https://mally.stanford.edu/cm/ontological-argument/); [abstract](https://mally.stanford.edu/abstracts/ontological-computational.html) [V, excerpt]
- **Rushby (SRI)** mechanized several versions of Anselm's argument in **PVS**: the Proslogion II argument (2013), the Oppenheimer–Zalta formalization (confirming validity), the Proslogion III modal argument (Int. J. Philos. Religion 2021, arXiv 2205.08628), and an analysis of vacuity and question-begging across formalizations (2020/22). — [Rushby ontological.pdf](https://www.csl.sri.com/~rushby/papers/ontological.pdf); [arXiv 2205.08628](https://arxiv.org/html/2205.08628v4); [vacuity paper](https://www.csl.sri.com/~rushby/papers/ontargbegsvac22.pdf) [V, excerpt]
- **Benzmüller & Woltzenlogel Paleo (2013–)**: Scott's version of Gödel's proof was proved automatically with LEO-II and Satallax, then step by step in **Coq**. Their key finding concerns how strong the modal logic must be (KB is enough in some variants, not S5). — [arXiv 1308.4526](https://arxiv.org/abs/1308.4526v1); [GitHub FormalTheology/GoedelGod](https://www.github.com/FormalTheology/GoedelGod) [V, excerpt]
- **Benzmüller (Sep–Oct 2026), "Gödel's and Scott's Variants of the Ontological Argument in Lean 4 and TPTP THF"** (arXiv 2609.26806): ports the Isabelle/HOL dataset to **Lean 4**, 30 theories and 548 statements, every named result reproved plus five previously unproved ones. Every theorem's assumptions are listed with `#print axioms`. Scott's necessary existence and modal collapse need only a symmetric frame (KB). It also exports a TPTP/SMT benchmark (294 theorems, 45 non-theorems). — [arXiv 2609.26806](https://arxiv.org/abs/2609.26806) [V]. The modal logic appears to be shallowly embedded (file names like `HOMLinHOL.lean`); this is an inference from file names only.
- "Proofs Without Nominals: Gödel's Ontological Argument, its Shallow Embedding, and the Open Questions of the Monatshefte Notes" (arXiv 2609.36279, 2026) reports dual checking in Isabelle/HOL and Lean 4. — [arXiv 2609.36279](https://arxiv.org/pdf/2609.36279) [V, search excerpt only]
- **Lean 4 argumentation**: "A Four-Valued Graph Model for Conflict Resolution … Machine-Checked Formalization in Lean 4" (arXiv 2609.11174, 2026) uses mathlib, reports no `sorry`, and says formalization caught an error in one axiom of the original framework. — [arXiv 2609.11174](https://arxiv.org/pdf/2609.11174) [V, search excerpt]. No dedicated Lean 4 library for Dung semantics was found.
- Fitelson (with Zalta, "Steps toward a computational metaphysics", JPL 2007) used automated reasoning on Zalta's object theory [BK]. Benzmüller's group formalized Leibniz-related and Zalta object-theory material in Isabelle (Kirchner, Benzmüller & Zalta) [BK]. Neither was checked this session.
- Machine-checking does not settle whether premises should be accepted; that stays with human readers. — [search excerpt summarizing the Gödel formalization literature](https://arxiv.org/pdf/1308.4526) [V, excerpt]

### Inferences
- Benzmüller's Lean 4 port shows a convention close to Leanings' "no axiom/sorry, assumptions as arguments" rule: make every postulate visible via `#print axioms`. Leanings' rule of turning rules of thumb into hypotheses is the same idea applied to everyday arguments.
- This literature formalizes *one famous argument deeply*. Leanings targets *many everyday arguments shallowly*, with most sentences left opaque. Nothing found takes the latter approach in a proof assistant.

### Gaps
- No Lean 4 formalization of everyday (non-philosophical) arguments was found. Coq/Lean "argument formalization" by Kinkead or others was not located; the name may be wrong.
- "Argument analysis with Isabelle" as a specific title was not found. The closest are Fuenmayor & Benzmüller's computational hermeneutics papers.

---

## Q4. Argument mapping tools: overview, and what evaluation methods were used

### Takeaway
Mapping tools (Rationale, bCisive, Argunet, Araucaria, OVA, Kialo, Debategraph, MindMup Argument, IBIS/Compendium) all use **hand-drawn graphs**, with no machine checking of inference validity. Evaluation is mostly **educational outcome studies** (critical-thinking test gains) and **adoption case studies** (IBIS). The best-known claim is van Gelder's meta-analysis, which reports an effect of roughly 0.8 SD for high-intensity argument-mapping courses. That figure is contested: the Melbourne CT project gave mixed results, and a 2025 scoping review calls the evidence scarce.

### Cited findings
- **Rationale / bCisive** (Austhink, van Gelder): box-and-arrow mapping for teaching critical thinking and business decisions. A meta-analysis attributed to van Gelder (2015) finds high-intensity argument-mapping courses raise CT scores by ~0.8 SD, more than twice typical CT courses. The software "does not itself analyze argumentative texts, or check the validity of the arguments", and effectiveness depends on skilled instructor feedback. — [Davies, Barnett & van Gelder, "Using Computer-Aided Argument Mapping to Teach Reasoning"](https://ecampusontario.pressbooks.pub/criticalthinking1234/chapter/introduction/); [PhilArchive](https://philarchive.org/archive/DAVUCA-2v3) [V, excerpt; original meta-analysis not seen]
- The Melbourne Critical Thinking Project (2011–12) gave mixed results that were hard to interpret methodologically. — [Melbourne blog summary](https://blogs.unimelb.edu.au/shaps-research/?p=2268) [V, excerpt]
- A 2025 scoping review (Frontiers in Education) says robust empirical evidence on argument-visualization tools in higher education is scarce. — [Frontiers 2025](https://www.frontiersin.org/articles/10.3389/feduc.2025.1672105) [V, excerpt]
- **IBIS / gIBIS / QuestMap / Compendium** (Kunz & Rittel; Conklin & Begeman 1988): an Issue → Positions → Arguments hypertext for design deliberation. The authors say the structure discourages "argument by repetition". gIBIS had limited success in an industrial case, and Conklin et al. later framed adoption as a "hypertext literacy" problem. It evolved into QuestMap and then Compendium (Selvin, Sierhuis, Buckingham Shum). — [gIBIS paper](https://typeset.io/pdf/gibis-a-hypertext-tool-for-exploratory-policy-discussion-4875y7c0a7.pdf); [Buckingham Shum et al. KMI-05-18](https://kmi.open.ac.uk/publications/techreport/kmi-05-18); ["15 years on from gIBIS"](https://oro.open.ac.uk/28675) [V, excerpt]
- **Argunet** (Betz, Schneider, et al.): a desktop and online argument-map editor that is the predecessor of Argdown. **Araucaria** (Reed & Rowe): diagramming with Walton schemes, an ancestor of AIF. **OVA/OVA+** (ARG-tech, Dundee): web-based AIF/IAT annotation of text and dialogue, storing to AIFdb. **Kialo**: collaborative pro/con trees with crowd voting. **Debategraph**: collaborative issue maps. **MindMup Argument Visualization**: Toulmin-style maps in a mind-map tool. — [BK; homepages: argunet.org, arg-tech.org/index.php/ova, kialo.com, debategraph.org, argument.mindmup.com]. None of them check logic.
- **Educational logic tools**: Carnap.io (Leach-Krouse) is an open-source Haskell framework with an online textbook. It auto-grades truth tables, *translation* exercises (English → symbolic) and natural deduction. Natural-language content there is exercise prompts, not authored arguments. — [Carnap about](https://carnap.philosophy.ubc.ca/about); [GitHub](https://github.com/Carnap/Carnap) [V]. Also forall x (open textbook) — [forallx](https://forallx.openlogicproject.org/) [V]. Courseware survey: [Daily Nous 2023](https://dailynous.com/2023/07/10/logic-courseware-surveyed/) [V, title only]
- **LLM pipelines (2026)** use benchmark metrics (span/relation F1 on AAEC, AbstRCT) and 1–3 human rating scales. CAF-Gen uses acceptance rate after refinement (34.6%→91.3%) and round-trip fidelity (component F1 99.3%, relation F1 80.0%). — [arXiv 2605.13793](https://arxiv.org/html/2605.13793); [arXiv 2606.06646](https://arxiv.org/html/2606.06646) [V]
- **Formal-philosophy projects** evaluate by *case study*: what the machine discovered (Prover9's simpler premise set, the KB-sufficiency result, prover benchmark solve rates such as 227/294 theorems in 10 s). — [Zalta](https://mally.stanford.edu/abstracts/ontological-computational.html); [arXiv 2609.26806](https://arxiv.org/abs/2609.26806) [V]

### Inferences
- The mapping-tool literature's lesson for Leanings: tools help when practice is intensive and feedback is available. Leanings' machine-checked arrows could act as automatic "feedback", which the mapping literature says is the bottleneck (instructor feedback). This is speculative.
- IBIS's history warns that structured authoring imposes a "literacy" cost and that adoption fails without facilitation. This supports Leanings' choice to keep prose primary and formalization optional.
- A reasonable evaluation plan for Leanings could combine (a) expressiveness case studies in the style of the formal-philosophy work (rewrite `samples/` and record what had to become a hypothesis or opaque atom), with (b) small user studies in the style of the mapping-tool studies.

### Gaps
- I did not obtain the original van Gelder 2015 meta-analysis or primary Kialo/Debategraph evaluation papers.
- I found no study evaluating a tool that mixes prose and partial formalization with end users.
