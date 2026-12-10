---
id: "0033"
title: "github-actions: OidcTokenError is two classes, refused requires status, and isTransient classifies a retry"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["new OidcTokenError\\(", "extends OidcTokenError([^A-Za-z]|$)", "\\.name === [\"'`]OidcTokenError", "reason === [\"'`]refused[\"'`]", "status === 429 \\|\\| [a-z.]*status >= 500"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives"]
closes: [1642]
---

`OidcTokenError` in `@effected/github-actions` is a union of two classes that share `_tag: "OidcTokenError"`: `OidcTokenRefusedError` (`reason: "refused"`, with a required `status`) and `OidcTokenFailedError` (every other reason). The name `OidcTokenError` is also a value: calling it with `new` builds the member its `reason` names, `instanceof OidcTokenError` holds for both, and `OidcTokenError.isTransient(error)` and `OidcTokenError.schema` hang off it. `Effect.catchTag("OidcTokenError", …)` still catches both.

What fails to compile, and what to do at each match:

- **`new OidcTokenError({ reason: "refused" })` without `status`.** Add the status the scenario means. A `status` on any other reason no longer compiles either: drop it.
- **A class that extends `OidcTokenError`.** It cannot be extended. Wrap it or carry it in a field of your own error.
- **A check of `error.name`.** It is the member class's name (`OidcTokenRefusedError` or `OidcTokenFailedError`). Test `_tag`, `reason` or `instanceof OidcTokenError` instead.
- **A hand-written transient test** (`status === 429 || status >= 500`, a `"refused"` branch that parses a status out of `detail`). Replace it with `OidcTokenError.isTransient(error)`: true for `unreachable`, and for `refused` with a 429 or a 5xx. After narrowing on `reason === "refused"`, `error.status` is a `number`.
- **An error schema of your own that restates the members.** Use `OidcTokenError.schema`.

Check each shape against the installed `.d.ts`.
