---
"@effected/cli": minor
---

## Breaking Changes

### The config load failure line has a new error name

When a schemastore config fails to load, the line written to stderr now begins `✗ SchemastoreConfigLoadError:` where it began `✗ ConfigLoadError:`. The exit code is still `2`.

**Migration:** update any script or CI step that matches the old text.
