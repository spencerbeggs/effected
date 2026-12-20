---
"@effected/ai-plugins": minor
---

## Features

* The `effected-packages` npm reference covers `PackagePublish.publishWithProvenance`, for publishing a tarball with provenance to a registry other than npmjs through `pnpm publish --provenance`, with its three new `PublishError` kinds (`"manifest"`, `"registry-override"`, `"pnpm-version"`) and the `provenancePublishCalls()` recording double.
* The `actions` skill's publish-pipeline page explains the method: the pnpm version floor, the refusal of a `publishConfig` that names a registry, the config isolation, the inherited Actions identity variables and the single, never-unsigned attempt. Its capabilities table adds the pack-then-publish-with-provenance row.
