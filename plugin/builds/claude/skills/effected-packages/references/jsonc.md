# @effected/jsonc

JSONC (JSON with comments) parse/edit/format as Effect schemas: parse to values or an AST, strip comments offset-preservingly, compute byte-minimal edits, format, modify by path, visit as a `Stream`. No IO: peers only on `effect`, with two regular dependencies, `@effected/source` and `@effected/telemetry`; the engine is a vendored, hardened port of Microsoft's `jsonc-parser`.

## Import

```ts
import { Jsonc, JsoncEdit, JsoncFingerprint, JsoncFormat, JsoncNode, JsoncVisitor } from "@effected/jsonc";
```

One namespace per module. `JsoncNode` and `JsoncEdit` each hold a class of the same name, so a type annotation, an `instanceof` or a schema field names both parts: `node: JsoncNode.JsoncNode`, `edits: ReadonlyArray<JsoncEdit.JsoncEdit>`. Options, errors and types are members too: `Jsonc.ParseOptions`, `Jsonc.JsoncParseError`, `JsoncEdit.FormattingOptions`, `JsoncNode.Path`. `Schema.Class` supplies a class's own `make` and `fields`, so those are `JsoncEdit.JsoncEdit.make({ offset, length, content })` and `Jsonc.ParseOptions.make({ disallowComments: true })`.

Rolldown drops the members you do not use from a root import. Under esbuild, import the module subpath (`import * as Jsonc from "@effected/jsonc/Jsonc"`) to get the same.

## Core API

- **`Jsonc`** — `parse(text, options?)` → `Effect<unknown, Jsonc.JsoncParseError>` (error-recovering; aggregates all parse errors into one typed failure); `parseTree(text, options?)` → `Effect<Option<JsoncNode.JsoncNode>, Jsonc.JsoncParseError>`; `parseResult`, `parseTreeResult` and `stringifyResult` are their synchronous `Result` forms and that of `stringify(value, options?)`; `stripComments(text, replaceCh?)` (pure); `equals`/`equalsValue` (pure, key-order-independent). Codecs: `Jsonc.schemaFromString(Target, options?)` decodes a JSONC string straight into your schema, or into `unknown` under your options with `Schema.Unknown` as the target; `Jsonc.FromString` is the constant between a JSONC string and `unknown` under the default options; `Jsonc.bind(Target)` is `{ schema, decode, encode }`. `Jsonc.ParseOptions` fields: `disallowComments` (default `false`), `allowTrailingComma` (default `true` — deliberately diverges from Microsoft's parser default of `false`), `allowEmptyContent` (default `false`; when `true`, empty/whitespace/comment-only input decodes to `Option.none()` from `parseTree` instead of failing).
- **`Jsonc.ParseErrorDetail`** — one entry of a `Jsonc.JsoncParseError`'s `errors`: `code`, `offset`, `length` and zero-based `line`/`character`. It satisfies `@effected/source`'s `SourceLocation` (not `SourceDiagnostic`: no `message`), so a consumer written over that interface reads it directly. Its lines count U+2028 and U+2029 as breaks, inside a string too (where both are ordinary content), for parity with `jsonc-parser`, where an LSP client does not; rebuild LSP positions from `offset` with `LineIndex.make(text).positionAt(offset)` when you need them.
- **`JsoncNode.JsoncNode`** — recursive AST class (no parent pointers), with the methods `find(path)`, `findAtOffset(offset)`, `pathAt(offset)`, `toValue()`. Absence is `Option`, never an error.
- **The edit pipeline** — structurally parallel to yaml's:
  - **`JsoncEdit.JsoncEdit`** (`offset`, `length`, `content`) + `JsoncEdit.applyAll(text, edits)` — a pure, non-mutating text-splice applier; every offset is one of `text`, whatever the other edits do. It throws on overlapping edits and on an edit outside `text` (a negative or non-integer `offset` or `length`, or an end past `text.length`), so apply edits to the text they were computed from.
  - **`JsoncFormat.format`** — `format(text, range?, options?)` → `ReadonlyArray<JsoncEdit.JsoncEdit>` (pure, total — never fails, even on malformed input); `formatToString(text, range?, options?)` composes `applyAll ∘ format`. `range?: JsoncEdit.Range` (`offset`/`length`) restricts formatting to a sub-region.
  - **`JsoncEdit.FormattingOptions`** — `tabSize` (default `2`), `insertSpaces` (default `true`), `eol` (the default of `format` is the most common break of the whole document, as `LineEnding.detect` in `@effected/source` reads it, `"\n"` when it has no break, and a `range` does not narrow it; `modify` takes the document's first break), `insertFinalNewline` (default `false`), `keepLines` (preserve existing blank lines/line breaks instead of collapsing to canonical `eol`; default `false`). `JsoncEdit.FormattingOptionsLike` is the type accepted at call sites — either a constructed `JsoncEdit.FormattingOptions` instance or a structurally-matching plain literal (`{ insertSpaces: false, tabSize: 2 }`) — so callers of `JsoncFormat.format` and of `JsoncFormat.modify`'s `formattingOptions` field don't need to construct the class for the common case.
  - **`JsoncFormat.modify`** — `modify(text, path, value, options?)` → `Effect<ReadonlyArray<JsoncEdit.JsoncEdit>, JsoncFormat.JsoncModificationError | Jsonc.JsoncStringifyError>`, with the synchronous `modifyResult` twin it is defined over. Values serialize through `Jsonc.stringifyResult`, so a circular, `bigint`, function or symbol value fails `Jsonc.JsoncStringifyError` (no `path` field — re-attach the one you passed); a navigation mismatch still wins over an unserializable value. `@effected/yaml`'s `YamlFormat.modify` refuses a function or symbol the same way (`UnrepresentableValue`), but a `bigint` is representable in YAML and renders bare there. `value === undefined` deletes the target (including its surrounding comma): an entry with its line to itself takes the line, and a container left with nothing in it collapses to `{}` or `[]`. A delete removes the comments inside its cut: those between the entry's key and its comma and, for an entry after the first, everything back to the preceding comma, which takes in a comment trailing the previous member. Other comments stay. A missing insertion target appends after the last property/element, or directly after the sibling named by `options.insertAfter` (appended when absent, ignored on a replace); `path: []` replaces the whole document. A missing object ancestor fails unless `options.createParents` is set; a wrong-typed ancestor and a numeric segment under a missing ancestor fail either way. With `createParents`, `insertAfter` places the outermost created key, and the sibling is looked up in the deepest existing object: `["catalogs", "silk", "effect"]` with `insertAfter: "workspaces"` puts `catalogs` directly after `workspaces`. Generated text lands at its position in the document: a new member lines up with the sibling it follows and leaves that sibling's trailing comment with it, which can take two edits (apply with `JsoncEdit.applyAll`), a member of an empty container sits one unit in from the container's line, and a replaced value is indented to its member's line. An inline container keeps a plain shape: `{ "a": 1, "b": 2 }` after `a` gives `{ "a": 1,\n  "k": 9, "b": 2 }`. `options?.formattingOptions: JsoncEdit.FormattingOptionsLike` sets the indentation unit (`tabSize`, `insertSpaces`) and `eol` of ONLY the inserted/replaced content, and does not reformat the rest of the document; `tabSize` and `insertSpaces` decide the unit together, so giving either stops the document being consulted for it. With neither, the unit comes from the document's first indented line (two spaces when there is none), and `eol` when left out comes from its first line break. `JsoncFormat.JsoncModificationError` carries typed `path`/`expected` (`"object" | "array"`)/`depth` fields — never a collapsed `reason` string.
- **`JsoncFingerprint`** — RFC 8785 canonical JSON and SHA-256 content fingerprints: `canonicalizeResult(value, options?)` / `canonicalize`, `hash(value, options?)` (core `Digest.Digest` from `effect/crypto` in `R`; `hashText`'s error channel is `never`) and `hashResult(value, digest, options?)` (a caller-supplied `JsoncFingerprint.Digest`, no fiber), plus `hashText` / `hashTextResult` for raw text. Strict by default: `undefined`, `bigint`, non-finite numbers, lone surrogates and non-plain objects (a `Date` included) fail `JsoncFingerprint.JsoncCanonicalizeError` with a JSON-pointer `path`. `JsoncFingerprint.CanonicalizeOptions` relaxes one value kind at a time — `bigint: "number"` (bare decimal literal; it matches the `number` of the same value only for a safe integer, since past 2^53 a `number` writes its shortest round-trip digits and from `1e21` exponent notation), `undefined: "omit"` (members dropped, array elements `null`, as `JSON.stringify`), `nonFinite: "null"`, `toJSON: "date"` (a `Date` only) or `"all"` (any object, as `JSON.stringify`) — and every rule is inert on plain JSON, so existing strict digests never move. Prefer `"date"` over `"all"`: an Effect data type's `toJSON` is a debug rendering.
- **`JsoncVisitor`** — SAX-style `visit(text)` → `Stream<JsoncVisitor.Event>`; malformed input surfaces as an error *event*, not a stream failure.

## Usage

```ts
import { Jsonc } from "@effected/jsonc";
import { Effect, Schema } from "effect";

const Config = Schema.Struct({ port: Schema.Number });
const ConfigFromString = Jsonc.schemaFromString(Config);

const program = Effect.gen(function* () {
  return yield* Schema.decodeUnknownEffect(ConfigFromString)('{ "port": 3000 // dev\n }');
});
```

Format-preserving edit of one field in a JSONC config file — the shape any tool that rewrites a single value (a version bump, a flag toggle) without disturbing comments or layout reaches for; a same-value edit round-trips to the identical text, so compare before writing:

```ts
import { JsoncEdit, JsoncFormat } from "@effected/jsonc";
import { Effect } from "effect";

const setField = (
  text: string,
  path: ReadonlyArray<string | number>,
  value: unknown,
): Effect.Effect<string | undefined, never> =>
  JsoncFormat.modify(text, path, value, {
    formattingOptions: JsoncEdit.FormattingOptions.make({ insertSpaces: true, tabSize: 2, eol: "\n" }),
  }).pipe(
    Effect.map((edits) => JsoncEdit.applyAll(text, edits)),
    Effect.map((updated) => (updated === text ? undefined : updated)),
    // A path that can't be navigated (parent missing, or not an object/array)
    // reports "nothing to change" instead of failing the caller.
    Effect.catchTag("JsoncModificationError", () => Effect.succeed(undefined)),
  );

const source = '{\n  "version": "1.0.0" // managed by CI\n}\n';
const updated = Effect.runSync(setField(source, ["version"], "1.1.0"));
```

## Testing machinery

None exported.

## Gotchas

- Only the space, tab, line feed and carriage return count as white space between tokens. A no-break space, vertical tab, form feed, U+2028 or U+2029 there, or a second byte order mark, is an `InvalidCharacter` error at its position; one leading mark is skipped. A `//` comment ends at U+2028 or U+2029 as it does at a line break, and that character is then refused. `JsoncFormat.format` replaces such a character when it rewrites the gap holding it, so formatting can repair a refused file. `JsoncFormat.modify` leaves one in place outside the span it replaces.
- `Jsonc.schemaFromString(Target, options)` returns a FRESH schema per call, and v4 derivation caches by reference — bind the produced schema to a `const`; use `Jsonc.FromString` for `unknown` under the default options.
- `allowTrailingComma` defaults to `true`.
- `equals`/`equalsValue` return `false` whenever either side has parse errors — malformed input is never equal to anything, including itself.
- Nesting depth is capped at 256 across all five surfaces (parse, walkers, equals, visitor, modify); the cap fails through the typed error channel, never a `RangeError`.
- `JsoncFormat.modify`'s `formattingOptions` only shapes the NEW text it inserts or replaces, and is optional: the document's own unit and line ending are inferred without it. It is not a whole-document reformat; pair with `JsoncFormat.formatToString` if you need that too.
