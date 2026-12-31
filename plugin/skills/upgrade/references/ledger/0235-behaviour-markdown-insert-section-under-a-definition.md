---
id: "0235"
title: "markdown: insertSectionResult no longer breaks a setext heading that sits directly under a link definition, and InsertionReason gains a member"
kind: behaviour
shows: behavioural
applies:
  "@effected/markdown": ">=0.47.0"
detect: ["[.]insertSection(Result)?([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(OutlineInsertionReason|InsertionReason|takes-over-section|unclosed-html-block)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `insertSectionResult` of an outline (`insertSection` before entry `0233`) used to damage one kind of document. In `[foo]: /url`, then a line with a tab and `Setup`, then `===`, with no blank line between them, the last two lines are a heading. A section inserted before that heading turned `Setup` into indented code, and the heading was gone. The same happened with a first line such as `2. Setup`, `<a>` or `*`, which became a list or raw HTML.
- A heading with an indented first line now survives. The edit goes behind the indentation, so the heading's line loses its indentation and nothing else changes.
- For a first line that would open any other block after a blank line there is no place before the heading: a list, raw HTML, or, behind four or more spaces, a block quote, a fence, a thematic break, a `#` heading or a footnote definition. The dialect the document was parsed with decides. The call then fails with an `OutlineInsertionError` whose `reason` is the new `"continues-definition"`. It used to succeed with the damaged text. Give that document a blank line and a `#` heading, or insert somewhere else.
- `InsertionReason` has a fourth member. The compiler reports a `Record` keyed by it or an exhaustive `switch` over `error.reason` that lacks it. A `switch` with a default needs a look.
- Every other insertion gives the same edit as before, also one before a heading that a blank line parts from the definition. Update an expected string in a test only if its document has this shape.
- The first pattern finds every method of that name, so leave a hit that is not this package's.
