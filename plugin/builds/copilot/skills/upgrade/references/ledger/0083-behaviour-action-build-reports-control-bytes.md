---
id: "0083"
title: "bundler: effected action build warns BUNDLE_CONTROL_BYTES on a raw control byte in a bundle, which fails a strict (CI) build"
kind: behaviour
shows: behavioural
applies:
  "@effected/bundler": ">=0.13.0"
  "@effected/cli": ">=0.38.6"
  "@effected/plugin": ">=0.10.3"
detect: ["effected action build", "^\\[action(\\.|\\])"]
exclude: ["*.md"]
changesets: ["action-build-reports-control-bytes"]
---

`effected action build` (and the `action_build` MCP tool) now reads each bundle it writes and reports a raw C0 control byte other than tab, newline and CR, or a DEL, as the warning `BUNDLE_CONTROL_BYTES`. The warning names the bundle file, the byte offset, line and column of each of the first ten such bytes, and the text around the first three with each control shown as an escape. A NUL makes git treat a committed `dist` as binary and hide its diff. Like the bundle size check it is a warning, but strict mode, which CI turns on, fails the build on it as on every warning.

After the upgrade, build each action locally and read the warnings:

- **A control byte from your own source** comes from an escape (`\0`, `\x1b`, `\x7f`) in a string or template literal, which rolldown can write raw. Build the character at run time with `String.fromCodePoint(...)` instead. The kit's own packages build theirs at run time from this release, so a hit that points into an `@effected/*` package older than this release goes away when you upgrade that package.
- **A control byte from a third-party dependency** cannot be fixed by a bundler option (`output.charset: "ascii"` escapes only non-ASCII). Report it upstream. Until then, `--no-validate` (or `validate: false` over MCP) skips this check together with the size check; check what else that turns off before you use it in CI.

`ActionValidation.checkBundleBytes` from `@effected/bundler` runs the check on its own. Check its signature against the installed `.d.ts`.
