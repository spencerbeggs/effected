---
"@effected/github-actions": patch
---

## Bug Fixes

* `tar`, `zip`, `unzip`, `pwsh` and `icacls`, as `Artifact`, `ToolInstaller`, `ActionCache` and `Checkout` start them, no longer receive the action's inputs, saved state, runtime and OIDC tokens or the step's command files. Everything else `ActionEnvironment` holds still reaches them, `PATH`, `ZIPOPT` and `TAR_OPTIONS` included. A variable set on `process.env` after the `ActionEnvironment` layer is built does not reach them. Under `ActionEnvironment.layerTest` they get only the variables given to it, so a test that runs a real archiver from outside the system's default path passes `PATH`
