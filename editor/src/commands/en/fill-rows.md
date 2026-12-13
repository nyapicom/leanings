---
title: Fill in rows (draft)
output: edits
edits: text
targets: sentence, subtree
---
# Fill in rows (draft)

Write the text of the target rows (sentences) from the surrounding context, as a draft for the writer to revise.

1. For each target sentence, read its place in the document: its parent (which sentence it is a premise, example, support or other child of), siblings, children, sentences connected by links (`[[ID]]`), and the subject of the whole document.
2. Write the text of sentences whose text is empty or unfinished (only a heading, only a word, a memo like “X goes here”, a sentence cut off midway). Do not change finished sentences.
3. Make the content fit its place:
   - A premise (in a `⇐` group): a sentence filling what the other premises of the group lack to derive the parent.
   - An example (`∋`): a concrete instance of the parent concept.
   - A support (`+`): what could serve as a fact, observation or source backing the parent.
   - A counterexample (`-`): what could serve as a counterexample or reason against the parent.
   - An exception (`∖`): an exception where the parent does not apply, or what is outside its scope.
   - An other child (`•`): an explanation, note or point about the parent. If it has children, a sentence summing them up.
4. For unfinished sentences, keep the writer's words and intent (the words and phrasing of the memo) when making them into a sentence.
5. Write one claim per row, briefly, in the same language, style and granularity as the document. You may use `[[ID]]` to refer to other sentences.
6. Do not invent uncertain facts, numbers or sources. Where they are needed, leave a place for the writer to fill, like “(to check: …)”.
7. Outside the block, briefly say for each sentence what you had in mind (especially interpretations you hesitated over).
