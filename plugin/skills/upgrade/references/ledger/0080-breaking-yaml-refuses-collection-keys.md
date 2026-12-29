---
id: "0080"
title: "yaml: a mapping or a list used as a key is refused when YAML is read into a plain value, where it became the empty string"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- A key such as `{a: 1}` or `[a]` has no place in a JavaScript object. It was read as the key `""`, an alias of one as `"[object Object]"` or the joined list, and a second such key overwrote the first. The read fails now with `YamlParseError` and one `CollectionKey` diagnostic at each such key.
- This covers `Yaml.parse`, `Yaml.parseAll`, their `Result` twins, `Yaml.schema`, `Yaml.bind`, the string codecs, `YamlCodec` of `@effected/config-file` and `YamlFrontmatter` of `@effected/markdown`. `Yaml.equals` and `Yaml.equalsValue` answer `false` for such a text.
- `YamlDocument.parse`, the node classes, `YamlFormat` and `YamlLint` accept such a key as before. `toValue()` on a document or a node has no error channel and still writes it as `""`.
- `CollectionKey` is a new member of `YamlComposerErrorCode` and `YamlErrorCode`, and `YamlDiagnostic.isFatal` answers `true` for it: a `switch` that names every code needs it.
- The search finds the code that reads YAML. To find a file that stops loading, run `git grep -nE '^[[:space:]]*(- +)?(\? +)?[{[].*[]}][[:space:]]*:([[:space:]]|$)' -- '*.yml' '*.yaml'`. The usual cause is an unquoted template placeholder, `{{ name }}: x`: put quotes around it.
- Code that needs such a key reads it from `YamlDocument.parse(text)`, where the key is a `YamlMap` or a `YamlSeq` node.
