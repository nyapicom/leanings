---
title: Refactor
group: Formalize & prove
output: edits
edits: text, arrange, formal, proof
targets: subtree
---
# Refactor

Reorganize the sentences and formalizations of the target without changing what they say (each sentence's proposition, and the line of the claims and premise groups).

1. Read the target sentences and formalizations and look for things worth fixing, such as:
   - **A concept's definition and an assumption in a scene are mixed in one sentence** (e.g. the formalization of “Let R be a finite integral domain” is a term listing the conditions of a finite integral domain). Add a concept sentence (a new sentence whose text gives the concept's name and content, like “Finite integral domain: a commutative ring with 0 ≠ 1, no zero divisors, and finitely many elements”) and move the term of the conditions to its formalization. Make the assumption sentence's formalization use the concept sentence (`fun R … => new_1 R`). Move the sentences stating the conditions one by one (children) under the concept sentence. The assumption's text may link to the concept sentence (“Let R be a [[new_1]]”).
   - **The same condition or term is copied into the formalizations of several sentences.** Gather it into the formalization of a concept sentence (existing or new) and use that (e.g. if the formalization of “A finite integral domain is a field” lists the conditions of a finite integral domain, use the concept sentence).
   - **A condition is embedded in the formalization of a conclusion.** Use the condition's sentence as an assumption instead (conditional claims in “Formalizations and proofs in Leanings”).
   - **A name shared in a scene, whose content is unknown, is quantified separately in each sentence.** If needed, make it a `sentence <ID> ∷ <type>` sentence.
2. Fix every proof that stops going through (use `unfold`, `show`, `exact ⟨…⟩` and the like to unfold definitions). Do not change what existing proofs and premise groups say. Formalizations and proofs of sentences outside the target may be fixed too (the order of children only inside the target).
3. Change texts only where needed to separate concepts from assumptions. Do not reword to taste. Do not delete sentences (keep sentences no longer used as a child somewhere).
4. If there is nothing to fix, say so without suggestions. Outside the block, briefly say what was separated or gathered and how.
