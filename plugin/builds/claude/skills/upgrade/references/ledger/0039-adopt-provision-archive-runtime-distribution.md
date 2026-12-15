---
id: "0039"
title: "github-actions + runtimes: install a runtime archive in one call, from a distribution table the kit owns"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.42.0"
  "@effected/runtimes": ">=0.22.0"
detect: ["\\.extract(Tar|Zip)\\(", "nodejs\\.org/dist/v", "releases/download/(bun-)?v"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-installers-check-archives", "quiet-runtimes-name-archives"]
closes: []
---

Two additions replace the install code an action writes for Node, Bun or Deno.

- **`ToolInstaller.provisionArchive({ tool, version, url, format, binary, subdirectory?, sha256? })`** in `@effected/github-actions` is the whole find, download, extract and cache chain in one call, answering `{ directory, binDir }` like `provisionFile`. A cached entry without its binary is reinstalled over, the archive is checked before it is cached, and the download is removed however the call ends. `subdirectory`'s first segment is the archive's wrapper directory, whose contents become the entry; the rest is `binDir` inside it. Replace a hand-composed `find` → `download` → `extractTar`/`extractZip` → `cacheDir` chain with it, unless the install needs more than stripping one wrapper (shims, an overlay).
- **`RuntimeDistribution`** from the `@effected/runtimes/distribution` subpath maps `{ version, os, arch }` to `{ url, format, subdirectory?, binary }`, which spreads straight into `provisionArchive`. `RuntimeHost.fromRunner(RUNNER_OS, RUNNER_ARCH)` and `RuntimeHost.fromProcess(platform, arch)` build the host. A host or version a runtime does not publish is a typed failure, with one fallback: an arm64 Windows or macOS host with no native build at that version gets the x64 build it runs under emulation, marked `emulated: true` (Windows on ARM before Node.js 19.9.0, Bun 1.3.10 and Deno 2.6.8; Apple silicon before Deno 1.6.0). An action that kept its own retry with `arch: "x64"` on `UnsupportedHostError` can drop it, and one that must not run emulated checks `emulated`. The subpath imports none of the resolvers or their snapshots, so it is light in an action bundle. Replace a hand-written URL and layout table with it.
- **`sha256`** on `download`, `provisionFile` and `provisionArchive` verifies the file before anything is extracted or cached. Pass it where the vendor publishes one.

Check each shape against the installed `.d.ts`.
