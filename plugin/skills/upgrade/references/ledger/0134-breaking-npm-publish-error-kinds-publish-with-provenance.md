---
id: "0134"
title: "npm: PublishError.kind gains three values, and publishWithProvenance signs a publish to any registry"
kind: breaking
shows: typed
applies:
  "@effected/npm": ">=0.41.0"
detect: ["PublishError", "PackagePublish"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["npm-publish-with-provenance"]
---

`PublishError.kind` in `@effected/npm` also takes `"manifest"`, `"registry-override"` and `"pnpm-version"`.

- **Where you switch on `PublishError.kind` exhaustively**, add the three arms or a default. Only the service's `publishWithProvenance` raises them, so a caller that never calls it can treat them as unreachable.
- **Where you build a `PackagePublishShape` by hand** as a test double, add `publishWithProvenance`, or build the double with `PackagePublish.makeTest`, which defaults it.
- **Where you publish to a registry other than npmjs and want provenance**, call `publishWithProvenance(tarballPath, { registry, credential, tag, access, pnpmSpec })` on the `PackagePublish` service you already yield, in place of `publishTarball`. It runs `pnpm publish --provenance` with its own npmrc, so do not call `setupAuth` for that registry first, and do not set `tokenAuth`: it has none. It needs pnpm `PackagePublish.provenancePnpmFloor` or later; pass `pnpmSpec` when the runner's pnpm may be older. It refuses a tarball whose `publishConfig` names a registry.

The search lists every use of the two names, so its hits are candidates. Check each shape against the installed `.d.ts`.
