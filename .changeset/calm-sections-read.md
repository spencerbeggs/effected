---
"@effected/workspaces": patch
---

## Bug Fixes

- A section-form `catalog` (pnpm 12.24's `entries` beside `mode` or `unused`) now resolves its entries, instead of reading as packages named `entries` and `mode`.
- A malformed catalog section fails `CatalogAssemblyError`, as pnpm refuses it.
- `PackedInstall` reads the `overrides` rules section instead of dropping its `file:` overrides.
