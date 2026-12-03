---
"@effected/ai-plugins": patch
---

## Maintenance

* Closes the `upgrade` skill's ledger round released in 0.55.3, so the shipped ledger starts from that release. A repository older than the new baseline still gets every entry it crossed, fetched from the 0.55.3 release tag.
* The baseline floor rises to the versions the round brought consumers to (`effect` 4.1.7) and now also names `@effect/platform-node`, `@effected/app`, `@effected/kit`, `@effected/lsp`, `@effected/markdown-lint`, `@effected/pnpm`, `@effected/toml`, `@effected/tsconfig-json` and `@effected/xdg`.
