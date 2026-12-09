---
id: "0037"
title: "github-actions: ActionLogger.command logs a line over 1 MiB in pieces instead of dying"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["ActionLogger\\.command|logger\\.command\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives"]
closes: [1634]
---

`ActionLogger.command` in `@effected/github-actions` no longer ends the run with a defect when a child writes one line longer than a string can hold. A line longer than 1 MiB (1,048,576 UTF-16 code units) is logged as several detail lines: the first holds its first 1 MiB, and each later one starts with `↪` (U+21AA) and a space. Every piece is neutralized as a line of its own.

Check each match:

- **Code that guarded against that defect** (a catch-all around the call, a pre-filter of the child's output). Delete it.
- **A test that asserts the step log line by line** for a child that writes very long lines. Expect the pieces.

The collected `stdout` and `stderr` are not cut, and a collecting call still fails `CommandOutputLimitError` when a whole stream outgrows a string. With `collect: false`, the memory one stream holds is bounded by the 1 MiB line limit. Check against the installed `.d.ts` TSDoc.
