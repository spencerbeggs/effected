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
- No compiler error marks this. Find every place that matches, greps or asserts on the message text of a `PublishError`, and branch on `error.kind`, `error.exitCode` or `error.output` in its place. What the tool printed is still on `output`, except when a signal ended it: read `error.cause` then.
- That text is not redacted. It holds what npm printed as npm wrote it, and `publishWithProvenance` replaces only its own credential. Wherever this repository prints it in CI, check that every secret the publish could see is masked, because any other one lands in the run log.
- To print a combined text for a person, call `error.messageWithOutput()` and write it through `Console`. It holds the last 2000 characters, where the old message held all of them: read `output` for the whole. Do not pass either to `Effect.log*` or record it on a span: that is the leak this change closes.
- A test that asserted the output inside `message` now fails. Assert on `output`.
