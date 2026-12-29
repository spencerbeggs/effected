# @effected/yaml

YAML 1.2 parsing, editing and formatting as Effect schemas. Inputs are strings; outputs are values, documents, edits, streams or typed errors. No IO: peers only on `effect`, with one regular dependency on the dependency-free `@effected/source` for positions; the lex→CST→compose→stringify engine is vendored from the `yaml` npm package with attribution — never add `yaml` itself as a dependency alongside it.

## Import

```ts
import { Yaml, YamlDocument, YamlFormat, YamlNode, YamlStringifyOptions, YamlVisitor } from "@effected/yaml";
```

Single entrypoint; no subpaths.

## Parsing outside Effect

**`Yaml.parseResult(text, options?)` is the synchronous entry point**: it returns
`Result<unknown, YamlParseError>` with no runtime, for a plain test, a script or
a hook. `Yaml.parseAllResult` is its multi-document form, and the only
one for a stream: a second document fails `Yaml.parseResult`. `Yaml.parse` is the
same parse lifted into `Effect`, so never write `Effect.runSync(Yaml.parse(...))`
to get a value synchronously.

```ts
import { Yaml } from "@effected/yaml";
import { Result } from "effect";

const parsed = Yaml.parseResult("name: Alice");
if (Result.isSuccess(parsed)) {
  console.log(parsed.success);
}
```

## Core API

- **`Yaml`** (facade) — `parse(text, options?)` / `parseAll(text, options?)` → `Effect<unknown, YamlParseError>`, with the synchronous twins `parseResult` / `parseAllResult` → `Result`; `stringify(value, options?)` → `Effect<string, YamlStringifyError>`; `stripComments`, `equals`/`equalsValue` (pure). Schema factories `Yaml.schema(Target, options?)`, `Yaml.fromString(options?)`, `Yaml.allFromString(options?)`, and the pre-bound `Yaml.YamlFromString` singleton. `YamlParseOptions` fields: `strict` (default `true`), `maxAliasCount` (default `100` — the alias-expansion denial-of-service guard), `uniqueKeys` (default `true`).
- **`YamlStringifyOptions`** — construct with `YamlStringifyOptions.make({ ... })` (never `new`). Fields: `indent` (default `2`), `lineWidth` (default `80`; `0` disables wrapping), `defaultScalarStyle` (`"plain" | "single-quoted" | "double-quoted" | "block-literal" | "block-folded"`, default `"plain"`), `defaultCollectionStyle` (`"block" | "flow"`, default `"block"`), `sortKeys` (default `false`), `finalNewline` (default `true`), `forceDefaultStyles` (default `false`), and **`indentSequences`** (default `false`) — controls how a block sequence nested under a mapping key is presented: `false` emits it at the key's own column (the kit's byte-compatible legacy form), `true` indents it one level, matching the upstream `yaml` npm package's default output. Top-level sequences stay at column zero either way. `indent` is the width under a mapping key; the later lines of a list entry stand two columns past its `-` at every width.
- **`YamlDiagnostic`** — structured diagnostics (errors AND warnings as data) with staged code unions (`YamlLexErrorCode`, `YamlComposerErrorCode`, `YamlModifyErrorCode`, `YamlParseErrorCode`, `YamlStringifyErrorCode`). `YamlStringifyErrorCode` is `CircularReference | UnrepresentableObject | UnrepresentableValue`: `Yaml.stringify` writes a valid `Date` as its quoted ISO 8601 string, and fails typed on any other object that is not a plain object or an array (`UnrepresentableObject`: a `Map`, a `Set`, a class instance) and on a function or symbol (`UnrepresentableValue`), anywhere in the value. `YamlModifyErrorCode` carries the same codes, and `NestingDepthExceeded`. Convert first: `Object.fromEntries(map)`, `[...set]`, `Schema.encodeSync` for a schema class. A cyclic hand-built AST handed to `YamlDocument#stringify` fails `CircularReference` on the first re-entry, not `NestingDepthExceeded` at the depth cap.
- **`YamlDocument`** (`parse`/`parseAll` with `parseResult`/`parseAllResult` sync twins; instance `stringify` with a `stringifyResult` twin) / **`YamlNode`** family (`YamlScalar`, `YamlMap`, `YamlSeq`, `YamlPair`, `YamlAlias`) — error-tolerant full AST carrying recovered `errors`/`warnings`. A node's `offset`/`length` spans its value only, never its tag or anchor; read those from `tagRange`/`anchorRange` (on scalars, maps and sequences read from source) instead of re-lexing, and a scalar's text as written (`0.10`, not `0.1`) with `YamlScalar.sourceText(text)`. An empty tagged or anchored scalar (`a: !!null`) is zero-length right after its last property.
- **`YamlEdit`** + `applyAll`, **`YamlFormat`** (`format`/`formatToString`, comment- and whitespace-preserving; `modify`/`modifyToString`, structural path-targeted edits, with `modifyResult`/`modifyToStringResult` sync twins; a replacement value's depth budget counts from the document root, so it shrinks with the path) — the edit pipeline, structurally parallel to jsonc's. **`YamlFormattingOptions`** derives every `YamlStringifyOptions` field (including `indentSequences`) plus `preserveComments` (default `true`) and `range` (restrict edits to a region). `YamlFormat.modify`/`modifyToString` take a bare `YamlStringifyOptions` (not `YamlFormattingOptions` — there is no range to restrict for a path-targeted edit) and lower the replacement value exactly as `Yaml.stringify` does: an array becomes a block sequence, a plain object a block mapping (both in flow style when written into a flow collection), a `Date` its quoted ISO string, a `bigint` renders bare (`a: 10`, keeping a hex or octal source spelling), `undefined` becomes `null`, any other object fails `YamlModificationError` with `UnrepresentableObject`, and a function or symbol with an `UnrepresentableValue` diagnostic — the typed refusal jsonc's modifier makes for the same values. `YamlModificationError` carries `path`/`diagnostics: ReadonlyArray<YamlDiagnostic>` — never a collapsed `reason` string.
- **`YamlLint`** — `run(text, rules, config)` → findings sorted by position; `fix(text, rules, config)` → `Result<string, YamlParseError>`; `fixReport(...)` → `Result<YamlLintFixReport, YamlParseError>` (`{ text, applied, withheld }`); `builtins` is the rule catalog and `YamlLintConfig.default` its preset. **A fix never changes what the text parses to.** `fix` composes its output again and withholds any fix that changed a value, an anchor, an alias or a tag in any document, so it is safe to write the result back without re-checking it. A withheld fix stays a finding of `run`, and `fixReport` names it with a reason: `"overlap"` (an earlier fix took the span), `"value-change"`, or `"unverified"` (the re-parse budget of 128 trials ran out). This binds a custom rule too: a fix that rewrites content (`TODO` to `DONE`) is withheld, so apply a content edit with `YamlEdit.applyAll` instead. `fix` fails with `YamlParseError` only when the first document has a fatal parse error.
- **`YamlVisitor`** — SAX-style `Stream<YamlVisitorEvent>`; diagnostics surface as `Error` events, never a stream failure.
- **Positions: `LineIndex`** (the module namespace re-exported from `@effected/source`, so `LineIndex.make` builds one and `LineIndex.LineIndex` names the class; with `LineBreaks`, `LineIndexOptions`, `SourcePosition`, `SourceSpan`, `SourceRange`, `SourceLocation`, `SourceDiagnostic`) — every `line`/`character` the package reports is a `LineIndex` position: zero-based, UTF-16 code units, U+2028/U+2029 NOT line breaks. `YamlDiagnostic`, `YamlToken`, `YamlLintContext.lines` and lint findings all use `LineIndex.make(text).positionAt(offset)` (`\n` / `\r\n` / bare `\r`), and the parser breaks lines at a bare `\r` too, so a bare-CR document parses and lints as its LF twin. To convert your own offsets over a parsed text, or an LSP `Position`/`Range` back (`offsetAt`, `rangeOf`), build `LineIndex.make(text)` once and query it — never hand-roll the loop. `YamlDiagnostic.fromRaw(raw, text | SourceIndex)` takes a prebuilt index, typed as the structural `SourceIndex` (also re-exported) so a second installed copy's `LineIndex` is accepted. `YamlDiagnostic` satisfies `SourceDiagnostic<YamlErrorCode>`, `YamlToken` satisfies `SourceLocation`.

## Usage

```ts
import { Yaml } from "@effected/yaml";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  return yield* Yaml.parse("name: Alice\ntags:\n  - a\n  - b");
});
```

```ts
// duplicate keys fail by default; opt out explicitly
const value = Effect.runSync(Yaml.parse("a: 1\na: 2", YamlParseOptions.make({ uniqueKeys: false })));
```

Parse → mutate the plain value → stringify round-trip for a YAML config file, run from a synchronous context (e.g. a lint-staged hook) with `Yaml.parseResult` and a `Result` check:

```ts
import { Yaml, YamlStringifyOptions } from "@effected/yaml";
import { Effect, Result } from "effect";

interface WorkspaceConfig {
  packages?: string[];
  [key: string]: unknown;
}

const STRINGIFY_OPTIONS = YamlStringifyOptions.make({ indent: 2, lineWidth: 0 });

function updatePackagesList(source: string, packages: ReadonlyArray<string>): string {
  const parsed = Yaml.parseResult(source);
  if (Result.isFailure(parsed)) {
    throw new Error(`Invalid YAML: ${parsed.failure.message}`);
  }
  const config = { ...(parsed.success as WorkspaceConfig), packages: [...packages].sort() };
  return Effect.runSync(Yaml.stringify(config, STRINGIFY_OPTIONS));
}
```

## Testing machinery

None exported (the yaml-test-suite compliance harness is internal CI, not shipped).

## Gotchas

- Duplicate keys fail by default (`uniqueKeys: true`).
- A mapping or a list used as a key (`{a: 1}: 2`, or an alias of one) has no place in a plain value: every function that reads one fails with a `CollectionKey` diagnostic at the key. An unquoted template key such as `{{ name }}: x` is one too: quote it. `YamlDocument.parse` represents the key as a node; `toValue()` on a document or a node cannot fail and writes it as `""`.
- **Every function that reads one document fails on a stream of several**, with a `MultiDocumentStream` diagnostic at the second document and a message that names what reads them all: `Yaml.parse`, `Yaml.schema`, `Yaml.bind`, the string codec, `YamlDocument.parse`. For a Kubernetes manifest or a `pnpm-lock.yaml`, use `Yaml.parseAll` or `YamlDocument.parseAll`. `YamlFormat.format` and `YamlLint` take a stream.
- White space is the space and the tab only. A plain value loses those at its ends and keeps everything else: a no-break space, U+2028 or U+3000 pasted beside a key or a value is part of it. A byte order mark is skipped where a document starts and is content anywhere else.
- `defaultScalarStyle` is a preference: a string that style cannot hold, such as one with a control character or one in a flow collection under a block style, is written double-quoted so that it reads back.
- Per-node comments (`commentBefore`, `comment`, `spaceBefore` on every scalar, collection and alias) round-trip through the node path — `YamlDocument#stringify` and `YamlFormat`. The value path has no nodes to carry them: `Yaml.parse` → `Yaml.stringify` works on plain values and emits no comments.
- Removing a key or an item with `YamlFormat.modify(text, path, undefined)` removes the comment above it too, except at the top of the document: what stands above the first key or item is the header, and stays.
- Replacing one scalar with another through `YamlFormat.modify` changes that scalar only. Every other edit writes the document again: spacing is normalized, while comments and CRLF line ends stay (a mixed file takes the break most of its lines end with). The header stays at the top, except above a root `{…}` or `[…]` with no `---`: adding an entry there writes it inside the brackets, above the first entry.
- `indentSequences` defaults to `false`: a block sequence nested under a mapping key sits at the key's own column, not indented one level under it. Code migrating from another YAML stringifier that indents sequences by default needs `{ indentSequences: true }` to match its byte output.
- Adversarial input (including billion-laughs alias bombs) fails through typed errors — the alias-expansion budget guards materialization, not just input depth; composer nesting caps at 256. A document past it reports that one error and nothing else, and reading stops there: `parseAll` reads no later document.
- The largest package in the kit: importing it pulls the full vendored engine; there are no partial entrypoints. Weigh that in bundle-sensitive consumers.
- Schema factories return fresh instances per call — bind to a `const`, or use `Yaml.YamlFromString`.
