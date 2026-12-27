# @effected/toml

TOML parsing, editing and formatting as Effect schemas on a from-scratch engine (the one format package with no vendored code): parse to plain values or a byte-exact linear CST, compute comment-preserving edits, format, modify by path, visit as a `Stream`. Pure tier: peers only on `effect`, with two regular dependencies, the dependency-free `@effected/source` and `@effected/telemetry` (which itself depends only on `effect`).

The two directions target different spec versions on purpose: `parse` accepts the full **TOML 1.1.0** grammar, while `stringify` deliberately emits only **1.0.0** spellings (`src/index.ts:2`, `src/Toml.ts:27`). Every 1.0 document is valid 1.1, so the narrower output is portable to any consumer. Do not "fix" either side to match the other — the asymmetry is the design.

## Import

```ts
import { Toml, TomlDocument, TomlFormat, TomlVisitor } from "@effected/toml";
```

Single entrypoint; no subpaths.

## Core API

- **`Toml`** (facade) — `parse(text)` → `Effect<unknown, TomlParseError>`; `stringify(value, options?)` → `Effect<string, TomlStringifyError>`; schema factories `Toml.schema(target)`, `Toml.fromString`, and the `Toml.TomlFromString` singleton. `TomlStringifyOptions` has exactly one knob (`newline`); there is NO `TomlParseOptions` — TOML 1.1.0 parsing has no knobs (`src/Toml.ts:237`).
- **`TomlDocument`** — the lossless document: `parse` (sync twin `parseResult`), `schema()`, `toValue()` (sync twin `toValueResult()`), `stringify()`; carries `source`, `expressions`, `diagnostics`.
- **`TomlEdit`** + `applyAll`, **`TomlFormat`** (`format`/`formatToString` pure and total; `modify`/`modifyToString` → `Effect<_, TomlParseError | TomlModificationError>`, with `modifyResult`/`modifyToStringResult` sync twins) — edit vocabulary parity-identical in shape to jsonc/yaml.
- **`TomlFormat.insertTable(text, path, entries, options?)`** → `Effect<ReadonlyArray<TomlEdit>, TomlParseError | TomlModificationError>` (sync twin `insertTableResult`; `insertTableToString` / `insertTableToStringResult` apply the edit) — add a new `[path]` table without touching a byte of the rest of the file: the answer is ONE zero-length edit. `entries` is a plain object, rendered through the stringifier (nested plain objects become `[path.sub]`, arrays of plain objects `[[path.sub]]`). Missing parents are fine. Placement: after the last section of the deepest existing group sharing the new table's parent prefix (`[server.tls]` goes after `[server]` and whatever sits under it), falling back one segment at a time, and at the end of the document when no group exists; under an array of tables only the last element's sections count. It lands after the anchor's directly attached trailing comments (comment lines ended by a blank line or the end of the file); a comment run that runs straight into the next header belongs to that header and stays below the new table. One blank line on each side, none added where one already is. `TomlInsertTableOptions { after?, newline? }`: `after: ["a", "b"]` puts it after `[a.b]` and everything beneath it instead; `newline` overrides the document's dominant newline. Refusals are `TomlModificationError` with a diagnostic `code`: `TableRedefined` (the table exists), `ArrayOfTablesConflict`, `DuplicateKey` (a key of that name holds a value), `DottedKeyConflict` (a dotted-key table has the name, a parent holds a value, an empty `path`, an `after` naming no table), `InlineTableExtended` (a parent is an inline table), `NestingDepthExceeded`, and the stringifier's codes. The result is reparsed and the table looked up at `path` before it is returned. Use it instead of string-appending `[section]` text, and instead of `modify` when the table does not exist yet.
- **`TomlVisitor`** — `Stream<TomlVisitorEvent, TomlParseError>` (`TableStart`/`ArrayTableStart`/`KeyValue`/`Comment`).
- **Date-time value objects** — `TomlLocalDate`, `TomlLocalTime`, `TomlLocalDateTime`, `TomlOffsetDateTime`: four `Schema.Class`es with real Gregorian validation; none subclasses JS `Date`.
- **`TomlDiagnostic`** — `code`, `message`, `offset`/`length`, zero-based `line`/`character` (LSP line breaks: `\n`, `\r\n`, bare `\r`), five staged error-code unions. It satisfies `@effected/source`'s `SourceDiagnostic`, so an LSP server or annotation printer written over that interface reads it directly.
- **`describe({ content?: boolean })`** (`TomlDescribeOptions`), on `TomlParseError`, `TomlStringifyError`, `TomlModificationError` and `TomlDiagnostic` → one line of text. `content: false` renders the code and the 1-based position and quotes nothing: `TOML parse failed with 1 error: InvalidValue at 1:13`. A failure with no place in a document (every stringify failure, a new value `modify` cannot write) renders the code alone. The default is the `message` for the errors, and `code at line:character message` for a diagnostic.

## Usage

```ts
import { Toml } from "@effected/toml";
import { Effect } from "effect";

const program = Effect.gen(function* () {
 return yield* Toml.parse('title = "example"\n[owner]\nname = "Tom"\n');
});
```

```ts
// duplicate keys / table redefinition fail through the typed channel
const error = Effect.runSync(Effect.flip(Toml.parse("a = 1\na = 2\n")));
```

```ts
// a file the program did not choose: report where it failed, never what it holds
const program = Toml.parse(text).pipe(
 Effect.catchTag("TomlParseError", (error) => Effect.logError(`${path}: ${error.describe({ content: false })}`)),
);
```

Date-time values decode as one of four `Schema.Class`es depending on how much of the calendar the source string carries — never a JS `Date`:

```ts
import { Toml } from "@effected/toml";
import { Effect } from "effect";

const program = Effect.gen(function* () {
 const value = (yield* Toml.parse("built = 2024-01-15T10:30:00-05:00\n")) as { built: unknown };
 return value.built; // a TomlOffsetDateTime instance: { year, month, day, hour, minute, second, nanosecond, offsetMinutes }
});
```

```ts
import { TomlLocalDate } from "@effected/toml";

const date = new TomlLocalDate({ year: 2024, month: 1, day: 15 });
date.toString(); // "2024-01-15"
```

Streaming a document's structure without materializing the full parsed value:

```ts
import { TomlVisitor } from "@effected/toml";
import { Effect, Stream } from "effect";

const program = TomlVisitor.visit('[owner]\nname = "Tom"\n').pipe(
 Stream.runForEach((event) =>
  event._tag === "KeyValue" ? Effect.log(`${event.path.join(".")} = ${event.node.value._tag}`) : Effect.void,
 ),
);
```

Adding a table to a hand-edited file, keeping its comments and layout:

```ts
import { TomlFormat } from "@effected/toml";
import { Effect } from "effect";

const text = "[server]\nport = 1\n# dev only\n\n[client]\n";
const program = TomlFormat.insertTableToString(text, ["server", "tls"], { cert: "a.pem" });
// => '[server]\nport = 1\n# dev only\n\n[server.tls]\ncert = "a.pem"\n\n[client]\n'
const refused = Effect.flip(TomlFormat.insertTableToString(text, ["server"], {}));
// TomlModificationError, diagnostic.code "TableRedefined"
```

## Testing machinery

None exported (differential testing against `smol-toml` and the toml-test corpus is internal).

## Gotchas

- **An error's `message` quotes the source** (an invalid value, a number, a key), and so does `message` on each of its `diagnostics`. For a file the caller did not choose, report `error.describe({ content: false })`, and never log the error object, which still holds the quoted text. The `SchemaError` of `Toml.schema`, `bind` and `TomlFromString` includes the full message and has no `describe`: use `Toml.parse`, then decode the value.
- Integers split `number`/`bigint` at `±(2^53 − 1)`; 64-bit overflow fails `IntegerOutOfRange`.
- An integral float (`1.0`) stringifies as `1` — indistinguishable from an integer on round-trip; shared limitation of every JS TOML emitter, deliberately not papered over with a wrapper type.
- `U+FFFD` is rejected as `InvalidUtf8` on purpose (corpus-compliant deviation from RFC 3629) — do not "fix".
- `TomlEdit.applyAll` rejects overlapping edits as a defect, as jsonc's, yaml's and markdown's do.
- **A lone UTF-16 surrogate fails every write** with diagnostic code `LoneSurrogate` (in `TomlStringifyErrorCode` and `TomlErrorCode`): `Toml.stringify`/`stringifyResult`, the `TomlFromString`, `schema()` and `bind()` encodes, `TomlFormat.modify` and `insertTable`, and `@effected/config-file`'s `TomlCodec.stringify` (a `ConfigCodecError` whose `cause` is the `TomlStringifyError`). TOML text is UTF-8, which cannot encode one, and a raw write would silently become U+FFFD. A well-formed pair is fine. Strip or replace lone surrogates from untrusted strings before writing; an exhaustive `switch` over the stringify codes needs the new case. Parse refuses a raw one in its input with the same code, as a `TomlParseError`.
- Only genuinely recursive structures (arrays, inline tables) hit the 256 depth cap; table-header/dotted-key nesting is iterative and deliberately uncapped.
