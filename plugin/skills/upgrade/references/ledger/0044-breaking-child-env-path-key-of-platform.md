---
id: "0044"
title: "github-actions: ChildEnv.pathKeyOf takes the platform, and off Windows always answers PATH"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ChildEnv\\.pathKeyOf\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: [1659]
---

`ChildEnv.pathKeyOf(base)` in `@effected/github-actions` is now `ChildEnv.pathKeyOf(base, platform)`. A one-argument call stops compiling: pass the platform the child runs on, normally `process.platform` or the `platform` already given to `ChildEnv.withhold` or `ChildEnv.prependPath`.

The answer changes off Windows. On `win32` it is still the first key in `base` that spells `PATH` in any casing (`Path` on a typical Windows block). Everywhere else it is always exactly `PATH`, because a POSIX child reads only that name: a `Path` or `path` key in a POSIX base is no longer taken for the child's `PATH`. `ChildEnv.prependPath` and `withhold`'s `prependPath` follow the same rule, so on Linux and macOS they now prepend to `PATH` and leave a `Path` key alone. A test that built a POSIX base with a lower- or mixed-case `Path` and expected the prepend there must expect it under `PATH`.

Check the signature against the installed `.d.ts`.
