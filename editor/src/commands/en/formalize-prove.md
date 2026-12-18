---
title: Formalize and prove
group: Formalize & prove
output: edits
targets: subtree, sentence
---
# Formalize and prove

Formalize the target sentences (for “sentence at cursor and below”, a claim and the argument supporting it) as far as they can be formalized, and prove them as far as they can be proved.

1. Among the unformalized target sentences, formalize those suited to it. Also formalize, as predicates, unformalized noun or concept sentences their meaning needs (linked sentences, premise sentences). Do not formalize rules of thumb, value judgments or vague sentences; explain why.
2. If an existing formalization is off from the meaning of the text (a mistranslation), fix it to match the text.
3. Among the target sentences, prove those that are claimed (`⊢`) and those with premise groups, following the document's line of argument (`sentence <ID> ⇐ <premise IDs …> := …` for a premise group, or `sentence <ID> := …` when proved without premises). If the premise sentences are not formalized, formalize them first.
4. Also prove the leaves of the argument (formalized propositions with no premise group and no proof) if they can be proved without using other sentences' hypotheses (mathematical or logical facts shown with `omega`, `decide`, `simp`, etc.). If a leaf is not proved, the sentences resting on it stay conditional and do not become theorems. Leaves that cannot be proved, such as rules of thumb, observations or open problems, stay assumptions; explain why. Do not prove predicate formalizations (nouns, concepts).
5. Fix proofs that do not go through.
6. If there is a reason something cannot be proved, such as the text looking false or the formalization being too strong to show, say so.
