---
type: Limitation
title: Non-ASCII whitespace at a text node's edge does not round-trip through stringify
description: "The serializer escapes the edge space and tab the parser strips, but a text node that begins or ends with another whitespace character JavaScript's trim removes (a no-break space, U+3000, U+FEFF, a vertical tab, a form feed) is trimmed on the re-parse."
status: draft
x-okfit-bounds: ../modules/markdown.md
tags:
  - architecture
sources:
  - id: stringify-source
    resource: ../../packages/markdown/src/internal/stringify.ts
  - id: roundtrip-test
    resource: ../../packages/markdown/__test__/stringify-text-roundtrip.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-10T06:41:09Z
x-okfit-integrity:
  generated:
    body: 3adf5c62d70a9e1d
---

# Non-ASCII whitespace at a text node's edge does not round-trip through stringify

## Condition and symptom

A text node whose value begins or ends, at a place the parser strips, with a
whitespace character other than a space or tab: a no-break space (U+00A0),
U+3000, U+FEFF, a vertical tab or a form feed. The places are the end of a
block, the start of an ATX heading's content, and a table cell's edges. The
serializer writes the character as it is, and the re-parse removes it, so
`a` followed by a no-break space comes back as `a`. The stringify succeeds and
returns no error.[^stringify-source]

## Why this is acceptable, and the fix

A space or tab at those edges is escaped as a numeric reference, and a carriage
return and a newline after a space are escaped too, which are the cases that
occur in text a program holds: the suite pins them by value, not by
bytes.[^roundtrip-test] The parser strips with JavaScript's `trim`, whose set
is wider than space and tab, and the escaper covers the two the parser's own
grammar names. Widening it means a numeric reference for each character in
that set at an edge, and the same question for the table-cell and heading
trims, which are separate call sites in the parser. A caller that needs the
whole set today does what `@effected/github-actions`' `GitHubMarkdown.text`
does: it writes the edge characters as references itself.

[^stringify-source]: `packages/markdown/src/internal/stringify.ts`
[^roundtrip-test]: `packages/markdown/__test__/stringify-text-roundtrip.test.ts`
