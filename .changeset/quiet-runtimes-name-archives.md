---
"@effected/runtimes": minor
---

## Features

### `@effected/runtimes/distribution`

A new subpath answers where a Node.js, Bun or Deno release downloads from. `RuntimeDistribution` maps `{ version, os, arch }` to `{ url, format, subdirectory?, binary }`, which spreads straight into `ToolInstaller.provisionArchive` from `@effected/github-actions`.

* `RuntimeDistribution.nodeResult`, `bunResult`, `denoResult` and `resolveResult` answer a synchronous `Result`, and `RuntimeDistribution.resolve` answers an `Effect`
* `RuntimeHost.fromProcess(platform, arch)` and `RuntimeHost.fromRunner(RUNNER_OS, RUNNER_ARCH)` build the host, as an `Option`
* A host a runtime does not publish for fails `UnsupportedHostError`, and a version it does not publish fails `UnsupportedVersionError`. Neither ever guesses a URL
* Node covers 16.0.0 onward, including the `alpha` prereleases on `nodejs.org/dist`; other Node prereleases are refused. Bun and Deno cover 1.0.0 onward, with no prereleases. Bun resolves its standard build, not the baseline or musl variants

The subpath does no IO and imports none of the resolvers or their bundled snapshots, so it adds little to an action bundle. It is not exported from the package root. `Runtime` is exported from both.

```ts
import { RuntimeDistribution } from "@effected/runtimes/distribution";

const distribution = RuntimeDistribution.nodeResult({ version: "22.11.0", os: "linux", arch: "x64" });
// Success: url https://nodejs.org/dist/v22.11.0/node-v22.11.0-linux-x64.tar.gz,
// format "tar", subdirectory "node-v22.11.0-linux-x64/bin", binary "node"
```
