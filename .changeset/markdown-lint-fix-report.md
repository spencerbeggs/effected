---
"@effected/markdown-lint": minor
---

## Features

### `MarkdownLint.fixReport`

`MarkdownLint.fixReport(source, findings, options?)` applies the same fixes as `applyFixes`, but withholds each fix that would change the document's content: its front matter, its words and the kind of text they are in, or its link and image destinations. It returns `{ text, withheld }`, where each withheld entry holds the finding and a reason, `"content-change"` or `"unverified"`.

```ts
import { MarkdownLint } from "@effected/markdown-lint";
import type { LintDiagnostic } from "@effected/markdown-lint";

const fix = (source: string, findings: ReadonlyArray<LintDiagnostic>) => {
  const { text, withheld } = MarkdownLint.fixReport(source, findings);
  return { text, skipped: withheld.map(({ reason }) => reason) };
};
```

The new types are `MarkdownLintFixOptions`, `MarkdownLintFixReport`, `MarkdownLintWithheldFix` and `MarkdownLintWithheldReason`. `applyFixes` is unchanged.
