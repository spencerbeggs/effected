---
id: "0079"
title: "yaml: a Date is written as its ISO string, and a Map, a Set or a class instance is refused, where each was written as its own keys or {}"
kind: breaking
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/changesets": ">=0.28.0"
detect: ["(^|[^A-Za-z0-9_])Yaml\\.(stringify|stringifyResult|schema|bind|fromString|allFromString|YamlFromString|schemaFromString|schemaAllFromString|FromString)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(YamlCodec|YamlFrontmatter|ChangesetFile)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `Yaml.stringify` and `YamlFormat.modify` wrote every object that is not an array as a mapping over its own keys. A `Date`, a `Map` and a `Set` have none, so they became `{}` without an error.
- A `Date` is written as its quoted ISO 8601 string now, and reads back as a string. A `toISOString()` call before the write can go.
- Every other object that is not a plain object or an array is refused: a `Map`, a `Set`, a typed array, a `URL`, an instance of any class, an invalid `Date`. That includes an instance of a `Schema.Class` and an Effect `Option`, which were written with their own fields. An object literal, an object with a null prototype and one made by `Object.create({})` are still mappings.
- The failure is the existing `YamlStringifyError`, or `YamlModificationError` from `YamlFormat`, with the new diagnostic code `UnrepresentableObject`. A `switch` over `YamlDiagnostic.ErrorCode`, `YamlDiagnostic.StringifyErrorCode` or `YamlDiagnostic.ModifyErrorCode` that names every code needs the new one.
- Convert the value before the write: `Object.fromEntries(map)`, `[...set]`, `{ ...instance }` for a class with public fields only, `Schema.encodeSync(TheClass)(instance)` for a schema class.
- `ChangesetFile.render`, `renderResult` and `write` of `@effected/changesets` write `metadata` the same way. A `Map`, a `Set` or an instance in it is refused with a `ChangesetRenderError` that names the object. A `Date` is refused there too, since it reads back as a string: pass its `toISOString()`.
- The search finds each writer, `YamlCodec.stringify` of `@effected/config-file` and `YamlFrontmatter.encode` of `@effected/markdown` included. It does not find a writer imported under another name, a config file saved through a service that was given `YamlCodec` elsewhere, or a `MarkdownFrontmatter.set` call. For each, look at the type of the value: an encoded schema value is plain already.
