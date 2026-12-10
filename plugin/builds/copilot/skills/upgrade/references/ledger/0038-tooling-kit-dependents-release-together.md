---
id: "0038"
title: "kit: every dependent re-releases with its dependency, so a bridge override on a kit-to-kit edge can go"
kind: tooling
shows: none
applies:
  "@effected/bun": ">=0.3.2"
  "@effected/package-json": ">=0.35.4"
detect: ["[\"']?@effected/[a-z0-9-]+>@effected/[a-z0-9-]+[\"']?:"]
exclude: ["*.md"]
changesets: ["steady-bun-floors-npm", "steady-manifests-floor-npm"]
closes: [1653]
---

The kit now releases every dependent of a kit package whenever that package releases, so every published kit range floors on its dependency's newest version. A release can no longer ship `@effected/npm` beside an `@effected/bun` or `@effected/package-json` that still floors on the previous `@effected/npm`, which split `@effected/npm` inside one closure and drew `effect(duplicatePackage)` warnings on every file. No override is generated for it: the fix is the release itself.

If this repository bridged that split by hand, each match is an `overrides` line such as `"@effected/bun>@effected/npm"` or `"@effected/package-json>@effected/npm"`:

- **A line whose parent is an `@effected/*` package.** Delete it, drop the lockfile and reinstall, then confirm one copy with `pnpm why @effected/npm` (or the package the line named) and the step-3 script.
- **A line whose parent is a tool.** Keep it until that tool releases on the new kit, as step 3 says.

Check the result against the fresh lockfile, not the old one.
