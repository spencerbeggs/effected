---
"@effected/npm": minor
---

## Breaking Changes

### `PublishError.message` no longer includes command output

A message reaches every log line, report and span event that renders the error, so it no longer carries what npm or pnpm printed. For the `registry-override` and `pnpm-version` kinds it also no longer names the offending `publishConfig` key or the printed pnpm version. That text stays on the `output` field.

**Migration:** code that read or matched the message text must match on `error.kind`, `error.exitCode` or `error.output` instead. To keep printing the output in your own log, call `error.messageWithOutput()`.

## Features

- `PublishError.messageWithOutput()` returns the message followed by `:\n` and the last 2000 characters of what the command printed. It returns the message alone when nothing was printed
