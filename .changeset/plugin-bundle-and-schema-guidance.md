---
"@effected/ai-plugins": patch
---

## Bug Fixes

- The `upgrade` skill's entry for the renamed pnpm lanes no longer matches words that only end in `lanes:`, such as `planes:`. Refs [#1815](https://github.com/spencerbeggs/effected/issues/1815)

## Documentation

- The `actions` skill describes how `effected action build` escapes control characters, and no longer says that building one at run time keeps it out of a bundle
- The `effect` skill's house style says what that rule does and does not guarantee
- The `effect` skill's Schema references check that an export exists in the installed declarations, since a runtime `typeof` test misses type-only exports
- The schema generation and document authoring pages explain when to use `annotateEncodedKey` instead of `annotateKey`
- The `upgrade` skill's ledger gains entries for the escaped action bundles and for `annotateEncodedKey`
