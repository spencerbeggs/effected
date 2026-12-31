---
id: "0087"
title: "yaml: one namespace per module, Yaml.schema is Yaml.schemaFromString, YamlLint.run is YamlLint.lint, and the @effected/source re-exports are gone"
kind: breaking
shows: typed
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(YamlLintWithheldReason|YamlStringifyErrorCode|YamlStyleConflictError|YamlComposerErrorCode|YamlFormattingOptions|YamlModificationError|YamlStringifyOptions|YamlLintRuleSetting|YamlLintWithheldFix|YamlModifyErrorCode|YamlLintDiagnostic|YamlParseErrorCode|YamlStringifyError|YamlLintFixReport|YamlLintInference|YamlScalarEncoded|LineIndexOptions|SourceDiagnostic|StyleObservation|YamlAliasEncoded|YamlLexErrorCode|YamlLintSeverity|YamlParseOptions|YamlVisitorEvent|CollectionStyle|StyleFloorTally|YamlLintContext|SourceLocation|SourcePosition|StyleVoteTally|YamlBoundCodec|YamlLintConfig|YamlMapEncoded|YamlParseError|YamlSeqEncoded|StyleConflict|StyleEvidence|YamlDirective|YamlErrorCode|YamlRangeLike|YamlTokenKind|QuoteCompat|ScalarChomp|ScalarStyle|SourceIndex|SourceRange|YamlSegment|LineBreaks|QuoteStyle|SourceSpan|StyleFloor|YamlScalar|YamlTokens|LineIndex|StyleVote|YamlAlias|YamlRange|LintLine|YamlPair|YamlPath|YamlRule|YamlMap|YamlSeq)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\\\"']@effected/yaml[\\\"']", "^[[:space:]]*(type[[:space:]]+)?(YamlLintWithheldReason|YamlStringifyErrorCode|YamlStyleConflictError|YamlComposerErrorCode|YamlFormattingOptions|YamlModificationError|YamlStringifyOptions|YamlLintRuleSetting|YamlLintWithheldFix|YamlModifyErrorCode|YamlLintDiagnostic|YamlParseErrorCode|YamlStringifyError|YamlLintFixReport|YamlLintInference|YamlScalarEncoded|YamlAliasEncoded|YamlLexErrorCode|YamlLintSeverity|YamlParseOptions|YamlVisitorEvent|YamlLintContext|YamlBoundCodec|YamlLintConfig|YamlMapEncoded|YamlParseError|YamlSeqEncoded|YamlDirective|YamlErrorCode|YamlRangeLike|YamlTokenKind|YamlSegment|YamlScalar|YamlTokens|YamlAlias|YamlRange|YamlPair|YamlPath|YamlRule|YamlMap|YamlSeq)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\\\"']@effected/yaml[\\\"'].*)?$", "(^|[^A-Za-z0-9_.])(Yaml\\.(schema|fromString|allFromString|YamlFromString)|YamlDocument\\.schema|YamlLint\\.(run|fix|fixReport|resolveStrict|inferStrict)|YamlLintConfig\\.(default|relaxed|make)|StyleEvidence\\.(empty|combine|fromObservations|make)|YamlTokens\\.(tokenize|stream)|Yaml(Diagnostic|Document|Edit|Token)\\.(make|fields))([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `@effected/yaml` now exports nine namespaces in place of a flat list: `Yaml`, `YamlDiagnostic`, `YamlDocument`, `YamlEdit`, `YamlFormat`, `YamlLint`, `YamlNode`, `YamlToken` and `YamlVisitor`. Each is also a subpath, such as `import * as Yaml from "@effected/yaml/Yaml"`. The root exports the same nine names. Check them against the installed `.d.ts`.
- These calls keep their spelling: `Yaml.parse`, `.parseAll`, `.stringify` and their `Result` forms, `Yaml.stripComments`, `.equals`, `.equalsValue` and `.bind`; the four parse functions of `YamlDocument`; `YamlDiagnostic.fromRaw`, whose arguments change places, and `.isFatal`; `YamlEdit.applyAll`; `YamlVisitor.visit`; every function of `YamlFormat`; `YamlLint.builtins`, `.observe`, `.resolveLenient` and `.inferLenient`. So do the methods of a document or a node, such as `document.toValue()`.
- `Yaml.fromString()` with no options is the constant `Yaml.FromString`: drop the call's parentheses. With options, write `Yaml.schemaFromString(Schema.Unknown, options)`.
- `Yaml.allFromString(options)` takes the schema of one document first now. `Yaml.schemaAllFromString(Schema.Unknown, options)` does what it did, and `Yaml.schemaAllFromString(Target)` holds every document to `Target`, in place of a `Schema.decodeTo(Schema.Array(Target))` after it.
- `YamlDocument.schema()` with no options can be the constant `YamlDocument.FromString`. With options it is `YamlDocument.schemaFromString(options)`.
- `YamlDiagnostic`, `YamlDocument`, `YamlEdit`, `YamlNode` and `YamlToken` are namespaces now, each with a class, or for `YamlNode` a schema and a type, of its own name. Write both parts wherever that is meant: a type (`edits: ReadonlyArray<YamlEdit.YamlEdit>`), an `instanceof` and a schema. The members every `Schema.Class` supplies stay on the class: `YamlEdit.YamlEdit.make({ offset, length, content })`, `YamlDocument.YamlDocument.fields`. No pattern finds a type use, because the import keeps its spelling. The typecheck reports each one.
- `Yaml`, `YamlFormat`, `YamlLint`, `YamlTokens` and `YamlVisitor` were classes that held only functions. A type or an `instanceof` that named one has no replacement.
- The root no longer re-exports `@effected/source`. Add `@effected/source` to your dependencies and import each name from its module there: `import * as LineIndex from "@effected/source/LineIndex"`, where `LineBreaks` and the class sit too.
- A test that replaces a function with `vi.spyOn(YamlLint, "observe")` throws, because a module's exports cannot be changed. Mock the module it is imported from. `vi.mock("@effected/yaml/YamlLint", { spy: true })` fails while the module loads, because Vitest reads the `message` getter of `YamlStyleConflictError` with no instance behind it, so serve a spy on the one function: `vi.mock("@effected/yaml/YamlLint", async (importOriginal) => { const original = await importOriginal<typeof YamlLint>(); return { ...original, observe: vi.fn(original.observe) }; })`.
- No pattern finds a flat name read through a namespace import of the root or a dynamic `import("@effected/yaml")`. After `import * as Y from "@effected/yaml"`, the old `Y.YamlParseError` is `Y.Yaml.YamlParseError`, and `Y.Yaml.parse` stays. Nor does one find, in an import of several lines, a line that holds several names, such as `YamlParseError, YamlRange,`, or a line with one name that does not start with `Yaml`, such as `StyleEvidence,` or `LineIndex,`. The typecheck reports each.
- Every error keeps its fields and `_tag`, so `Effect.catchTag("YamlParseError", ...)` and the other three stay as they are. Every node keeps its `_tag`, and every class keeps its schema identifier, so a decode message or a generated schema that says `YamlLintConfig` still says it. Every span keeps its name. One message changes: the `MultiDocumentStream` diagnostic of a one-document read names `Yaml.schemaAllFromString` where it named `Yaml.allFromString`.
- `YamlCodec` of `@effected/config-file/yaml` does not change, and `YamlFrontmatter` of `@effected/markdown` changes only its specifier (entry `0234`). Every kit package that reads YAML loads the new subpaths, so upgrade `@effected/yaml` together with them.
- `PnpmWorkspaceFile.inferStyle` of `@effected/pnpm` returns the same options class, which is `Yaml.StringifyOptions` now.
- Where another entry names one of the old names, write the new name.
- Under esbuild, import the module subpath to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `Yaml.schema(target, options?)` | `Yaml.schemaFromString(target, options?)` |
| `Yaml.YamlFromString`, `Yaml.fromString()` | `Yaml.FromString` |
| `Yaml.fromString(options)` | `Yaml.schemaFromString(Schema.Unknown, options)` |
| `Yaml.allFromString(options?)` | `Yaml.schemaAllFromString(Schema.Unknown, options?)` |
| `YamlDocument.schema(options?)` | `YamlDocument.schemaFromString(options?)`, or `YamlDocument.FromString` |
| `YamlParseError`, `YamlStringifyError` | `Yaml.YamlParseError`, `Yaml.YamlStringifyError` |
| `YamlParseOptions`, `YamlStringifyOptions`, `YamlBoundCodec` | `Yaml.ParseOptions`, `Yaml.StringifyOptions`, `Yaml.BoundCodec` |
| `YamlDiagnostic`, `YamlDocument`, `YamlEdit`, `YamlToken` (the classes) | `YamlDiagnostic.YamlDiagnostic`, `YamlDocument.YamlDocument`, `YamlEdit.YamlEdit`, `YamlToken.YamlToken` |
| `YamlErrorCode`, `YamlLexErrorCode`, `YamlParseErrorCode` | `YamlDiagnostic.ErrorCode`, `YamlDiagnostic.LexErrorCode`, `YamlDiagnostic.ParseErrorCode` |
| `YamlComposerErrorCode`, `YamlStringifyErrorCode`, `YamlModifyErrorCode` | `YamlDiagnostic.ComposerErrorCode`, `YamlDiagnostic.StringifyErrorCode`, `YamlDiagnostic.ModifyErrorCode` |
| `YamlDirective` | `YamlDocument.Directive` |
| `YamlRange`, `YamlPath`, `YamlSegment` | `YamlEdit.Range`, `YamlEdit.Path`, `YamlEdit.Segment` |
| `YamlFormattingOptions` | `YamlFormat.FormatOptions` |
| `YamlRangeLike`, `YamlModificationError` | `YamlFormat.RangeLike`, `YamlFormat.YamlModificationError` |
| `YamlNode` (the schema and the type), `YamlScalar`, `YamlMap`, `YamlSeq`, `YamlPair`, `YamlAlias`, `ScalarStyle`, `ScalarChomp`, `CollectionStyle`, `QuoteStyle`, `QuoteCompat` | the same name in `YamlNode`: `YamlNode.YamlScalar` |
| `YamlScalarEncoded`, `YamlMapEncoded`, `YamlSeqEncoded`, `YamlAliasEncoded` | `YamlNode.ScalarEncoded`, `YamlNode.MapEncoded`, `YamlNode.SeqEncoded`, `YamlNode.AliasEncoded` |
| `YamlTokens.tokenize`, `YamlTokens.stream` | `YamlToken.tokenizeResult`, `YamlToken.stream` |
| `YamlTokenKind` | `YamlToken.Kind` |
| `YamlVisitorEvent` | `YamlVisitor.Event` |
| `YamlLint.run` | `YamlLint.lint` |
| `YamlLint.fix`, `YamlLint.fixReport` | `YamlLint.fixResult`, `YamlLint.fixReportResult` |
| `YamlLint.resolveStrict`, `YamlLint.inferStrict` | `YamlLint.resolveStrictResult`, `YamlLint.inferStrictResult` |
| `YamlLintConfig`, `YamlLintRuleSetting` | `YamlLint.Config`, `YamlLint.RuleSetting` |
| `YamlLintConfig.default`, `YamlLintConfig.relaxed` | `YamlLint.defaultConfig`, `YamlLint.relaxedConfig` |
| `YamlRule`, `YamlLintContext`, `LintLine` | `YamlLint.Rule`, `YamlLint.Context`, `YamlLint.Line` |
| `YamlLintDiagnostic`, `YamlLintSeverity` | `YamlLint.Diagnostic`, `YamlLint.Severity` |
| `YamlLintFixReport`, `YamlLintWithheldFix`, `YamlLintWithheldReason`, `YamlLintInference` | `YamlLint.FixReport`, `YamlLint.WithheldFix`, `YamlLint.WithheldReason`, `YamlLint.Inference` |
| `StyleEvidence.empty`, `.combine`, `.fromObservations` | `YamlLint.emptyEvidence`, `YamlLint.combineEvidence`, `YamlLint.fromObservations` |
| `StyleEvidence`, `StyleVote`, `StyleFloor`, `StyleObservation`, `StyleVoteTally`, `StyleFloorTally`, `StyleConflict`, `YamlStyleConflictError` | the same name in `YamlLint`: `YamlLint.StyleEvidence` |
| `LineIndex`, `LineIndexOptions`, `LineBreaks` | the module itself, `LineIndex.Options`, `LineIndex.LineBreaks` of `@effected/source/LineIndex` |
| `SourceDiagnostic`, `SourceLocation` | `SourceDiagnostic.SourceDiagnostic`, `SourceDiagnostic.SourceLocation` of `@effected/source/SourceDiagnostic` |
| `SourceIndex`, `SourcePosition`, `SourceRange`, `SourceSpan` | the same name in its own module: `SourceSpan.SourceSpan` of `@effected/source/SourceSpan` |
