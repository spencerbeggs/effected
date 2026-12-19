---
"@effected/markdown": minor
---

## Features

### `MarkdownOutline`

`MarkdownOutline.of(document)` describes a document's structure: the tree of sections, what each one's own content holds (a numbered list, a table, a code fence, a link, or nothing), and the source range of each.

```ts
const outline = MarkdownOutline.of(document);
outline.sections[0]?.children[0]?.content.orderedList;
outline.insertSection({ heading: "Trigger", depth: 2, at: { before: "steps" } }); // Result<MarkdownEdit, OutlineInsertionError>
```

* `outline.shape` is the outline without ranges and counts. Two shapes are equal under `Equal.equals` unless the structure changed, so a caller can skip work after a prose edit.
* `outline.insertSection` gives the edit for a missing section, at a place where no existing section changes its parent, or an `OutlineInsertionError` whose `reason` says why there is none.

### `MarkdownDocument.plainText`

The plain text of inline content, by the same rule as `DocumentHeading.text`.

### `MarkdownProse`

`MarkdownProse.of(document, { skip, names })` reads a document as plain-text paragraphs and English sentences, for style and readability checks. Each has its source range, and code, HTML and frontmatter are left out.

```ts
const prose = MarkdownProse.of(document, { skip: ["inlineCode"] });
for (const paragraph of prose.paragraphs) {
  const offset = paragraph.text.indexOf("utilize");
  if (offset !== -1) paragraph.sourceRange({ offset, length: 7 }); // where it sits in the source
}
```

* The range stays exact across links, emphasis, escapes, character references and block quote prefixes.
* `names` says which lower-case words may open a sentence: a list such as `["npm"]`, or a function.
* `paragraph.codeSpans` gives the places in the text that are code, so one view serves a rule that counts code and a rule that ignores it.
* `paragraph.words()` gives each word's place in the text, with a code span as one word.
* `paragraph.isVerbatim(span)` says whether a fix may replace a match: `false` when markup, an escape or a line ending lies inside it, or when a link depends on its text.

### `MarkdownDocument.headingSlugs`

The slugs are computed once for a document instead of on every read.

## Bug Fixes

* An unclosed code fence in a text that ends with a bare `\r` no longer gets an extra blank line in its value.
* A paragraph that follows a link definition and opens with a line of `=` now starts at that line. Its position used to start one character early, at the line ending before it.
