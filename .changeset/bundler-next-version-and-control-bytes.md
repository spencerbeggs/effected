---
"@effected/bundler": minor
---

## Features

### Local builds mark the next version

A local (non-CI) build of a package that a pending changeset bumps now writes the next version as build metadata in the emitted manifest's `version`, such as `0.44.0+next.0.45.0`. Compare versions as SemVer, or strip `+next.` and what follows. The JavaScript, declarations, `targets.json` and API model are the same as a CI build's.

The new optional `version` option of `BuildEmittedManifestOptions`, `EmitManifestOptions` and `RunMetaPassOptions`, and `manifestVersion` of `BuildTargetGroupsOptions`, set this value.

## Bug Fixes

- `effected package build` now writes a control character in a string, an untagged template, a regular expression or a literal type as a `\xNN` escape, in every JavaScript and declaration file, minified or not. What it cannot escape is reported as the non-fatal warning `bundle-control-bytes`
- The `.cjs` file of a dual-format package is now minified when `minify` is set, and keeps an inlined package's own version
