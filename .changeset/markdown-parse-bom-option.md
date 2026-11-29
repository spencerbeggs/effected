---
"@effected/markdown": minor
---

## Features

`MarkdownParseOptions` and `MarkdownFormattingOptions` accept `bom: "keep" | "skip"`. The default, `"keep"`, treats a leading byte order mark as an ordinary character, as before. `"skip"` steps over one leading mark, so a file read from disk parses and formats like its markless twin, including frontmatter capture and headings on the first line.

Offsets and positions stay relative to the source as passed, mark included, and no formatting edit covers the mark. A parsed `MarkdownDocument` records the result in its new `bom` field.

```ts
const result = MarkdownDocument.parseResult("﻿# Title\n", { bom: "skip" });
```
