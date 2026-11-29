---
id: "0037"
title: "@effected/markdown: the parse and format family takes bom: \"skip\", with offsets relative to the source as passed"
kind: adopt
shows: none
applies:
  "@effected/markdown": ">=0.33.0"
detect: ["[Ff][Ee][Ff][Ff]", "MarkdownDocument\\.parse"]
closes: ["#1456"]
changesets: ["markdown-parse-bom-option"]
---

`MarkdownParseOptions` and `MarkdownFormattingOptions` take `bom: "keep" | "skip"`, the option `FrontmatterSource.split` already had (see 0027). Under `"skip"`, `MarkdownDocument.parseResult`, `parse`, the `Markdown` siblings and `MarkdownFormat.format` step over one leading U+FEFF, parse the rest as if the mark were absent, and keep every offset and position relative to the source as passed. The mark belongs to no node, so an edit computed from the tree never removes it, and the document records `bom: true` or `false`. The default stays `"keep"`.

Find code that strips a BOM before parsing and shifts offsets back afterwards (or re-prepends the mark), and pass `bom: "skip"` instead, reading the file with `AtomicFile.readText` (see 0031) so the mark is still in the text. `@effected/yaml` needs no option: `YamlDocument` always steps over a leading BOM, as YAML requires, and its offsets already count the mark.
