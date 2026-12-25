---
"@effected/bundler": minor
---

## Features

### Warning for a release that `changeset version` skips

A local (non-CI) package build now records the non-fatal warning `changeset-private-package` (source `config`) when a pending changeset would bump a package that publishes through `publishConfig.access = "public"`, but `changeset version` skips it. That happens when the source `package.json` is private and `.changeset/config.json` does not set `privatePackages.version`. The build writes no `+next` version for such a package.

`NextVersions` gains a required `heldPrivate` map. Only code that constructs that type by hand is affected.
