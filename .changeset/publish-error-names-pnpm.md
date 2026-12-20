---
"@effected/npm": patch
---

## Bug Fixes

### A failed signed publish names pnpm

`PackagePublish.publishWithProvenance` runs pnpm, but its errors said npm: a failed publish read `npm publish failed for …`, and a failed private npmrc write read `Could not write npm auth for …`. Someone reading a release log looked at the wrong tool.

`PublishError` now carries an optional `tool`, which is `"pnpm"` on every error `publishWithProvenance` raises and absent otherwise, and the message names it: `pnpm publish failed for …`. The messages `publishTarball`, `pack` and `setupAuth` raise do not change.
