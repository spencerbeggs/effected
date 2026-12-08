---
id: "0014"
title: "workspaces/testing: SourceBoundary refuses a dead forbidTokens entry and folds relative specifiers"
kind: breaking
shows: behavioural
applies:
  "@effected/workspaces": ">=0.52.0"
detect: ["forbidTokens", "forbidImports", "SourceScan", "OffenceRule"]
exclude: ["*.md"]
changesets: ["workspaces-source-boundary-imports"]
closes: [1604]
---

Three changes to `SourceBoundary` in `@effected/workspaces/testing` can turn a boundary test red after the upgrade:

- **A `{ forbidTokens }` entry that can never match is refused.** Such an entry is empty, or holds a quote, a backtick, `//` or `/*`. Tokens are never matched inside strings, comments, template text or regexes, so this entry checked nothing. `check` now throws a `BoundaryRuleError`, and `scan` fails with it before reading a file. Remove the entry. For a module specifier, use `{ forbidImports }`.
- **A relative specifier is folded before it is matched.** Its `.` and `..` segments are folded for both `forbidImports` and the new `allowImports`, so `./../x` is matched as `../x`. A rule that relied on the unfolded text can report new offences or stop reporting one. Re-run the boundary tests and read every changed offence.
- **`SourceScan` gains a required `roots` field and an `emptyRoots` getter, and `OffenceRule` gains `"allowImports"`.** Code that builds a `SourceScan` by hand or switches exhaustively on `OffenceRule` fails to compile until it handles them.

New in the same release, and worth adopting where your tests hand-roll it: `{ allowImports }`, an allowlist that reports every import matching no entry; `forms`, which narrows either import rule to static, dynamic or `require` imports; and `ScanOptions.roots`. Check each against the installed `.d.ts`.
