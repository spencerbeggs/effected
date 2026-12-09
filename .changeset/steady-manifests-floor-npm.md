---
"@effected/package-json": patch
---

## Bug Fixes

* Republished so its `@effected/npm` range floors on the current release, `^0.38.1`. A fresh install of this package beside `@effected/pnpm` now resolves one copy of `@effected/npm` instead of two, which had drawn `effect(duplicatePackage)` warnings. Refs #1653.
