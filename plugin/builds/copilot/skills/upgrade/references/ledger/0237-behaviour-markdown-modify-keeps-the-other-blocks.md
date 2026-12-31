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
- The edit now keeps every other block. Where the replacement would run into a neighbour, it adds a blank line, changes the indentation, or writes the replacement in another spelling: another bullet or list delimiter, another thematic break character, a fence for indented code, an escaped pipe in a table cell. The edit can therefore start before the target or end after it. Do not assume that `offset` and `length` are the target's.
- Where no such text exists the call fails with `MarkdownModificationError` and `code: "UnsupportedTarget"`. It used to succeed with a damaged document. A block is refused where every way to write it changes another block: nothing in place of the only block between two lists with the same marker or two pieces of indented code, because the two join; a list of several lines, or one below another list, above indented code; a second block in a tight list item, which makes the list loose; anything in place of a definition when the line below it is text only because of it.
- A phrasing replacement is refused where the block around it becomes another kind of block or loses text: a comment or a `<div>` at the start of a paragraph, whatever text follows it; another tag alone on its line; the only text of a paragraph or heading removed above a line that then means something else. Replace the paragraph or heading and not its text.
- `detail` names the block that would change and how. Do not match on its text.
- Handle that failure where you call `modify` on text you do not control, above all where you remove blocks. Code that treated `UnsupportedTarget` as a wrong target kind gets it for these cases too.
- Two replacements computed from one document and applied together are not checked against each other. Apply the first, parse the result, and find the second node again.
- An expected string in a test changes only where the old one had changed another block or the replacement itself. Indented code in place of a `# C` that stands two columns in is an example of the second: it starts with four spaces and not six, because the other two became part of the code. Every other replacement gives the same edit as before.
