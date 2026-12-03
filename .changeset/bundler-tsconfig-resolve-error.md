---
"@effected/bundler": minor
---

## Breaking Changes

### `resolvePortableTsconfig` fails with `TsconfigResolveError`

`resolvePortableTsconfig` used to fail with the global `Error`. It now fails with the new exported `TsconfigResolveError`, a tagged error carrying `path`, `reason` and `cause`. The message changed with it: it now reads `Cannot resolve tsconfig at <path>: ...` where it read `Cannot resolve portable tsconfig at <path>: ...`.

**Migration:** recover with `Effect.catchTag("TsconfigResolveError", ...)` instead of matching on `Error` or on the old message text, and read `path` and `reason` from the error rather than parsing the message.
