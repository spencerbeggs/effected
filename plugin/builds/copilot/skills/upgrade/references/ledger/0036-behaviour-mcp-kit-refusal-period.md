---
id: "0036"
title: "@effected/mcp-kit: a refusal reason without terminal punctuation now ends with a period before the remediation"
kind: behaviour
shows: behavioural
applies:
  "@effected/mcp-kit": ">=0.16.0"
detect: ["ToolRefusal\\.refuse", "ToolFailure\\.message"]
closes: ["#1456"]
changesets: ["mcp-kit-refusal-period", "breaking-floor-effected-mcp-kit"]
---

`ToolFailure.message`, which builds every `ToolRefusal.refuse` message, now ends each part that another part follows as a sentence. A part that already ends in `.`, `!`, `?` or `…` (closing quotes or brackets after the mark count) is joined with one space; any other part gains a `.`, and a trailing `:`, `;` or `,` becomes the period. The last part is never punctuated. `"already written: a, b"` plus a remediation now reads `already written: a, b. Fix the cause…` where it used to run together.

- Remove code that trims a reason and appends its own period before calling `ToolRefusal.refuse`; it is now redundant.
- Update tests that pin a refusal's exact text: a reason without a period gains one.
