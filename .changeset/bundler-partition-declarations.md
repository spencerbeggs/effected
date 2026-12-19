---
"@effected/bundler": patch
---

## Bug Fixes

* A package whose `[[package.build.overrides]]` partitions share a module no longer warns `diagnostics-harvest-failed` and loses the source locations of its TSDoc findings. The last partition built replaced the others' copy of the shared declarations, and each now keeps its own
