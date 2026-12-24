---
id: "0035"
title: "effected package build marks a local build's version and escapes control characters"
kind: behaviour
shows: behavioural
applies:
  "@effected/bundler": ">=0.16.0"
  "@effected/plugin": ">=0.20.0"
  "@effected/cli": ">=0.41.0"
detect: ["effected package build", "dist/prod/[^ ]*package\\.json", "issues\\.json", "minify"]
closes: ["#1645", "#1820"]
changesets: ["bundler-next-version-and-control-bytes"]
---

- A build outside CI, of a package a pending changeset bumps, writes `<version>+next.<next>` as the `version` in `dist/prod/<group>/pkg/package.json`. Ranges still admit it. Find scripts that compare that version as text with the source manifest's or with a stamp in the built JS, and compare as SemVer or strip the `+next.` suffix first. A CI build writes the plain version.
- Every JS and declaration file writes a control character in a string, an untagged template, a regular expression or a literal type as `\xNN`. A regular expression's `.source` shows the escape. What cannot be escaped, in a comment or a tagged template, is the warning `bundle-control-bytes` in `issues.json`. It never fails the build; a gate of your own that allows no warnings needs to allow it or remove the byte.
- With both formats and `minify` set, the published `.cjs` is minified. Update a size assertion that recorded the old file.
