---
id: "0113"
title: "yaml: a key of a mapping in a list that stands right of the first key is refused with a parse error, where a document read it as a mapping used as a key"
kind: breaking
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

- `- a: x` with `b: 1` three spaces in on the next line, one too many, parsed as a document: the second line became a key of its own, `{ b: 1 }`, with no value. `YamlDocument.parse`, `YamlDocument.parseAll` and `YamlFormat` accepted it. They fail now with a `YamlParseError` whose diagnostic is `InvalidIndentation` at the key.
- `Yaml.parse` and the other functions that return a plain value refused it already, with `CollectionKey`. The code is `InvalidIndentation` now, and `CollectionKey` can stand beside it. Change code that looks for the first one there.
- The same line under a key whose value is empty is that value, as before. A mapping outside a list was checked already, except where its first entry has an empty key (`:  b`).
- Entry points covered: the ones above, `YamlLint`, whose `parse-validity` rule reports the text now, and the `Result` and schema twins.
- The search finds the code that reads YAML. No pattern finds the files: read each YAML file of the repository once with the new version. Move each key to the column of the first one.
