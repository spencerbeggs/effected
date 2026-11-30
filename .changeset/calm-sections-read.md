---
"@effected/workspaces": patch
---

## Bug Fixes

- A section-form `catalog` (pnpm 12.24's `entries` beside `mode` or `unused`) now resolves its entries, instead of reading as packages named `entries` and `mode`.
- A malformed catalog section fails `CatalogAssemblyError`, as pnpm refuses it.
- `PackedInstall` reads the `overrides` rules section instead of dropping its `file:` overrides.
- A catalog or overrides section option left empty (`mode:` with no value) fails `CatalogAssemblyError`, as pnpm's settings schema refuses it, instead of being skipped. The section rule now comes from `@effected/pnpm`'s `PnpmPackageMap`.
