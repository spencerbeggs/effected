---
"@effected/ai-plugins": patch
---

## Documentation

- The `effect` skill's house style teaches plain module exports in place of static-only classes and namespace objects, one `export * as` line per module in an entry file, a published subpath per module, and Effect imports by subpath in library source
- Code samples across the other skills follow the same module shape
- The skills no longer sort the kit's packages into pure, boundary and integrated tiers, and state each package's IO and dependency rules instead
