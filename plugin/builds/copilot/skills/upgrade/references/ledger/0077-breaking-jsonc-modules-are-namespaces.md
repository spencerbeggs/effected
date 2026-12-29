---
id: "0077"
title: "jsonc: one namespace per module, JsoncFormatter and JsoncModifier are JsoncFormat, and Jsonc.schema is Jsonc.schemaFromString"
kind: breaking
shows: typed
applies:
  "@effected/jsonc": ">=0.29.0"
  "@effected/package-json": ">=0.39.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(JsoncFormatter|JsoncModifier|JsoncParseErrorCode|JsoncParseErrorDetail|JsoncParseError|JsoncParseOptions|JsoncStringifyErrorCode|JsoncStringifyError|JsoncStringifyOptions|JsoncBoundCodec|JsoncRange|JsoncFormattingOptionsLike|JsoncFormattingOptions|JsoncModifyOptions|JsoncModificationError|JsoncNodeType|JsoncPath|JsoncSegment|JsoncVisitorEvent|JsoncCanonicalizeErrorCode|JsoncCanonicalizeError|JsoncCanonicalizeOptions|JsoncTextHashOptions|JsoncDigest)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\\\"']@effected/jsonc[\\\"']", "^[[:space:]]*(type[[:space:]]+)?(JsoncFormatter|JsoncModifier|JsoncParseErrorCode|JsoncParseErrorDetail|JsoncParseError|JsoncParseOptions|JsoncStringifyErrorCode|JsoncStringifyError|JsoncStringifyOptions|JsoncBoundCodec|JsoncRange|JsoncFormattingOptionsLike|JsoncFormattingOptions|JsoncModifyOptions|JsoncModificationError|JsoncNodeType|JsoncSegment|JsoncVisitorEvent|JsoncCanonicalizeErrorCode|JsoncCanonicalizeError|JsoncCanonicalizeOptions|JsoncTextHashOptions|JsoncDigest)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\\\"']@effected/jsonc[\\\"'].*)?$", "(^|[^A-Za-z0-9_.])Jsonc\\.(schema|fromString|JsoncFromString)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `@effected/jsonc` now exports six namespaces in place of a flat list: `Jsonc`, `JsoncEdit`, `JsoncFingerprint`, `JsoncFormat`, `JsoncNode` and `JsoncVisitor`. Each is also a subpath, such as `import * as Jsonc from "@effected/jsonc/Jsonc"`. The root exports the same six names. Check them against the installed `.d.ts`.
- `JsoncFormatter` and `JsoncModifier` are one module, `JsoncFormat`. Its four functions take the same arguments and return the same results.
- `Jsonc.fromString` is gone. Without options, use the constant `Jsonc.FromString`. With options, use `Jsonc.schemaFromString(Schema.Unknown, options)`.
- These calls keep their spelling: `Jsonc.parse`, `.parseTree`, `.stringify` and their `Result` forms, `Jsonc.stripComments`, `.equals`, `.equalsValue` and `.bind`, `JsoncEdit.applyAll`, `JsoncVisitor.visit`, and every function of `JsoncFingerprint`. So do the methods of a node, such as `node.find(path)`.
- `JsoncEdit` and `JsoncNode` are namespaces now, each with a class of its own name. Write both parts wherever the class itself is meant: a type (`edits: ReadonlyArray<JsoncEdit.JsoncEdit>`), an `instanceof` and a schema. The members every `Schema.Class` supplies stay on the class: `JsoncEdit.JsoncEdit.make({ offset, length, content })`, `JsoncNode.JsoncNode.fields`. No pattern can find these uses, because the import keeps its spelling. The typecheck reports each one.
- `@effected/package-json` re-exports `JsoncEdit` and `JsoncPath`. There `JsoncEdit` is the namespace too: `JsoncEdit.applyAll` stays as it is, and the type is `JsoncEdit.JsoncEdit`. `JsoncPath` does not change. No pattern finds the type use; the typecheck reports it.
- No pattern finds a flat name read through a namespace import of the root or a dynamic `import("@effected/jsonc")`. After `import * as J from "@effected/jsonc"`, the old `J.JsoncParseOptions` is `J.Jsonc.ParseOptions`, and `J.JsoncModifier.modify` is `J.JsoncFormat.modify`. The typecheck reports both. Nor does a pattern find `JsoncPath` on its own line of an import of several lines, because `@effected/package-json` still exports that name. Nor does one find a line of such an import that holds several names, such as `JsoncParseError, JsoncParseOptions,` or `Jsonc, JsoncFormatter } from "@effected/jsonc";`. The typecheck reports those as well.
- Every error keeps its fields, message and `_tag`, so `Effect.catchTag("JsoncParseError", ...)` and the other three stay as they are. Every span keeps its name, `effected.jsonc.JsoncModifier.modify` included.
- Where another entry names one of the old names, write the new name.
- Under esbuild, import the module subpath to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `JsoncFormatter.format`, `.formatToString` | `JsoncFormat.format`, `.formatToString` |
| `JsoncModifier.modify`, `.modifyResult` | `JsoncFormat.modify`, `.modifyResult` |
| `JsoncModifyOptions` | `JsoncFormat.ModifyOptions` |
| `JsoncModificationError` | `JsoncFormat.JsoncModificationError` |
| `Jsonc.schema(target, options?)` | `Jsonc.schemaFromString(target, options?)` |
| `Jsonc.JsoncFromString` | `Jsonc.FromString` |
| `Jsonc.fromString()` | `Jsonc.FromString` |
| `Jsonc.fromString(options)` | `Jsonc.schemaFromString(Schema.Unknown, options)` |
| `JsoncParseError`, `JsoncStringifyError` | `Jsonc.JsoncParseError`, `Jsonc.JsoncStringifyError` |
| `JsoncParseErrorCode`, `JsoncParseErrorDetail`, `JsoncParseOptions` | `Jsonc.ParseErrorCode`, `Jsonc.ParseErrorDetail`, `Jsonc.ParseOptions` |
| `JsoncStringifyErrorCode`, `JsoncStringifyOptions` | `Jsonc.StringifyErrorCode`, `Jsonc.StringifyOptions` |
| `JsoncBoundCodec` | `Jsonc.BoundCodec` |
| `JsoncEdit` (the class) | `JsoncEdit.JsoncEdit` |
| `JsoncRange` | `JsoncEdit.Range` |
| `JsoncFormattingOptions`, `JsoncFormattingOptionsLike` | `JsoncEdit.FormattingOptions`, `JsoncEdit.FormattingOptionsLike` |
| `JsoncNode` (the class) | `JsoncNode.JsoncNode` |
| `JsoncNodeType`, `JsoncPath`, `JsoncSegment` | `JsoncNode.Type`, `JsoncNode.Path`, `JsoncNode.Segment` |
| `JsoncVisitorEvent` | `JsoncVisitor.Event` |
| `JsoncCanonicalizeError`, `JsoncDigest` | `JsoncFingerprint.JsoncCanonicalizeError`, `JsoncFingerprint.JsoncDigest` |
| `JsoncCanonicalizeErrorCode`, `JsoncCanonicalizeOptions` | `JsoncFingerprint.CanonicalizeErrorCode`, `JsoncFingerprint.CanonicalizeOptions` |
| `JsoncTextHashOptions` | `JsoncFingerprint.HashTextOptions` |
