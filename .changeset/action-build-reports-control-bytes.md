---
"@effected/bundler": minor
"@effected/engine": patch
"@effected/cli": patch
"@effected/mcp": patch
---

## Features

### An action build reports a raw control byte in a bundle

`effected action build` (and the `action_build` MCP tool) now reads each bundle it writes and reports a raw C0 control byte other than tab, newline and CR, or a DEL, as the warning `BUNDLE_CONTROL_BYTES`. The warning names the bundle file, gives the byte offset, line and column of each of the first ten such bytes, and quotes the text around the first three, with each control shown as an escape. A NUL makes git treat a committed bundle as binary and hide its diff, and a text lint refuses any control byte, so a bundler that prints an escape raw no longer goes unnoticed. `ActionValidation.checkBundleBytes` is the check on its own.

It is a warning, not an error, like the bundle size check: the bundle still loads and runs, and the cause may be a dependency's source. In strict mode, which CI turns on, it fails the build as every warning does. `--no-validate`, or `validate: false` over MCP, skips it with the size check.

No bundler option prevents it: rolldown's `output.charset: "ascii"` escapes only non-ASCII characters, and a control character is ASCII.
