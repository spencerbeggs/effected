---
type: Gotcha
title: pnpm warns that peerDependencyRules is deprecated on every workspace command, and one build test is skipped for it
description: "pnpm 12.28 prints a deprecation warning for the peerDependencyRules setting on stderr whenever it loads this workspace's config; the setting still applies, and the skipped test in __test__/test-builds.test.ts is right and waits on issue 1633."
status: draft
resource: ../../pnpm-workspace.yaml
stale_after: "2027-01-08T00:00:00Z"
tags:
  - deps
  - dx
  - compat
sources:
  - id: test-builds
    resource: ../../__test__/test-builds.test.ts
  - id: issue-1633
    resource: https://github.com/spencerbeggs/effected/issues/1633
generated:
  by: "okfit/claude-code"
  at: 2026-12-09T06:56:46Z
x-okfit-integrity:
  generated:
    body: 9d953dc373a1658c
---

# pnpm warns that peerDependencyRules is deprecated on every workspace command, and one build test is skipped for it

Observed on 2026-12-08 with pnpm 12.28. This is a transient state: delete
this concept when issue 1633 closes.

## What a reader sees

A pnpm command that loads the workspace's config (`pnpm exec`, a script run
through pnpm, `pnpm vitest`) prints one line on stderr before its own output:

```text
[WARN] The following settings in pnpm-workspace.yaml are deprecated and pnpm 13 will not read them: "peerDependencyRules" (use "overrides" with ":peer").
```

`pnpm --version` does not print it. And one test is skipped:
`__test__/test-builds.test.ts`, "prints nothing, and leaves a report only
when the command fails".[^test-builds]

## What they wrongly conclude

That the install or the workspace file is broken, that the setting is a
leftover to delete or to rewrite as an `overrides` entry by hand, or that the
skipped test is dead.

## What is actually true

- The setting still applies under pnpm 12. It is the one `allowedVersions`
  rule [`pnpm-plugin-effected`](../modules/pnpm-plugin-effected.md) serves
  (`tsdown>typescript`), and `pnpm:export` writes it into the root
  `pnpm-workspace.yaml`. Never hand-edit it there: the next export rewrites
  it, and only the owner runs `pnpm:export`.
- The warning changes no command's result. It is noise on stderr, so it
  breaks only what asserts an empty stderr.
- That is the skipped test. It runs the pre-test build through `pnpm exec`
  and asserts the run prints nothing; the assertion is right, and the run is
  no longer silent. Do not loosen it. Unskip it when the setting is gone.
- The replacement the warning names is not equivalent. An `overrides` entry
  with a `:peer` selector rewrites the declared peer range instead of
  silencing the report, and the plugin authors no `overrides` of its own
  today, so moving the rule is a decision, tracked with the rest in issue
  1633.[^issue-1633]

[^test-builds]: `__test__/test-builds.test.ts` — the `it.skip` and the
    comment above it.
[^issue-1633]: <https://github.com/spencerbeggs/effected/issues/1633>
