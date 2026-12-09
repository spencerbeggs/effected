---
id: "0030"
title: "github-actions: OidcTokenError's requestFailed is split into unreachable and refused"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["[\"'`]requestFailed[\"'`]"]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

`OidcTokenError` in `@effected/github-actions` no longer has the reason `"requestFailed"`. It is two reasons now:

- `"unreachable"`: no answer came back from the runner's token service. `cause` says why.
- `"refused"`: the service answered with a non-2xx status, carried on `status`. `status` is set exactly when `reason` is `"refused"`.

A comparison with `"requestFailed"` fails to compile where the reason is typed, and silently never matches where it is a plain string. For each match:

- **Retry logic.** Retry `"unreachable"`, and `"refused"` only when `status` is 5xx. A 4xx will not change on a second attempt.
- **A test that builds or asserts the error.** Use the reason the scenario means, and set `status` only with `"refused"`.

Check the shape against the installed `.d.ts`.
