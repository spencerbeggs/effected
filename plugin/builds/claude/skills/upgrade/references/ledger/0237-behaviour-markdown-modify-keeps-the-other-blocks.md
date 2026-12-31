---
id: "0237"
title: "markdown: MarkdownFormat.modify sets a replacement apart from its neighbours, or refuses it"
kind: behaviour
shows: behavioural
applies:
  "@effected/markdown": ">=0.47.0"
detect: ["(^|[^A-Za-z0-9_])MarkdownFormat[.]modify(ToString)?([^A-Za-z0-9_]|$)", "[\"']UnsupportedTarget[\"']"]
exclude: ["*.md"]
---

- `MarkdownFormat.modify` and `modifyToString` used to write the replacement in the target's exact place whatever stood beside it. Replacing the heading of `# A` over `text` with a paragraph gave one merged paragraph. Under a link definition, a list that starts at 2, indented code or raw HTML became a paragraph.
- The edit now keeps every other block. Where the replacement would run into a neighbour, it adds a blank line, drops the target's own indentation, or writes the replacement in another spelling: another bullet or list delimiter, another thematic break character, a fence for indented code, an escaped pipe in a table cell. The edit can therefore start before the target or end after it. Do not assume that `offset` and `length` are the target's.
- Where no such text exists the call fails with `MarkdownModificationError` and `code: "UnsupportedTarget"`. It used to succeed with a damaged document. The cases are a list above indented code, which any list takes in; a block that would make a tight list loose; text removed so that the line below it becomes another block; and raw HTML as the only text of a paragraph, because that is an HTML block. For the last one, replace the paragraph and not its text.
- Handle that failure where you call `modify` on text you do not control. Code that treated `UnsupportedTarget` as a wrong target kind gets it for these cases too.
- Two replacements computed from one document and applied together are not checked against each other. Apply the first, parse the result, and find the second node again.
- Every other replacement gives the same edit as before. Update an expected string in a test only where the old one had merged two blocks.
