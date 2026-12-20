---
"@effected/ai-plugins": patch
---

## Documentation

### The upgrade ledger records the new PublishError kinds

The `upgrade` skill's ledger gains an entry for `@effected/npm` 0.41.0: `PublishError.kind` takes `"manifest"`, `"registry-override"` and `"pnpm-version"`, so an exhaustive switch needs the new arms, a hand-built `PackagePublish` double needs `publishWithProvenance`, and a publish to a registry other than npmjs can call it for provenance.
