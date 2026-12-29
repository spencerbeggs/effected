# @effected/jsonc

JSONC (JSON with comments) parse/edit/format as Effect schemas: parse to values or an AST, strip comments offset-preservingly, compute byte-minimal edits, format, modify by path, visit as a `Stream`. No IO: peers only on `effect`, with two regular dependencies, `@effected/source` and `@effected/telemetry`; the engine is a vendored, hardened port of Microsoft's `jsonc-parser`.

## Import

```ts
import { Jsonc, JsoncEdit, JsoncFormatter, JsoncFormattingOptions, JsoncModifier, JsoncNode, JsoncVisitor } from "@effected/jsonc";
```

Single entrypoint; no subpaths.

## Core API

- **`Jsonc`** (facade) — `parse(text, options?)` → `Effect<unknown, JsoncParseError>` (error-recovering; aggregates all parse errors into one typed failure); `parseTree(text, options?)` → `Effect<Option<JsoncNode>, JsoncParseError>`; `stripComments(text, replaceCh?)` (pure); `equals`/`equalsValue` (pure, key-order-independent). Schema factories: `Jsonc.fromString(options?)` decodes a JSONC string to `unknown`; `Jsonc.schema(Target, options?)` decodes straight into your schema; `Jsonc.JsoncFromString` is the pre-bound default-options singleton. `JsoncParseOptions` fields: `disallowComments` (default `false`), `allowTrailingComma` (default `true` — deliberately diverges from Microsoft's parser default of `false`), `allowEmptyContent` (default `false`; when `true`, empty/whitespace/comment-only input decodes to `Option.none()` from `parseTree` instead of failing).
- **`JsoncParseErrorDetail`** — one entry of `JsoncParseError.errors`: `code`, `offset`, `length` and zero-based `line`/`character`. It satisfies `@effected/source`'s `SourceLocation` (not `SourceDiagnostic`: no `message`), so a consumer written over that interface reads it directly. Its lines count U+2028 and U+2029 as breaks, inside a string too (where both are ordinary content), for parity with `jsonc-parser`, where an LSP client does not; rebuild LSP positions from `offset` with `LineIndex.make(text).positionAt(offset)` when you need them.
- **`JsoncNode`** — recursive AST class (no parent pointers): `find(path)`, `findAtOffset(offset)`, `pathAt(offset)`, `toValue()`. Absence is `Option`, never an error.
- **The edit pipeline** — structurally parallel to yaml's:
  - **`JsoncEdit`** (`offset`, `length`, `content`) + `JsoncEdit.applyAll(text, edits)` — a pure, non-mutating text-splice applier; edits apply in reverse-offset order so earlier offsets stay valid.
  - **`JsoncFormatter`** — `format(text, range?, options?)` → `ReadonlyArray<JsoncEdit>` (pure, total — never fails, even on malformed input); `formatToString(text, range?, options?)` composes `applyAll ∘ format`. `range?: JsoncRange` (`offset`/`length`) restricts formatting to a sub-region.
  - **`JsoncFormattingOptions`** — `tabSize` (default `2`), `insertSpaces` (default `true`), `eol` (the formatter's default is the most common break of the whole document, as `LineEnding.detect` in `@effected/source` reads it, `"\n"` when it has no break, and a `range` does not narrow it; `JsoncModifier` takes the document's first break), `insertFinalNewline` (default `false`), `keepLines` (preserve existing blank lines/line breaks instead of collapsing to canonical `eol`; default `false`). `JsoncFormattingOptionsLike` is the type accepted at call sites — either a constructed `JsoncFormattingOptions` instance or a structurally-matching plain literal (`{ insertSpaces: false, tabSize: 2 }`) — so callers of `JsoncFormatter` and of `JsoncModifier.modify`'s `formattingOptions` field don't need to construct the class for the common case.
  - **`JsoncModifier`** — `modify(text, path, value, options?)` → `Effect<ReadonlyArray<JsoncEdit>, JsoncModificationError | JsoncStringifyError>`, with the synchronous `modifyResult` twin it is defined over. Values serialize through `Jsonc.stringifyResult`, so a circular, `bigint`, function or symbol value fails `JsoncStringifyError` (no `path` field — re-attach the one you passed); a navigation mismatch still wins over an unserializable value. `@effected/yaml`'s `YamlFormat.modify` refuses a function or symbol the same way (`UnrepresentableValue`), but a `bigint` is representable in YAML and renders bare there. `value === undefined` deletes the target (including its surrounding comma): an entry with its line to itself takes the line, and a container left with nothing in it collapses to `{}` or `[]`. A delete removes the comments inside its cut: those between the entry's key and its comma and, for an entry after the first, everything back to the preceding comma, which takes in a comment trailing the previous member. Other comments stay. A missing insertion target appends after the last property/element, or directly after the sibling named by `options.insertAfter` (appended when absent, ignored on a replace); `path: []` replaces the whole document. A missing object ancestor fails unless `options.createParents` is set; a wrong-typed ancestor and a numeric segment under a missing ancestor fail either way. With `createParents`, `insertAfter` places the outermost created key, and the sibling is looked up in the deepest existing object: `["catalogs", "silk", "effect"]` with `insertAfter: "workspaces"` puts `catalogs` directly after `workspaces`. Generated text lands at its position in the document: a new member lines up with the sibling it follows and leaves that sibling's trailing comment with it, which can take two edits (apply with `JsoncEdit.applyAll`), a member of an empty container sits one unit in from the container's line, and a replaced value is indented to its member's line. An inline container keeps a plain shape: `{ "a": 1, "b": 2 }` after `a` gives `{ "a": 1,\n  "k": 9, "b": 2 }`. `options?.formattingOptions: JsoncFormattingOptionsLike` sets the indentation unit (`tabSize`, `insertSpaces`) and `eol` of ONLY the inserted/replaced content, and does not reformat the rest of the document; `tabSize` and `insertSpaces` decide the unit together, so giving either stops the document being consulted for it. With neither, the unit comes from the document's first indented line (two spaces when there is none), and `eol` when left out comes from its first line break. `JsoncModificationError` carries typed `path`/`expected` (`"object" | "array"`)/`depth` fields — never a collapsed `reason` string.
- **`JsoncFingerprint`** — RFC 8785 canonical JSON and SHA-256 content fingerprints: `canonicalizeResult(value, options?)` / `canonicalize`, `hash(value, options?)` (core `Digest.Digest` from `effect/crypto` in `R`; `hashText`'s error channel is `never`) and `hashResult(value, digest, options?)` (a caller-supplied `JsoncDigest`, no fiber), plus `hashText` / `hashTextResult` for raw text. Strict by default: `undefined`, `bigint`, non-finite numbers, lone surrogates and non-plain objects (a `Date` included) fail `JsoncCanonicalizeError` with a JSON-pointer `path`. `JsoncCanonicalizeOptions` relaxes one value kind at a time — `bigint: "number"` (bare decimal literal; it matches the `number` of the same value only for a safe integer, since past 2^53 a `number` writes its shortest round-trip digits and from `1e21` exponent notation), `undefined: "omit"` (members dropped, array elements `null`, as `JSON.stringify`), `nonFinite: "null"`, `toJSON: "date"` (a `Date` only) or `"all"` (any object, as `JSON.stringify`) — and every rule is inert on plain JSON, so existing strict digests never move. Prefer `"date"` over `"all"`: an Effect data type's `toJSON` is a debug rendering.
- **`JsoncVisitor`** — SAX-style `visit(text)` → `Stream<JsoncVisitorEvent>`; malformed input surfaces as an error *event*, not a stream failure.

## Usage

```ts
import { Jsonc } from "@effected/jsonc";
import { Effect, Schema } from "effect";

const Config = Schema.Struct({ port: Schema.Number });
const ConfigFromJsonc = Jsonc.schema(Config);

const program = Effect.gen(function* () {
  return yield* Schema.decodeUnknownEffect(ConfigFromJsonc)('{ "port": 3000 // dev\n }');
});
```

Format-preserving edit of one field in a JSONC config file — the shape any tool that rewrites a single value (a version bump, a flag toggle) without disturbing comments or layout reaches for; a same-value edit round-trips to the identical text, so compare before writing:

```ts
import { JsoncEdit, JsoncFormattingOptions, JsoncModifier } from "@effected/jsonc";
import { Effect } from "effect";

const setField = (
  text: string,
  path: ReadonlyArray<string | number>,
  value: unknown,
): Effect.Effect<string | undefined, never> =>
  JsoncModifier.modify(text, path, value, {
    formattingOptions: JsoncFormattingOptions.make({ insertSpaces: true, tabSize: 2, eol: "\n" }),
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

- Only the space, tab, line feed and carriage return count as white space between tokens. A no-break space, vertical tab, form feed, U+2028 or U+2029 there, or a second byte order mark, is an `InvalidCharacter` error at its position; one leading mark is skipped. `JsoncFormatter` replaces such a character when it rewrites the gap holding it, so formatting can repair a refused file. `JsoncModifier` leaves it in place.
- `fromString(options)` / `schema(Target, options)` return a FRESH schema per call, and v4 derivation caches by reference — bind the produced schema to a `const`; use `Jsonc.JsoncFromString` for the default case.
- `allowTrailingComma` defaults to `true`.
- `equals`/`equalsValue` return `false` whenever either side has parse errors — malformed input is never equal to anything, including itself.
- Nesting depth is capped at 256 across all five surfaces (parse, walkers, equals, visitor, modifier); the cap fails through the typed error channel, never a `RangeError`.
- `JsoncModifier.modify`'s `formattingOptions` only shapes the NEW text it inserts or replaces, and is optional: the document's own unit and line ending are inferred without it. It is not a whole-document reformat; pair with `JsoncFormatter.formatToString` if you need that too.
