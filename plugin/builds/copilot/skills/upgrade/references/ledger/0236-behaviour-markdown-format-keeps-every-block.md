---
id: "0236"
title: "markdown: MarkdownFormat.format no longer changes a document's blocks, and leaves a marker that cannot be respelled"
kind: behaviour
shows: behavioural
applies:
  "@effected/markdown": ">=0.47.0"
detect: ["(^|[^A-Za-z0-9_])MarkdownFormat[.]format(ToString)?([^A-Za-z0-9_]|$)", "(MarkdownFormattingOptions|FormatOptions)[^A-Za-z0-9_].*(headingStyle|bulletChar|emphasisChar|fenceChar|thematicBreakChar)"]
exclude: ["*.md"]
---

- `MarkdownFormat.format` and `formatToString` used to return text that parses to another document where a rewritten marker met its neighbours. The formatted text now parses to the same blocks with the same content. Documents without the shapes below format as before.
- `headingStyle: "setext"`: a `#` heading directly under a paragraph, list, quote, footnote or table was read as part of it. It now gets a blank line in front. A heading whose text would be raw HTML, a link definition or another block on a line of its own keeps its `#`.
- `headingStyle: "atx"`: a heading directly under a link definition, indented by a tab or starting outside its quote or list item, became a paragraph or left its container. It is now written at the container's own indentation. A heading whose text ends in a run of `#` stays setext, because the run would vanish.
- `bulletChar` and `thematicBreakChar`: `+ - -` became `- - -` and `- ***` became `- ---`, each one thematic break and no list. The bullet or the break that would complete such a line now keeps its character. With `frontmatter: true`, a break or an underline that would open or close a frontmatter block is no longer written.
- `emphasisChar`: emphasis keeps its marker where the new one would pair with another marker, as in `foo _*_`, and inside a `[label]` or `[label][]` reference, whose text is its label. `fenceChar`: a fenced block with no closing fence no longer has its last line rewritten.
- `headingStyle` together with `emphasisChar` made `formatToString` throw on overlapping edits for a heading that holds emphasis. The heading is now one edit with both changes.
- Do not expect every marker to have the requested character after formatting. A check that looks for the character itself should compare `formatToString(text)` with `text` instead. Drop code of your own that parsed the output to find a merged block.
- The patterns find every call. One that sets only `codeBlockStyle`, `dialect`, `frontmatter` or `bom` needs no change.
