---
"@effected/package-json": patch
---

## Bug Fixes

* The `Package.resolve` and `resolveMap` spans no longer end holding what a subprocess catalog resolver's child printed. They end with an empty token for the resolved value and `CatalogResolver.standIn` for each failure and defect, so a config dependency's hook replay cannot put its output in the trace. The caller still receives the real package and the real error.
