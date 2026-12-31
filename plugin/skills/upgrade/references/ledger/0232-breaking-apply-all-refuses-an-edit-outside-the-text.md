---
id: "0232"
title: "jsonc, toml, yaml, markdown: applyAll throws on an edit outside the text, and a lint rule's fix outside it is refused"
kind: breaking
shows: behavioural
applies:
  "@effected/source": ">=0.7.0"
  "@effected/jsonc": ">=0.29.0"
  "@effected/toml": ">=0.27.0"
  "@effected/yaml": ">=0.37.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
detect: ["(^|[^A-Za-z0-9_])(JsoncEdit|TomlEdit|YamlEdit|MarkdownEdit)[.]applyAll([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(LintRule[.]make[(]|new[[:space:]]+LintRule[(])", "(^|[^A-Za-z0-9_])YamlLint([.]Rule|[.]Diagnostic)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `JsoncEdit.applyAll`, `TomlEdit.applyAll`, `YamlEdit.applyAll` and `MarkdownEdit.applyAll` now throw on an edit that does not lie inside the text. An edit lies inside it when `offset` and `length` are integers of zero or more and `offset + length` is no more than `text.length`, so an insertion at the end of the text is still applied. Each call used to return a string.
- The throw is a plain `Error`, as for overlapping edits, with the message `<Edit>.applyAll received an edit outside the text at offset <offset> with length <length>; the text has length <length of the text>`. It names the first such edit in the order given, and it comes before the overlap check.
- The strings the old calls returned were not dependable, and they differed between packages:

| Call | Returned before |
| --- | --- |
| `"abc"`, one edit at offset `-1`, length `0`, content `"X"` | `"Xabc"` from jsonc, `"abXc"` from toml, yaml and markdown |
| `"ab"`, edits at offsets `5` and `3`, length `0`, content `"X"` and `"Y"` | `"abXY"` from markdown, `"abYX"` from jsonc, toml and yaml |

- The usual cause is an edit computed against an older version of the text: the text was changed, or written back, between `format`, `modify` or a lint run and `applyAll`. Read each hit and check that the text passed to `applyAll` is the one the edits were computed from. Edits you build yourself need the same check. A call that does both is correct as it stands.
- A custom lint rule's fix that reaches outside the text is refused and reported, and the other fixes of the run still apply. Check the offsets each rule of your own computes: `SourceEdit.isInside(text, edit)` from `@effected/source/SourceEdit` answers whether one lies inside the text; add `@effected/source` to your own dependencies to import it. `YamlLint.fixResult` and `YamlLint.fixReportResult` never apply it, and the report lists it as `"value-change"`; before, a fix past the end was appended to the text, and one at offset `-1` was listed as `"overlap"`. `MarkdownLint.applyFixes` ignores it and `MarkdownLint.fixReport` lists it as `"content-change"`; before, `applyFixes` always applied a fix past the end, `fixReport` applied it unless it changed words, and a negative, fractional or `NaN` offset threw from `MarkdownLint.lint`. A finding with such a fix has an `edit` and no `fixInfo`.
- The second and third patterns find rule authors. The third also matches code that only reads `YamlLint.Diagnostic`: leave such a hit.
- No compiler error marks this. Run the tests that reach each hit.
- No pattern finds `applyAll` imported by name or called through an alias.
