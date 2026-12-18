---
"@effected/store": patch
---

## Bug Fixes

* The warning `Cache.degrading` logs takes its `error.type` annotation from the rule the rest of the kit uses: the failure's `_tag`, else its class name, else `_OTHER`. A failure that names no type was annotated `unknown` before
