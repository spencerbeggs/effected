---
id: "0086"
title: "toml: one namespace per module, Toml.schema is Toml.schemaFromString, and TomlDocument.schema() is TomlDocument.FromString"
kind: breaking
shows: typed
applies:
  "@effected/toml": ">=0.27.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(TomlInsertTableOptions|TomlStringifyErrorCode|TomlFormattingOptions|TomlModificationError|TomlSemanticErrorCode|TomlArrayTableHeader|TomlStringifyOptions|TomlDateTimeLiteral|TomlDescribeOptions|TomlOffsetDateTime|TomlParseErrorCode|TomlStringifyError|TomlLocalDateTime|TomlLexErrorCode|TomlVisitorEvent|TomlInlineEntry|TomlInlineTable|TomlStringStyle|TomlTableHeader|TomlBoundCodec|TomlExpression|TomlParseError|TomlErrorCode|TomlLocalDate|TomlLocalTime|TomlRangeLike|TomlValueNode|TomlKeyValue|TomlBoolean|TomlInteger|TomlKeyKind|TomlSegment|TomlString|TomlTrivia|TomlArray|TomlFloat|TomlRange|TomlPath|TomlKey)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\\\"']@effected/toml[\\\"']", "^[[:space:]]*(type[[:space:]]+)?(TomlInsertTableOptions|TomlStringifyErrorCode|TomlFormattingOptions|TomlModificationError|TomlSemanticErrorCode|TomlArrayTableHeader|TomlStringifyOptions|TomlDateTimeLiteral|TomlDescribeOptions|TomlOffsetDateTime|TomlParseErrorCode|TomlStringifyError|TomlLocalDateTime|TomlLexErrorCode|TomlVisitorEvent|TomlInlineEntry|TomlInlineTable|TomlStringStyle|TomlTableHeader|TomlBoundCodec|TomlExpression|TomlParseError|TomlErrorCode|TomlLocalDate|TomlLocalTime|TomlRangeLike|TomlValueNode|TomlKeyValue|TomlBoolean|TomlInteger|TomlKeyKind|TomlSegment|TomlString|TomlTrivia|TomlArray|TomlFloat|TomlRange|TomlPath|TomlKey)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\\\"']@effected/toml[\\\"'].*)?$", "(^|[^A-Za-z0-9_.])(Toml\\.(schema|fromString|TomlFromString)|TomlDocument\\.schema|Toml(Diagnostic|Document|Edit)\\.(make|fields))([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `@effected/toml` now exports eight namespaces in place of a flat list: `Toml`, `TomlDateTime`, `TomlDiagnostic`, `TomlDocument`, `TomlEdit`, `TomlFormat`, `TomlNode` and `TomlVisitor`. Each is also a subpath, such as `import * as Toml from "@effected/toml/Toml"`. The root exports the same eight names. Check them against the installed `.d.ts`.
- These calls keep their spelling: `Toml.parse`, `.stringify` and their `Result` forms, `Toml.bind`, `TomlDocument.parse` and `.parseResult`, `TomlEdit.applyAll`, `TomlVisitor.visit`, `TomlDiagnostic.fromRaw`, and every function of `TomlFormat`. So do the methods of a document, such as `document.toValue()`.
- `Toml.fromString()` and `TomlDocument.schema()` took no argument, and each is a constant now: `Toml.FromString` and `TomlDocument.FromString`. Drop the call's parentheses.
- `TomlDiagnostic`, `TomlDocument` and `TomlEdit` are namespaces now, each with a class of its own name. Write both parts wherever the class itself is meant: a type (`edits: ReadonlyArray<TomlEdit.TomlEdit>`), an `instanceof` and a schema. The members every `Schema.Class` supplies stay on the class: `TomlEdit.TomlEdit.make({ offset, length, content })`, `TomlDocument.TomlDocument.fields`. No pattern finds a type use, because the import keeps its spelling. The typecheck reports each one.
- `Toml`, `TomlFormat` and `TomlVisitor` were classes that held only functions. A type or an `instanceof` that named one has no replacement.
- No pattern finds a flat name read through a namespace import of the root or a dynamic `import("@effected/toml")`. After `import * as T from "@effected/toml"`, the old `T.TomlParseError` is `T.Toml.TomlParseError`, and `T.Toml.parse` stays. Nor does one find a line of a multi-line import that holds several names, such as `TomlParseError, TomlLocalDate,`. The typecheck reports both.
- Every error keeps its fields, message and `_tag`, so `Effect.catchTag("TomlParseError", ...)` and the other two stay as they are. Every node keeps its `_tag`, and every class keeps its schema identifier, so a decode message or a generated schema that says `TomlLocalDate` still says it. Every span keeps its name.
- `TomlCodec` of `@effected/config-file/toml` does not change, and `TomlFrontmatter` of `@effected/markdown` changes only its specifier (entry `0234`). Both load `@effected/toml/Toml`, so upgrade `@effected/toml` together with them.
- Where another entry names one of the old names, write the new name.
- Under esbuild, import the module subpath to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `Toml.schema(target)` | `Toml.schemaFromString(target)` |
| `Toml.TomlFromString`, `Toml.fromString()` | `Toml.FromString` |
| `TomlDocument.schema()` | `TomlDocument.FromString` |
| `TomlParseError`, `TomlStringifyError` | `Toml.TomlParseError`, `Toml.TomlStringifyError` |
| `TomlStringifyOptions`, `TomlBoundCodec` | `Toml.StringifyOptions`, `Toml.BoundCodec` |
| `TomlLocalDate`, `TomlLocalTime` | `TomlDateTime.LocalDate`, `TomlDateTime.LocalTime` |
| `TomlLocalDateTime`, `TomlOffsetDateTime` | `TomlDateTime.LocalDateTime`, `TomlDateTime.OffsetDateTime` |
| `TomlDiagnostic`, `TomlDocument`, `TomlEdit` (the classes) | `TomlDiagnostic.TomlDiagnostic`, `TomlDocument.TomlDocument`, `TomlEdit.TomlEdit` |
| `TomlErrorCode`, `TomlLexErrorCode`, `TomlParseErrorCode` | `TomlDiagnostic.ErrorCode`, `TomlDiagnostic.LexErrorCode`, `TomlDiagnostic.ParseErrorCode` |
| `TomlSemanticErrorCode`, `TomlStringifyErrorCode` | `TomlDiagnostic.SemanticErrorCode`, `TomlDiagnostic.StringifyErrorCode` |
| `TomlDescribeOptions` | `TomlDiagnostic.DescribeOptions` |
| `TomlRange`, `TomlPath`, `TomlSegment` | `TomlEdit.Range`, `TomlEdit.Path`, `TomlEdit.Segment` |
| `TomlFormattingOptions` | `TomlFormat.Options` |
| `TomlInsertTableOptions`, `TomlRangeLike` | `TomlFormat.InsertTableOptions`, `TomlFormat.RangeLike` |
| `TomlModificationError` | `TomlFormat.TomlModificationError` |
| `TomlKey`, `TomlKeyValue`, `TomlString`, `TomlInteger`, `TomlFloat`, `TomlBoolean`, `TomlDateTimeLiteral`, `TomlArray`, `TomlInlineEntry`, `TomlInlineTable`, `TomlTableHeader`, `TomlArrayTableHeader`, `TomlTrivia` | the same name in `TomlNode`: `TomlNode.TomlKey` |
| `TomlKeyKind`, `TomlStringStyle` | `TomlNode.KeyKind`, `TomlNode.StringStyle` |
| `TomlValueNode`, `TomlExpression` | `TomlNode.ValueNode`, `TomlNode.Expression` |
| `TomlVisitorEvent` | `TomlVisitor.Event` |
