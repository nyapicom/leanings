# Recent projects similar to Leanings, venues, and how this kind of tool research is evaluated (2023–2026)

Research date: 2026-12-11. About 20 searches and fetches. Most findings come from search-result summaries. Only a few pages were fetched in full (LeanSide abstract, Gödel's Poetry abstract). Items marked "(background knowledge)" are older seminal work I recall but did not re-verify in this session.

## Q1. Does an existing tool already do essentially the same thing? If one comes close, what is the gap?

### Takeaway
I found no tool that combines all of Leanings' parts: everyday prose with sentence-level IDs, selective formalization in Lean with unformalized sentences treated as opaque propositions, a UI that hides Lean, arrows extracted from the formal layer, and strict versus "typically" (System P) reasoning. The closest work falls into six clusters, and each one covers only part of the design:
- blueprint-style informal/formal linking (math only)
- natural-language proof checking (math only, often LLM-driven)
- LLM plus theorem-prover checking of NL arguments (automatic, with no authoring UI)
- computational metaphysics and normative reasoning in Isabelle (expert-facing, Isabelle text, no prose editor)
- argument-mapping and discourse-graph note tools (typed links, but no formal semantics or prover)
- Lean code blocks inside Obsidian (raw Lean, no prose model)

### Cited Findings

**A. Informal + formal document linking (math only)**
- leanblueprint (Patrick Massot) is a plasTeX tool that builds dependency graphs from LaTeX documents linked to Lean declarations. The term "blueprint" comes from this project. Massot has said LaTeX should stay the primary input. — [ITP 2026 LeanArchitect paper (Dagstuhl)](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.ITP.2026.25); [Zulip: Blueprint UX](https://leanprover-community.github.io/archive/stream/113488-general/topic/CFP.3A.20improved.20Blueprint.20UX.html)
- LeanArchitect (ITP 2026, arXiv 2601.22554) starts from the observation that blueprint tooling has treated the informal LaTeX and the formal Lean "as largely decoupled artifacts, leading to maintenance overhead". It generates blueprint content from Lean code, and it complements leanblueprint rather than replacing it. — [arXiv 2601.22554](https://arxiv.org/abs/2601.22554v1); [LIPIcs ITP 2026](https://drops.dagstuhl.de/storage/00lipics/lipics-vol382-itp2026/LIPIcs.ITP.2026.25/LIPIcs.ITP.2026.25.pdf)
- Verso Blueprint (leanprover/verso-blueprint) writes blueprint documents in Verso, Lean's own documentation language. Its informal nodes link to compiled Lean declarations. — [verso-blueprint (ecosyste.ms mirror)](https://awesome.ecosyste.ms/projects/github.com%2Fleanprover%2Fverso-blueprint)
- The Equational Theories Project (Tao et al., arXiv 2512.07087, Dec 2025) was a large crowdsourced Lean collaboration. It fully determined the implications among 4694 equational laws on 14 April 2025, and its paper includes a lessons section on how to organize such a collaboration. — [arXiv 2512.07087](https://arxiv.org/html/2512.07087v2); [Zulip: Writing the paper](https://leanprover-community.github.io/archive/stream/458659-Equational/topic/Writing.20the.20paper.html)

**B. Natural-language / CNL proof checking (math only)**
- Naproche accepts ForTheL, a controlled natural language close to ordinary mathematical writing. It ships inside Isabelle/PIDE and checks text asynchronously using external ATPs such as E. A 2023 talk by the Bonn group called it "prototypical, incomplete, unstable", and said that so far only the Bonn group has used it. — [Springer (CICM 2021 system paper)](https://link.springer.com/chapter/10.1007/978-3-030-79876-5_36); [Koepke slides, EuroProofNet 2023](https://europroofnet.github.io/_pages/WG4/Cambridge23/koepke.pdf)
- Formal Abstracts (Hales) aims at formal statements of theorems without proofs, with a controlled natural language meant to work with Lean. Its site says the project is "in a design phase". A Zulip thread from Feb 2021 reports that it "seems inactive". — [formalabstracts.github.io](https://formalabstracts.github.io); [Zulip: is formal abstracts maintained](https://leanprover-community.github.io/archive/stream/113489-new-members/topic/is.20formal.20abstracts.20maintained.html)
- A 2026 arXiv paper proposes "an alternative approach to formal mathematics that focuses on communication and accessibility". I saw only its title and a mention of Hales's project; the content was not read. — [arXiv 2603.20893](https://arxiv.org/pdf/2603.20893)
- LeanSide (Guo, Patel, …, Hartmann, Ranade; arXiv 2610.00760, Sep/Oct 2026, cs.HC) is a co-reasoning system. Students write free-form NL proofs, an LLM autoformalizes them into Lean, and the verifier output comes back as feedback at a granularity the student chooses. It is limited to undergraduate math. It was evaluated by a classroom deployment and user study, from which the authors derive design implications. — [arXiv 2610.00760](https://arxiv.org/abs/2610.00760)
- "Explorable theorems" (arXiv 2604.02598, 2026) converts a written proof into Lean so readers can step through it, test examples, and trace dependencies. A 16-participant user study compared it against a chatbot baseline and found better comprehension. — [arXiv 2604.02598](https://arxiv.org/pdf/2604.02598) (search summary only)

**C. LLM + theorem prover to check non-math NL arguments (automatic, no authoring UI)**
- "Faithful and Robust LLM-Driven Theorem Proving for NLI Explanations" (ACL 2025): an LLM translates sentences into a formal specification, and a theorem prover then checks whether the premises entail the hypothesis. — [ACL Anthology 2025.acl-long.867](https://aclanthology.org/2025.acl-long.867.pdf)
- GUARD, "Autoformalizing Argumentative Material Inferences" (arXiv 2609.16991, 2026), checks argument validity with an LLM soft verifier plus a theorem prover and adds implicit premises. It reports results on the Debatepedia and ARCT datasets. — [arXiv 2609.16991](https://arxiv.org/html/2609.16991)
- "Inferring Latent Intentions" (arXiv 2601.08742) runs an LLM ↔ Isabelle/HOL + Sledgehammer repair loop on NL inference. — [arXiv 2601.08742](https://arxiv.org/pdf/2601.08742)
- Across these papers the formal translation is the weak point, which is why they add faithfulness and refinement loops. — same sources as above

**D. Formal logic for philosophy, ethics, and law (expert-facing)**
- LogiKEy (Benzmüller et al.) embeds deontic and conditional logics in Isabelle/HOL. Examples: "Normative Conditional Reasoning as a Fragment of HOL" (arXiv 2308.10686, 2023; journal version 2024); "Modelling Value-Oriented Legal Reasoning in LogiKEy" (Logics, 2024); Kirchner, "Computer-Verified Foundations of Metaphysics" (KI, 2024). A 2026 preprint argues for logical pluralism and warns against "logical imperialism" in modern proof assistants. — [arXiv 2308.10686](https://arxiv.org/abs/2308.10686); [arXiv 2605.27246](https://arxiv.org/html/2605.27246); [LogiKEy dataset (PMC)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7586073/)
- Lean Zulip has an ad-hoc thread formalizing Anselm's/Plantinga's ontological argument. Eric Wieser showed the axiomatization was contradictory. This is the only Lean-community "philosophy in Lean" thread I found, and it illustrates the axiom-inconsistency risk that Leanings' "no axioms" rule (ADR 0002) avoids. — [Zulip archive](https://leanprover-community.github.io/archive/stream/113488-general/topic/Formalizing.20St.2E20Anselm's.20ontological.20argument.html)

**E. Note tools with typed argumentative relations (no formal semantics)**
- Discourse Graphs (Joel Chan et al.): a 2024 arXiv paper reports three years of research through design and field deployment with hypertext-notebook users. The Roam extension uses node types Question/Claim/Evidence/Source. The Obsidian plugin's default relations are supports/opposes/informs/derivedFrom, and it is now in the community plugin browser. — [arXiv 2407.20666](https://arxiv.org/html/2407.20666v2); [Obsidian plugin](https://community.obsidian.md/plugins/discourse-graphs); [forum post](https://forum.obsidian.md/t/discourse-graphs-plugin-for-knowledge-management/116432)
- Argdown is a Markdown-embedded DSL for argument reconstruction. It has premise–conclusion structures and typed support/attack relations, renders maps, and has Obsidian and VS Code plugins. Search did not show any formal validity checking. — [argdown.org](https://argdown.org/guide/creating-argument-maps.html); [GitHub](https://github.com/argdown/argdown)
- VISAR (UIST 2023) is an AI argumentative-writing assistant with a visual outline of argument structure and direct manipulation of both the visual and text views. A 2026 classroom deployment study (arXiv 2603.15777) reports that the visual representations "made argumentative relationships explicit and inspectable". — [arXiv 2304.07810](https://arxiv.org/pdf/2304.07810); [arXiv 2603.15777](https://arxiv.org/html/2603.15777v1)
- Critical Inker (arXiv 2604.07167, 2026) uses an LLM to extract claims, premises, and relations and to flag logical flaws. It is LLM-only and has no prover. — [arXiv 2604.07167](https://arxiv.org/pdf/2604.07167)

**F. Lean inside note apps**
- An Obsidian "Lean4" plugin adds Lean 4 code blocks with goal display and uses local Lean/Lake. It is installed manually or via BRAT, and it has no completion or hover. "Lean Mode for Obsidian" (iamrecursion) describes itself as very WIP. "Lean Syntax Highlight" only colors code. All three expose raw Lean to the user. — [community.obsidian.md/plugins/lean](https://community.obsidian.md/plugins/lean); [obsidian-lean](https://awesome.ecosyste.ms/projects/github.com%2Fiamrecursion%2Fobsidian-lean); [lean-syntax-highlight](https://github.com/tomaz1502/lean-syntax-highlight)

**G. Japanese-language work**
- ANLP 2024 (D2-3) formalized Japanese first-year university proofs into Lean via their argument structure. ANLP 2025 (B1-6) worked on informalization, generating NL proofs from formal ones. Both are math-only. — [ANLP 2024 D2-3](https://www.anlp.jp/proceedings/annual_meeting/2024/pdf_dir/D2-3.pdf); [ANLP 2025 B1-6](https://anlp.jp/proceedings/annual_meeting/2025/pdf_dir/B1-6.pdf)
- ANLP 2021 (E9-2) combined theorem provers with formal semantics for NLI. — [ANLP 2021 E9-2](https://anlp.jp/proceedings/annual_meeting/2021/pdf_dir/E9-2.pdf)
- An Ehime University education tool visualizes the logical skeleton of written proofs. It flags missing hypotheses or conclusions and circular reasoning, and it was tested with 14 junior-high students. — [Ehime Univ. PDF](https://www.ehime-u.ac.jp/wp-content/uploads/2023/03/edu2604-1.pdf)

### Inferences
- Leanings' gap is a combination of features. No single prior system has all five:
  1. General prose as the primary medium, not math.
  2. Partial, author-chosen formalization, with unformalized sentences treated as opaque `Prop` atoms. Blueprints link prose to Lean but do not give the prose sentences themselves logical status.
  3. A UI that hides the prover and lets the author build the formalization deterministically, not by LLM autoformalization. Groups B and C rely on LLM translation, and their weak point is faithfulness. Leanings' "UI operation → mechanical Lean" design sidesteps this, which is a defensible differentiator.
  4. A relation graph derived from proof terms, rather than typed links the user asserts (unlike Discourse Graphs and Argdown).
  5. Non-monotonic "typically" reasoning (KLM System P), desire/means-end closure, and mention versus endorsement. These are closer to LogiKEy's logic-pluralism agenda, but LogiKEy is written as expert Isabelle theories, not as an everyday writing UI.
- The closest single competitors are probably Discourse Graphs (prose, typed claim relations, notebook deployment, HCI evaluation) and LeanSide / Explorable theorems (NL + Lean + HCI user study). Leanings sits between them.
- The axiom-contradiction episode in the Anselm thread is a concrete motivating example for Leanings' rule that unformalized sentences are opaque propositions and "human reasoning is data (`Believes`), not axioms".

### Gaps
- I did not search Hacker News, X/Bluesky, or startup listings directly. I cannot rule out a small indie demo, for example "Lean for essays" posts.
- I found no "Typst + Lean" integration and nothing named "Ellipsis" as a proof assistant for everyday reasoning. Both searches were brief, so absence is not certain.
- LeanDojo and the "Lean for the curious mathematician" materials were not examined. They are ML-prover and teaching resources, and I judged them unlikely to be close.
- ccg2lambda (Mineshima, Bekki et al.: CCG → higher-order logic → Coq for Japanese/English NLI) and Carneades/AIF are seminal (background knowledge) but were not re-verified here.
- I did not open the full texts of LeanSide, GUARD, or Explorable theorems. Details come from abstracts or search summaries.

## Q2. Which venues fit, and which is the best first target for a design + case-study paper?

### Takeaway
On verified fit and paper format, a short ITP paper or a CICM system/project paper are the most natural formal-methods venues. For the argumentation angle, COMMA's demo track and the CMNA workshop fit. The UITP workshop appears dormant. For a first design-plus-case-study paper, I infer the best targets are a CICM project or system paper, or a FLoC-style workshop such as ThEdu if the paper is framed around learning to reason. CHI/UIST become viable only once a user study exists.

### Cited Findings
- **CICM 2026** (19th Conference on Intelligent Computer Mathematics, Ljubljana, 21–25 Sep 2026):
  - Tracks: regular papers (≤15 pp + bib), project and survey papers (≤15 pp), system and dataset descriptions (4–5 pp + bib), and presentation-only work in progress. Proceedings are in Springer LNAI.
  - Deadlines differ by source. The Logic List gives abstract 25 Mar and paper 1 Apr 2026; EasyChair gives 8/15 Apr 2026; the presentation-only deadline was 15 Jun 2026.
  - [Logic List CfP](https://resources.illc.uva.nl/LogicList/newsitem.php?id=12477); [EasyChair CfP](https://easychair.org/cfp/CICM2026); [Types announce](https://mail-archive.com/types-announce@lists.seas.upenn.edu/msg11909.html)
- **ITP 2026** (Lisbon, 26–29 Jul 2026, at FLoC): regular papers plus short papers of ≤6 pp in LIPIcs format for "work that is still ongoing and not fully mature". Abstracts were due 12 Feb and papers 19 Feb 2026. The ITP 2025 and 2026 calls list user interfaces for proof assistants as a topic. — [ITP 2026 CfP](https://itp-conference-2026.github.io/cfp); [ITP 2025 CfP](https://groups.google.com/g/HomotopyTypeTheory/c/vP-acvYH3C4)
- **UITP**: the series home page lists meetings up to UITP'18 in Oxford and says no future meeting is planned. I found no 2025 or 2026 edition. — [UITP home](https://www.informatik.uni-bremen.de/~clueth/uitp)
- **ThEdu'26** (FLoC Lisbon, 19 Jul 2026) covers logical tools (proof assistants, ATPs, and so on) for education. Submissions were 2–10 pp in EPTCS format, with extended abstracts due around 29 Apr 2026 (extended to 7 May). ThEdu'25 was a CADE-30 satellite and accepted extended abstracts and demonstrations. — [ThEdu'26 announcement](https://discourse.rocq-prover.org/t/workshop-on-theorem-proving-components-for-educational-software-thedu26-at-floc-lisbon-19-july/2953); [deadline extension](https://lists.tu-clausthal.de/pipermail/ifi-ci-event/Week-of-Mon-20260427/009687.html); [ThEdu'25 CfP](https://www.uc.pt/events/thedu/thedu25/call-for-extended-abstracts-demonstrations)
- **COMMA 2026** (Barcelona, 16–18 Sep 2026; workshops 14–15 Sep):
  - Regular and Innovative Applications papers of ≤12 pp, due 18 Apr 2026.
  - Demonstrations track: a demo tied to an accepted paper needs no separate abstract; standalone demos submit extended abstracts, which go into the proceedings.
  - The 2026 programme had 43 full papers and 20 system demos. Workshops included CMNA'26 (Computational Models of Natural Argument) and SAFA.
  - [Demos CfP](https://kr.org/pipermail/planetkr/2025-December/003603.html); [First CfP](https://kr.org/pipermail/planetkr/2025-November/003581.html); [COMMA site](https://comma2026.vercel.app/)
- **F-IDE**: no 2025 or 2026 edition found. Searches returned only the ICSE "IDE" workshop (short 4-pp papers) and FTfJP 2026. — [IDE workshop](https://ide-workshop.github.io)
- **UIST/CHI precedent**: VISAR, an argument-structure writing tool, appeared at UIST 2023. LeanSide is filed under cs.HC with a classroom user study. — [VISAR](https://arxiv.org/pdf/2304.07810); [LeanSide](https://arxiv.org/abs/2610.00760)
- **Hypertext and note-tool HCI precedent**: the Discourse Graphs work is framed as "research through design" with field deployment. — [arXiv 2407.20666](https://arxiv.org/html/2407.20666v2)

### Inferences
- **Best first target**, given a design rationale plus a corpus case study (formalizing the `samples/` notes) and no user study yet:
  1. **CICM**, as a project paper (≤15 pp) or system description (4–5 pp). CICM explicitly accepts system descriptions and work on "new components or features of existing tools". Its MKM and document-centric audience (Naproche, Formal Abstracts, blueprints) is closest in spirit to "informal + formal documents". The 2027 deadline would likely fall around March–April 2027, inferred from the 2026 pattern.
  2. **An ITP short paper** (≤6 pp, Feb deadline) presenting the Lean encoding (opaque propositions, `Believes`, System P closure as Lean structure). Good for feedback from the Lean community, but the audience cares more about the encoding than the UI.
  3. **COMMA demo or CMNA workshop** if the paper is framed as argumentation. Typed relations, System P, and mention versus endorsement map onto argumentation and non-monotonic reasoning. The risk is that reviewers there expect positioning against ASPIC+, AIF, and abstract argumentation semantics.
  4. **UIST or CHI** only after a user study (VISAR and LeanSide are the precedents). **ACL ArgMining** would fit mainly if NL-extraction or LLM components are evaluated on datasets.
- Because UITP and F-IDE look inactive, UI-for-provers work now mostly goes to ITP (UI is a listed topic), CICM, ThEdu, or HCI venues.
- **JURIX** (legal informatics) would fit only if the case studies are legal or normative. I did not verify the 2026 JURIX call.

### Gaps
- I did not verify current calls for CPP, JURIX, the Hypertext conference, ACL ArgMining 2026, CHI 2027, or UIST 2026 (scope and deadlines). From background knowledge, unverified: CPP deadlines are usually in September, and CHI full-paper deadlines are usually in September.
- CICM 2027 and ITP 2027 calls were not found; they are probably not yet published as of Dec 2026.
- Conflicting CICM 2026 deadlines are noted above and are unresolved.

## Q3. How is this kind of "new kind of tool" research evaluated?

### Takeaway
Comparable work is evaluated in three main ways:
- **Expressiveness or case-study formalization of a corpus.** This is the norm at ITP, CICM, and in LogiKEy and blueprint work.
- **User studies or field deployments.** This is the norm at CHI/UIST and HCI-leaning proof-assistant work (LeanSide, Explorable theorems, VISAR, Discourse Graphs).
- **Benchmark accuracy.** This is the norm for NLP/LLM argument verification (GUARD, NLI explanation work).

A first Leanings paper fits the first mode, plus a comparative feature analysis against groups A–F.

### Cited Findings
- **Case-study / corpus mode.**
  - LogiKEy validates its embeddings by formalizing and checking concrete normative theories and legal cases in Isabelle/HOL, and the companion dataset is published in *Data in Brief*. — [LogiKEy dataset (PMC)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC7586073/); [Logics 2024 legal reasoning](https://fis.uni-bamberg.de/bitstreams/d55c9632-7ce6-4db6-8b86-c53ef5458826/download)
  - The Equational Theories Project reports outcomes (full resolution of 4694 laws) plus qualitative lessons on collaboration. — [arXiv 2512.07087](https://arxiv.org/html/2512.07087v2)
- **User-study mode.**
  - LeanSide: classroom deployment, then analysis of what helped or blocked students, then design implications. — [arXiv 2610.00760](https://arxiv.org/abs/2610.00760)
  - Explorable theorems: 16 participants against a chatbot baseline, measuring comprehension. — [arXiv 2604.02598](https://arxiv.org/pdf/2604.02598)
  - A contextual-inquiry study of 30 Lean/Rocq users observed everyday proof work and catalogued usability opportunities. — [QED in context](https://researchconnect.suny.edu/en/publications/qed-in-context-an-observation-study-of-proof-assistant-users/)
  - A 2026 mixed-methods study compared formalization in Lean with and without AI tools. — [arXiv 2606.04273](https://arxiv.org/html/2606.04273)
  - VISAR: controlled study, followed by a real-world classroom deployment (2026). — [arXiv 2603.15777](https://arxiv.org/html/2603.15777v1)
- **Research through design / field deployment.** Discourse Graphs: 3 years in a hypertext-notebook community. — [arXiv 2407.20666](https://arxiv.org/html/2407.20666v2)
- **Benchmark mode.** GUARD reports verified-faithful explanation rates on Debatepedia and ARCT. — [arXiv 2609.16991](https://arxiv.org/html/2609.16991)

### Inferences
- A credible first Leanings paper could have four parts:
  1. **Design rationale**, tied to the ADRs: no axioms, human reasoning as data, mechanical UI→Lean.
  2. **An expressiveness case study** on the `samples/` corpus. Report which sentences were formalized and which stayed opaque, which constructs were needed (implication, System P "typically", desire/means, mention/endorsement), where encoding failed, and the Lean size per note.
  3. **A comparison table** against blueprints, Naproche, LogiKEy, LLM-verifier pipelines, Discourse Graphs/Argdown, and Obsidian Lean plugins.
  4. **Optionally, an autobiographical or first-person design study**, an accepted HCI method. This is not verified in this session; it is background knowledge.
- A later CHI/UIST paper would need participants writing real essays, with measures such as perceived clarity of argument structure, error detection, and effort. VISAR and LeanSide are the templates.

### Gaps
- I did not retrieve explicit reviewer criteria for CICM or ITP system papers beyond the page and track descriptions.
- I found no standard benchmark for "partially formalized everyday prose". This absence is itself a possible contribution, a corpus or dataset, which could fit CICM's dataset-description track.
