---
"@effected/markdown": minor
---

## Bug Fixes

* The serializer writes character references where plain text did not survive a parse: a carriage return becomes `&#13;`, a newline that follows a space or ends a run of text becomes `&#10;`, and the leading or trailing space or tab that the parser strips (at the end of a block, in ATX heading content and in a table cell) becomes a reference. Text with these characters now stringifies to Markdown that parses back to the same tree.
* Only trees that did not round-trip before change bytes. Text without these characters serializes exactly as it did.
* Other whitespace the parser trims at the edges of a text node, such as a no-break space, `U+3000`, `U+FEFF`, a vertical tab or a form feed, still does not round-trip.
