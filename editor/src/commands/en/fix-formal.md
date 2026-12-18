---
title: Fix mistranslations
group: Formalize & prove
output: edits
targets: subtree, sentence
---
# Fix mistranslations

Check whether formalizations (`sentence <ID> ≝ <term>`) and group proofs match the meaning of the natural-language text, and fix them if they do not.

1. For each formalized sentence, compare the text (read `[[ID]]` as the text it links to) with the term. Also read the text and formalization of other sentences used in the term.
2. Look for these mismatches: quantifiers (all / some) and their scope, the position of negation, conditions in the text that are missing or conditions added that are not in the text, “typically” turned into `→`, a sentence with exception (`∖`) children formalized as holding without exception (exclude the exceptions in the condition, or, if they cannot be listed, add `¬ abnormal% <its ID> x` as a condition), nouns and predicates mixed up (number of holes), the strength of the claim (“should”, “can”, “is”).
3. If there is a proof deriving the conclusion from a premise group, also check that the formalization is not so weak that it becomes trivial (whether it is reasonable as a relation between the texts).
4. If there is a mismatch, fix the term, taking the text as correct. Also fix proofs that stop going through because of the fix.
5. Outside the block, give a short table of the sentences checked: “matches / fixed (what was off) / cannot judge (why)”.
