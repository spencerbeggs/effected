---
"@effected/pnpm-plugin-effected": patch
---

## Bug Fixes

Installing a kit package through the catalogs works again. 0.33.1 named versions that were never published, so an install stopped with `ERR_PNPM_NO_MATCHING_VERSION`.
