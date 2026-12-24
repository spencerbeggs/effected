---
"@effected/commands": patch
---

## Bug Fixes

- `ModuleImport.versioned` and `ModuleResolution.loadOptional` fail with their own typed error when reading `code` from the thrown value itself throws, where they died with that second error
