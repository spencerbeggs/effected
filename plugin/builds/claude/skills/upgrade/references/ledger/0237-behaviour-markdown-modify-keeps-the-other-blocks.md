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
- Where no such text exists the call fails with `MarkdownModificationError` and `code: "UnsupportedTarget"`. It used to succeed with a damaged document. A block is refused where every way to write it changes another block: nothing in place of the only block between two lists with the same marker or two pieces of indented code, because the two join; a list of several lines, or one below another list, above indented code; a second block in a tight list item, which makes the list loose; anything in place of a definition when the line below it is text only because of it. A block is judged by its text and not by its node type: a paragraph that starts with a `<div>` or a comment is still written, and is read as an HTML block. Check its first child when it can hold raw HTML.
- A phrasing replacement is refused where the block around it becomes another kind of block or loses text: a comment or a `<div>` at the start of a paragraph, whatever text follows it; another tag alone on its line; the only text of a paragraph or heading removed above a line that then means something else. For removed text, replace the paragraph or heading and not its text. To write an HTML block, replace the block with an `Html` node.
- Inline code or raw HTML that holds `\|` is refused in a table cell and directly above a table, because the table takes the backslash. It used to be written and to read back without it. In a cell, a pipe behind an even number of backslashes can be written.
- `detail` names the block that would change and how. Do not match on its text.
- Handle that failure where you call `modify` on text you do not control, above all where you remove blocks. Code that treated `UnsupportedTarget` as a wrong target kind gets it for these cases too.
- Two replacements computed from one document and applied together are not checked against each other. Apply the first, parse the result, and find the second node again.
- Replacing a phrasing node that ends its line, such as a hard break or the text in front of markup on the next line, now also takes the quote markers and indentation of that next line, which would otherwise become text in the middle of a line. `n` in place of the break of `a`, two spaces, a line ending and an indented `b` gives `anb`. It used to give `an   b`, with the indentation kept. This changes edits that damaged nothing.
- Apart from that, an expected string in a test changes only where the old one had changed another block or the replacement itself. Indented code in place of a `# C` that stands two columns in is an example of the second: it starts with four spaces and not six, because the other two became part of the code.
