---
id: "0045"
title: "Doc.diff and Doc.diffText write invisible characters and odd spaces as <U+XXXX> markers"
kind: breaking
shows: behavioural
applies:
  "@effected/cli-kit": ">=0.39.0"
detect:
  - "Doc\\.diff(Text)?\\("
  - "_tag: ?[\"']Diff(Text)?[\"']"
changesets: ["cli-kit-invisible-text-multiselect"]
---

A rendered `Doc.diff` or `Doc.diffText` used to draw an invisible, bidi-control or TAG character as given. It now writes each one as an ASCII marker, `<U+202E>`, and by default does the same for a space that is not U+0020 but draws like one (U+00A0, U+3000, the typographic spaces), so a line that differs only in such a character reads differently from the line it replaced.

- **Do not clean the text before handing it to a diff.** A caller that strips or sanitises both sides first hides the very change the markers show. Pass the text as read.
- A test that asserts a rendered diff over text holding one of these characters must expect the markers.
- To get the prose treatment in a diff, pass `{ invisible: "remove" }` in the diff's options: the characters are removed and a no-break space is kept as written. `{ invisible: "keep" }` draws them as given, for text the program vouches for. The render context's `invisible` sets the same for every node that does not choose.
- Escape sequences are still removed whole. `{ escapes: "reveal" }` writes their control characters as markers instead, for a view that must show an added colour change or hyperlink.
- A hand-built `{ _tag: "Diff" }` or `{ _tag: "DiffText" }` node gets the new default too.

Check the options against the installed package's `.d.ts`.
