---
"@effected/engine": minor
---

## Features

* `effected schema validate` and the `schema_validate` MCP tool validate against JSON Schema draft 2020-12 documents as well as Draft-07, chosen by the document's `$schema`. `effected schema check` and `build` still hold a published document to Draft-07

## Bug Fixes

* A document of any other draft is refused with a message that names the draft (`SchemaResolutionError`, exit `2`), instead of the generic `Instance validation engine failed` (exit `3`)
