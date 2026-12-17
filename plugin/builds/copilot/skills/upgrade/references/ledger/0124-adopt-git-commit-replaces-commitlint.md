---
id: "0124"
title: "git: @effected/git/commit parses and lints commit messages in process, replacing commitlint and its child process"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.49.0"
detect: ["@commitlint/"]
exclude: ["*.md", "**/dist/**", "dist/**", "pnpm-lock.yaml"]
changesets: ["keen-commit-lint-runs-anywhere", "effected-git-deps"]
---

`@effected/git/commit` is a subpath that parses a commit message and runs rules over it with no IO and no `node:` import, so it runs in a hook, a CLI or a Cloudflare Worker. Nothing breaks if you keep commitlint.

- **Where a project runs commitlint** (a `commit-msg` hook, a CLI spawning `commitlint --edit`, a config on `@commitlint/config-conventional`), consider `CommitRules.run(CommitRules.conventional(options), rawMessage)`. Its defaults port config-conventional's rules at their severities; `signedOffBy` is opt-in. `CommitRules.configure` re-grades or drops a rule by name, and `CommitReport.format()` renders plain text (`{ paint: CommitReport.ansi }` for a terminal).
- **Port a custom commitlint rule** to a `CommitRule` value: `{ name, severity, check }`, where `check` reads the parsed `CommitMessage` and returns or yields `{ message, line?, suggestion? }`.
- **Comment lines are stripped** the way `git commit` strips them, so a `#` markdown heading never reaches a rule. Parse with `CommitMessage.parse(text, { commentPrefix: "" })` and pass the result to `run` to see them.
- **Not ported**: `subject-case`, `type-case`, `header-trim`, and commitlint's default ignores of merge, revert, `fixup!` and `squash!` headers. Write a rule for any you rely on.

Check each shape against the installed `.d.ts`.
