---
type: Gotcha
title: MarkdownFormat edits can merge a block into its neighbour
description: MarkdownFormat.format with headingStyle and MarkdownFormat.modify return text that looks edited and re-parses to different blocks, because neither looks at the blocks around what it rewrites.
status: draft
stale_after: 2027-03-31T00:00:00Z
resource: ../../packages/markdown/src/MarkdownFormat.ts
tags:
  - dx
sources:
  - id: format
    resource: ../../packages/markdown/src/MarkdownFormat.ts
generated:
  by: okfit/claude-code
  at: 2026-12-31T07:02:25Z
x-okfit-integrity:
  generated:
    body: 8444512ca44b33c1
---

# MarkdownFormat edits can merge a block into its neighbour

Both entry points succeed and return text that looks like the edit that was asked for. Neither looks at the blocks beside what it rewrites, so the text can re-parse to other blocks than the input's.[^format]

## `format` with `headingStyle`

`MarkdownFormat.formatToString(text, undefined, { headingStyle })`:

| `headingStyle` | Input | Output | Blocks before | Blocks after |
| --- | --- | --- | --- | --- |
| `"setext"` | `"text\n# B\n"` | `"text\nB\n===\n"` | paragraph, heading | one heading |
| `"atx"` | `"[foo]: /u\n\tB\n===\n"` | `"[foo]: /u\n\t# B\n"` | definition, heading | definition, paragraph |

In the first the paragraph becomes part of the heading. In the second the `#` line is indented by a tab under a definition, so it continues a paragraph and the heading is gone.

## `modify`

`modify` and `modifyToString` say in their TSDoc that a modified document re-parses cleanly by construction. That holds for the replacement rendered alone, not for where it lands. Replacing the heading of `"# A\ntext\n"` with a paragraph node holding `n` gives `"n\ntext\n"`, which is one paragraph. With a blank line in the input, `"# A\n\ntext\n"`, the result keeps two.

## What to do

A caller that depends on the block structure parses the output and compares its blocks with the input's before writing it. Fixing it is open work: `format` would skip a heading conversion that a neighbour would absorb, as its `codeBlockStyle` conversion already skips on hazard, and `modify` would separate the replacement from its neighbours or refuse. `MarkdownOutline.insertSectionResult` does look at what follows ([the module](../modules/markdown.md)).

[^format]: `packages/markdown/src/MarkdownFormat.ts`: `format`, `modify`.
