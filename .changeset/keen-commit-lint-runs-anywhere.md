---
"@effected/git": minor
---

## Features

### `@effected/git/commit`, commit-message linting with no IO

A new subpath for validating a commit message in a hook, a CLI or a Cloudflare Worker. It reaches `effect` and `@effected/source` and no `node:` module, so it loads on workerd.

* `CommitMessage.parse` cleans a raw message the way `git commit` does (comments, the scissors cut, blank lines), then reads a Conventional Commits header, a body and git's trailer block, keeping raw line numbers
* `CommitRules.run` runs a ruleset of plain `CommitRule` values over a message or raw text and returns a `CommitReport`
* `CommitRules.conventional()` ports `@commitlint/config-conventional`'s rules at its severities, with an opt-in `signed-off-by` rule through `{ signedOffBy: true }`. `CommitRules.configure` re-grades or drops a rule by name
* `CommitReport.format()` renders findings as plain text, or with colour through `CommitReport.ansi`. Findings quote an untrusted message, so control and bidirectional characters are written as escapes

```ts
import { CommitRules } from "@effected/git/commit";

const report = CommitRules.run(
	CommitRules.conventional({ signedOffBy: true }),
	"feat: add a thing\n\nSigned-off-by: Ada <ada@example.com>\n",
);
report.valid; // true
console.log(report.format());
```
