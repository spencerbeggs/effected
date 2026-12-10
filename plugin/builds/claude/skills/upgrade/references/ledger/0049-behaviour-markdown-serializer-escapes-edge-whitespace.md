---
id: "0049"
title: "markdown: the serializer writes character references for carriage returns, block-ending newlines and stripped edge whitespace"
kind: behaviour
shows: behavioural
applies:
  "@effected/markdown": ">=0.39.0"
  "@effected/changesets": ">=0.18.0"
detect: ["Markdown\\.stringify(Result)?\\(", "@effected/markdown/stringify"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["gentle-text-keeps-edge-whitespace", "breaking-floor-effected-changesets"]
closes: [1646]
---

`@effected/markdown`'s serializer (`Markdown.stringify`, `stringifyResult` and the `@effected/markdown/stringify` entry point) now escapes text that used to change when the output was parsed again:

- a carriage return, in any container, becomes `&#13;`;
- a newline that follows a space or ends a run of text (and so would end the block) becomes `&#10;`;
- a leading or trailing space or tab the parser strips, at the end of a block, in ATX heading content and in a table cell, becomes a character reference.

Only trees that did not round-trip before serialize to different bytes; text without these characters is written exactly as before. Other whitespace the parser trims at a text node's edge (a no-break space, `U+3000`, `U+FEFF`, a vertical tab, a form feed) still does not round-trip.

Nothing fails to compile. Check each match: a snapshot or a byte-for-byte assertion over serialized Markdown whose text holds a `\r`, a trailing space or tab, or a heading or table cell with edge whitespace now sees the references. Update the expectation, and remove any pre-trimming or `\r` stripping that was there only to keep a round-trip stable.

`@effected/changesets` peers `@effected/markdown` and takes a release that requires this one (and `@effected/npm` 0.39.0); move them in the same install. Check the serializer's TSDoc in the installed `.d.ts`.
