---
id: "0041"
title: "github-actions: PackageManagerInstallerError gains integrityUnverifiable, answers gain verified, and an integrity-carrying cache hit may reinstall"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.42.0"
detect: ["integrityMismatch", "PackageManagerInstaller\\.(layer|layerTest|makeTest)", "(Cached|Ambient)PackageManager\\.make"]
exclude: ["*.md", "**/dist/**", "dist/**"]
closes: []
---

`PackageManagerInstaller` in `@effected/github-actions` changes in four ways a consumer can notice.

- **`PackageManagerInstallerError.reason` gains `"integrityUnverifiable"`.** It is the could-not-verify case that used to arrive as `integrityMismatch` with no `expected` and no `actual`: an `integrity` option that is not a corepack `<algo>.<hex>` hash, a `nativeIntegrity` entry or registry packument with no usable SRI, a packument that cannot be read, or a download that cannot be hashed. An exhaustive `switch` on `reason` stops compiling: add the case. Code that told the two apart by checking whether `expected` or `actual` was set should match on `reason` instead. `integrityMismatch` now always means a supplied digest disagreed: a measured mismatch with both digests, or a pin and an `integrity` option that differ (`expected` only).
- **The error gains an optional `artifact: "package" | "native"`** on the three integrity reasons. `package` is the manager's own artifact (the registry tarball, or bun's zip), the one a pin's integrity covers. `native` is pnpm's `@pnpm/exe.*` binary, checked against `nativeIntegrity` or the registry's own record. Use it instead of comparing `expected` with the pin's integrity to work out which one failed.
- **`CachedPackageManager` and `AmbientPackageManager` gain `verified`.** It is `true` only when the answer's artifact was checked against an integrity the caller supplied (the pin's tail or the `integrity` option): a fresh download that hashed to it, or a cache hit whose recorded digest matched. pnpm's native binary checked against the registry alone does not count, and an ambient answer is always `false`. Both `make` calls default it to `false`, and a record persisted without it decodes to `false`. Report it rather than echoing the plan's integrity as verified.
- **A cache hit for a call carrying an integrity is now checked, and may reinstall.** An install that verifies a digest records it in `.effected-integrity.json` at the cached entry's root. A later hit with a pin integrity (or, for pnpm, `nativeIntegrity`) is answered only when that record holds the same digest; otherwise the entry is downloaded again and swapped in over the old one. Expect a download on a persistent self-hosted cache whose entries an earlier version or another writer wrote. A malformed or incomplete `nativeIntegrity` map now fails a hit as it fails an install. A call with no integrity behaves as before.

Two smaller changes. The layer reads `RUNNER_OS`, `RUNNER_ARCH` and the host libc on the first `install`, not when it is built. The ambient `npm --version` probe runs without the inputs, saved state, runtime tokens or runner command files (`ChildEnv.actionAndStepPrivate`). `PackageManagerInstaller.makeTest` and `layerTest` take a second argument, `{ cached: [{ name, version, files?, verified? }], runnerOs?, arch?, root? }`, whose hits go through the live layer's cache-hit check. Use it in place of seeding a real tool cache in a test.

Check each shape against the installed `.d.ts`.
