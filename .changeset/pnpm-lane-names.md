---
"@effected/pnpm": minor
---

## Breaking Changes

- `VersioningConfig` refuses a lane name pnpm refuses: one that holds anything but letters, digits and hyphens, is all digits, or is empty, such as `alpha.1`, `a_b` or `123`. `PnpmSettings.versioning()` fails with the reason `shape`
