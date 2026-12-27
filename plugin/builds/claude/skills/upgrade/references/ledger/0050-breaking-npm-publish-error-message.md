---
id: "0050"
title: "npm: PublishError.message no longer holds the command's output"
kind: breaking
shows: behavioural
applies:
  "@effected/npm": ">=0.42.0"
detect: ["PublishError", "PackagePublish"]
exclude: ["*.md"]
closes: ["#1837"]
changesets: ["npm-publish-error-message", "breaking-floor-effected-lockfiles", "breaking-floor-effected-pnpm"]
---

- `PublishError.message` from `@effected/npm` now says what failed and with what exit status, and nothing else. It used to end with `:` and the tail of npm's or pnpm's output. For the `registry-override` and `pnpm-version` kinds it no longer names the `publishConfig` key or the version pnpm printed.
- No compiler error marks this. Find every place that matches, greps or asserts on the message text of a `PublishError`, and branch on `error.kind`, `error.exitCode` or `error.output` in its place. The output is still on `output`, already redacted.
- To print the old combined text for a person, call `error.messageWithOutput()` and write it through `Console`. Do not pass it to `Effect.log*` or record it on a span: that is the leak this change closes.
- A test that asserted the output inside `message` now fails. Assert on `output`.
