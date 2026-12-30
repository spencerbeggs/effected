---
id: "0095"
title: "yaml: a text with very many collection keys, or an alias of a collection that holds the alias, fails with the typed error, where it threw a RangeError"
kind: security
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/lockfiles": ">=0.40.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|lockfiles|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `Yaml.parseAll`, `Yaml.parseAllResult` and `Yaml.schemaAllFromString` threw `RangeError: Maximum call stack size exceeded` on a text with about 130,000 mappings or lists used as keys (`? [0]` on each line, under 1 MB). They fail now with `YamlParseError` and one `CollectionKey` diagnostic for each key. `@effected/pnpm` and `@effected/lockfiles` read `pnpm-lock.yaml` through them.
- An alias that stands inside the collection its own anchor names threw the same `RangeError` when an earlier node had the same anchor name: `x: &a 1` and then `y: &a [*a]`. Every read into a plain value reached it with those two lines: `Yaml.parse`, `Yaml.parseAll`, their `Result` twins, `Yaml.bind`, the string codecs and `Yaml.equals`. They fail now with `YamlParseError` and one `AliasCountExceeded` diagnostic, and `Yaml.equals` answers `false`.
- Aliases that nest a value deeper than 1,024 levels are refused with `AliasCountExceeded` too. The call stack overflowed from about 5,000 levels.
- `toValue()` on a document or a node throws the kit's own error, as it does past its alias budget, for the last two shapes.
- Remove a `try`/`catch` around these reads that stood in for the missing typed error. Nothing else needs a change: a text that was read gives the same value, unless its aliases nest between 1,024 and 5,000 levels.
