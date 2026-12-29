---
type: Decision
title: "@effected/toml evaluated against core Toml"
description: "Keep @effected/toml as it is, because core's effect/encoding/Toml only reads, turns dates into strings or Date and refuses integers past 2^53; the price is 3.6 times the code and 2 to 4 times the reading time of a sound TOML 1.1 reader."
status: stable
tags:
  - architecture
  - bundle
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: core-toml
    resource: ../../.repos/effect/packages/effect/src/encoding/Toml.ts
  - id: core-toml-test
    resource: ../../.repos/effect/packages/effect/test/encoding/Toml.test.ts
  - id: core-stability
    resource: ../../.repos/effect/MIGRATION.md
  - id: kit-toml
    resource: ../../packages/toml/src/Toml.ts
  - id: kit-toml-format
    resource: ../../packages/toml/src/TomlFormat.ts
  - id: kit-toml-suite
    resource: ../../packages/toml/__test__/e2e/toml-test.e2e.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T03:51:17Z
x-okfit-integrity:
  generated:
    body: 84ed682e00b84133
  verified:
    by: human:spencer
    at: 2026-12-29T05:17:44Z
    content: adaf1c7527a71612
verified:
  - by: human:spencer
    at: 2026-12-29T05:17:44Z
---

# @effected/toml evaluated against core Toml

## Context

Effect 4.2.2 ships a TOML module of its own, `effect/encoding/Toml`. In this
document "core" means that module and "the kit" means
[`@effected/toml`](../modules/toml.md). The owner asked for a written
comparison of the two before the kit package is converted to the new module
shape, so that the package is converted only if it is worth keeping.

Core's module has one function, `parse`, which turns TOML text into a plain
JavaScript object.[^core-toml] It cannot write TOML. Core marks the module
`@stability unstable`, which Effect defines as allowing breaking changes in a
minor release.[^core-stability]

The kit package reads and writes, and adds a document that keeps every byte of
its source, edits to existing text, a formatter, an event stream, classes for
TOML's four kinds of date and time, and Effect `Schema` integration. Why it was
built that way is recorded in
[toml is a full-parity package](toml-full-parity-from-scratch.md).

## Decision

Keep the kit package. The owner accepted this recommendation on
2026-12-28.[^owner-ruling] Kit packages that only read through it are not moved
to core in this rewrite. The evaluation found nothing in the
package to fix.

The kit package costs about 3.6 times the code of core's module and takes 2 to 4
times as long to read a file, and every program that bundles it pays.

## What each one offers

Every public member of the kit package is named here. "None" means core has no
equivalent, found by reading core's module, which exports only `parse`.

| Kit member | Purpose | Core equivalent |
| --- | --- | --- |
| `Toml.parseResult`, `Toml.parse` | Read a document, as a `Result` or as an `Effect` with a tracing span | `parse`, a `Result` only |
| `Toml.stringifyResult`, `Toml.stringify`, `TomlStringifyOptions` | Write a value | None |
| `Toml.TomlFromString`, `Toml.fromString`, `Toml.schema`, `Toml.bind`, `TomlBoundCodec` | Read and write through a `Schema` | None |
| `TomlLocalDate`, `TomlLocalTime`, `TomlLocalDateTime`, `TomlOffsetDateTime` | TOML's four kinds of date and time | A `string` for the three local kinds, a `Date` for the one with an offset |
| `TomlDocument` (`parse`, `parseResult`, `schema`, `toValue`, `toValueResult`, `stringify`) | A document that keeps its source | None |
| `TomlExpression`, `TomlKeyValue`, `TomlTableHeader`, `TomlArrayTableHeader`, `TomlTrivia` | The lines of that document | None |
| `TomlKey`, `TomlKeyKind`, `TomlValueNode`, `TomlString`, `TomlStringStyle`, `TomlInteger`, `TomlFloat`, `TomlBoolean`, `TomlDateTimeLiteral`, `TomlArray`, `TomlInlineTable`, `TomlInlineEntry` | The keys and values on those lines | None |
| `TomlFormat.format`, `formatToString`, `modify`, `modifyResult`, `modifyToString`, `modifyToStringResult`, `TomlFormattingOptions` | Format text; change one value in existing text | None |
| `TomlFormat.insertTable`, `insertTableResult`, `insertTableToString`, `insertTableToStringResult`, `TomlInsertTableOptions`, `TomlModificationError` | Add a table to existing text | None |
| `TomlEdit`, `TomlRange`, `TomlRangeLike`, `TomlPath`, `TomlSegment` | The text edits those return, and how a place is named | None |
| `TomlVisitor`, `TomlVisitorEvent` | The document as a stream of events | None |
| `TomlParseError`, `TomlStringifyError` | Errors holding a positioned diagnostic | `EncodingError`, one message |
| `TomlDiagnostic`, `TomlDescribeOptions`, `TomlErrorCode`, `TomlLexErrorCode`, `TomlParseErrorCode`, `TomlSemanticErrorCode`, `TomlStringifyErrorCode` | One problem, with a code and a position; a description that leaves out the file's content | None |

## How each one behaves

The same text was given to both through one script, run from the repository's
scratchpad workspace against `effect` 4.2.2. An output line longer than 150
characters is reported as a length or cut there.

```ts
import { Toml, TomlDocument, TomlFormat } from "@effected/toml";
import { Result } from "effect";
import * as Core from "effect/encoding/Toml";

const ascii = (s: string) => s.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const text = (v: any): string => {
  const kind = v?.a?.constructor?.name;
  const body = ascii(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? `${x}n` : x)));
  return kind?.startsWith("Toml") || kind === "Date" ? `${kind} ${body}` : body;
};
const show = (r: Result.Result<unknown, { _tag: string; message: string }>) => {
  const s = Result.isSuccess(r) ? text(r.success) : ascii(`${r.failure._tag}: ${r.failure.message}`);
  return s.length > 150 ? (Result.isSuccess(r) ? `ok, ${s.length} characters` : s.slice(0, 150)) : s;
};
const read: Record<string, string> = {
  "plain document (should agree)": 'a = 1\n[t]\nb = ["x"]\n',
  "byte order mark": "\uFEFFa = 1\n",
  "CRLF in a multi-line string": 'a = """\r\nx\r\ny"""\r\n',
  "bare carriage return": "a = 1\rb = 2\r",
  "TOML 1.1 inline table": 'a = {\n b = "\\e\\x41", # c\n}\n',
  "duplicate key": "a = 1\nb = 2\na = 3\n",
  "syntax error": "a = 1\nb = = 2\n",
  "integer past 2^53": "a = 9007199254740993\n",
  "largest TOML integer": "a = 9223372036854775807\n",
  "one past the largest": "a = 9223372036854775808\n",
  "offset date-time": "a = 1979-05-27T07:32:00.123456789-08:00\n",
  "local date": "a = 1979-05-27\n",
  "a string that looks like a date": 'a = "1979-05-27"\n',
  "leap second": "a = 1990-12-31T23:59:60Z\n",
  "U+FFFD in a string": 'a = "\uFFFD"\n',
  "257 nested arrays": `a = ${"[".repeat(257)}${"]".repeat(257)}\n`,
  "100,000 nested arrays": `a = ${"[".repeat(100_000)}${"]".repeat(100_000)}\n`,
};
for (const [label, input] of Object.entries(read))
  console.log(`${label}\n  kit  ${show(Toml.parseResult(input))}\n  core ${show(Core.parse(input))}`);

const source = "# deps\r\n[deps]   # third party\r\nserde = { version = '1' }  # keep\r\nport  =  80\r\n";
console.log("source             ", JSON.stringify(source));
console.log("kit, port set to 90", JSON.stringify(Result.getOrThrow(TomlFormat.modifyToStringResult(source, ["deps", "port"], 90))));
console.log("kit, key added     ", JSON.stringify(Result.getOrThrow(TomlFormat.modifyToStringResult(source, ["deps", "x"], 1))));
console.log("kit document printed back byte for byte:", Result.getOrThrow(TomlDocument.parseResult(source)).stringify() === source);
console.log("core exports:", Object.keys(Core).join(", "));
```

It printed:

```text
plain document (should agree)
  kit  {"a":1,"t":{"b":["x"]}}
  core {"a":1,"t":{"b":["x"]}}
byte order mark
  kit  {"a":1}
  core {"a":1}
CRLF in a multi-line string
  kit  {"a":"x\r\ny"}
  core {"a":"x\r\ny"}
bare carriage return
  kit  TomlParseError: TOML parse failed with 1 error: BareCarriageReturn at 1:6 carriage return not followed by a line feed
  core EncodingError: Invalid control character at line 1, column 6
TOML 1.1 inline table
  kit  {"a":{"b":"\u001bA"}}
  core {"a":{"b":"\u001bA"}}
duplicate key
  kit  TomlParseError: TOML parse failed with 1 error: DuplicateKey at 3:1 duplicate key "a"
  core EncodingError: Cannot redefine existing key 'a' at line 3, column 6
syntax error
  kit  TomlParseError: TOML parse failed with 1 error: ExpectedValue at 2:5 expected a value
  core EncodingError: Invalid value '=' at line 2, column 6
integer past 2^53
  kit  {"a":"9007199254740993n"}
  core EncodingError: Integer out of range '9007199254740993' at line 1, column 21
largest TOML integer
  kit  {"a":"9223372036854775807n"}
  core EncodingError: Integer out of range '9223372036854775807' at line 1, column 24
one past the largest
  kit  TomlParseError: TOML parse failed with 1 error: IntegerOutOfRange at 1:5 9223372036854775808 does not fit in a signed 64-bit integer
  core EncodingError: Integer out of range '9223372036854775808' at line 1, column 24
offset date-time
  kit  TomlOffsetDateTime {"a":{"year":1979,"month":5,"day":27,"hour":7,"minute":32,"second":0,"nanosecond":123456789,"offsetMinutes":-480}}
  core Date {"a":"1979-05-27T15:32:00.123Z"}
local date
  kit  TomlLocalDate {"a":{"year":1979,"month":5,"day":27}}
  core {"a":"1979-05-27"}
a string that looks like a date
  kit  {"a":"1979-05-27"}
  core {"a":"1979-05-27"}
leap second
  kit  TomlOffsetDateTime {"a":{"year":1990,"month":12,"day":31,"hour":23,"minute":59,"second":60,"nanosecond":0,"offsetMinutes":0}}
  core EncodingError: Invalid date-time '1990-12-31T23:59:60Z' at line 1, column 25
U+FFFD in a string
  kit  TomlParseError: TOML parse failed with 1 error: InvalidUtf8 at 1:6 invalid UTF-8: U+FFFD REPLACEMENT CHARACTER marks a malformed byte sequence in the 
  core {"a":"\ufffd"}
257 nested arrays
  kit  TomlParseError: TOML parse failed with 1 error: NestingDepthExceeded at 1:261 NestingDepthExceeded: limit 256, actual 257
  core ok, 520 characters
100,000 nested arrays
  kit  TomlParseError: TOML parse failed with 1 error: NestingDepthExceeded at 1:261 NestingDepthExceeded: limit 256, actual 257
  core EncodingError: Maximum call stack size exceeded
source              "# deps\r\n[deps]   # third party\r\nserde = { version = '1' }  # keep\r\nport  =  80\r\n"
kit, port set to 90 "# deps\r\n[deps]   # third party\r\nserde = { version = '1' }  # keep\r\nport  =  90\r\n"
kit, key added      "# deps\r\n[deps]   # third party\r\nserde = { version = '1' }  # keep\r\nport  =  80\r\nx = 1\r\n"
kit document printed back byte for byte: true
core exports: parse
```

What the output shows:

- **Editing.** The kit changed one value, and added one key, and left every
  other byte alone: comments, spacing and CRLF line endings. Core cannot write
  TOML at all.
- **Byte order mark, CRLF and a bare carriage return.** The two agree.
- **Spec version.** Both read TOML 1.1.
- **Errors.** Both stop at the first problem. The kit gives a code, an offset, a
  line and a column for the start of the offending token. Core's `EncodingError`
  has only `kind`, `module`, `input` and `message`, with the line and column
  written into the message and pointing just after the token.
- **Integers.** TOML integers are 64-bit. The kit returns a `bigint` past
  2^53 - 1. Core refuses the document.
- **Dates.** With core, the date `1979-05-27` and the string `"1979-05-27"` give
  the same value, so a program cannot tell them apart or write the date back. An
  offset date-time becomes a `Date`, which drops the offset and everything finer
  than a millisecond.
- **Limits.** The kit refuses more than 256 nested arrays with a positioned
  error. Core has no limit of its own; 100,000 nested arrays overflowed the
  stack, which it caught and returned as a failure.

## Conformance

The kit runs the official toml-test suite for TOML 1.1, 681 files committed in
the package, with none skipped.[^kit-toml-suite] It also compares itself with
the `smol-toml` package on generated input. Core's tests run no such suite; they
are 19 test blocks written by hand.[^core-toml-test] This script ran the kit's
copy of the suite through both:

```ts
import { readdirSync, readFileSync } from "node:fs";
import { Toml } from "@effected/toml";
import { Result } from "effect";
import * as Core from "effect/encoding/Toml";

const DIR = new URL("../../../packages/toml/__test__/fixtures/toml-test/", import.meta.url).pathname;
const files = (kind: string) =>
  readdirSync(DIR + kind, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".toml")).sort();
type Parse = (text: string) => Result.Result<unknown, { readonly message: string }>;
const engines: Record<string, Parse> = { kit: Toml.parseResult, core: Core.parse };
for (const [name, parse] of Object.entries(engines)) {
  const run = (kind: string) => files(kind).map((f) => [f, parse(readFileSync(`${DIR}${kind}/${f}`, "utf8"))] as const);
  const valid = run("valid"), invalid = run("invalid");
  const refused = valid.filter(([, r]) => Result.isFailure(r)), let_ = invalid.filter(([, r]) => Result.isSuccess(r));
  console.log(`${name}: accepts ${valid.length - refused.length} of ${valid.length} valid, refuses ${invalid.length - let_.length} of ${invalid.length} invalid`);
  for (const [f, r] of refused) console.log(`  refused although valid: ${f} (${Result.isFailure(r) ? r.failure.message : ""})`);
  for (const [f] of let_) console.log(`  accepted although invalid: ${f}`);
}
```

```text
kit: accepts 214 of 214 valid, refuses 467 of 467 invalid
core: accepts 213 of 214 valid, refuses 461 of 467 invalid
  refused although valid: integer/long.toml (Integer out of range '9223372036854775807' at line 3, column 36)
  accepted although invalid: encoding/bad-codepoint.toml
  accepted although invalid: encoding/bad-utf8-in-comment.toml
  accepted although invalid: encoding/bad-utf8-in-multiline-literal.toml
  accepted although invalid: encoding/bad-utf8-in-multiline.toml
  accepted although invalid: encoding/bad-utf8-in-string-literal.toml
  accepted although invalid: encoding/bad-utf8-in-string.toml
```

Core did very well. A second script compared core's values with the suite's
expected ones and found all 213 right, allowing for its strings and `Date`. The
one valid file it refuses holds the largest 64-bit integer. The six invalid
files it accepts hold broken UTF-8, which reading the file as text had already
replaced with U+FFFD; the kit treats that character as proof of a damaged file,
and refuses a genuine one too.

A third script read every TOML file tracked in this repository outside the suite
through both. It is quoted in the
[yaml evaluation](yaml-against-core-yaml.md#conformance), and printed:

```text
toml: 12 files, 12 same value, 0 refused by both, 0 differ
```

## Cost

Sizes are minified bytes, with the gzipped size in brackets, of a file that
imports one member and nothing else, with `effect` left out. For core, "own code"
leaves out the shared Effect modules in the same way. The scripts for the sizes
and the times are quoted in the
[yaml evaluation](yaml-against-core-yaml.md#the-size-and-timing-scripts).

| Consumer of | Kit, rolldown | Kit, esbuild | Core's own code, rolldown | Core's own code, esbuild |
| --- | --- | --- | --- | --- |
| Read a document | 31,092 (9,530) | 30,567 (9,999) | 8,555 (2,845) | 8,450 (2,864) |
| Write a value | 31,096 (9,530) | 30,571 (9,999) | no such function | no such function |
| Change a value in existing text | 47,957 (14,112) | 47,613 (14,951) | no such function | no such function |

The kit's source is 5,022 lines and core's is 581.

| Input | Kit | Core | Kit / core |
| --- | --- | --- | --- |
| `.config/okfit.toml` (1 KB) | 0.025 ms | 0.012 ms | 2.1 |
| `packages/plugin/effected.toml` (2 KB) | 0.037 ms | 0.016 ms | 2.3 |
| 20,000 generated entries (729 KB) | 102 ms | 24.9 ms | 4.1 |

For a real configuration file the time does not matter. The extra 23 KB of code
is the cost.

## Who depends on the kit package

Five packages depend on it, and two of them use it. `cli-kit` has it for
development only. "Could core serve it?" is judged from each call site.

| Package | What it uses | Could core serve it? |
| --- | --- | --- |
| `config-file` | `Toml.parse`, `Toml.stringify`, in its TOML codec | No. It saves files, and core cannot write. Its errors also expose the line and column from the kit's diagnostics |
| `markdown` | `Toml.parseResult`, `Toml.stringifyResult`, for front matter | No, for the same reasons |
| `app`, `bundler`, `xdg` | Nothing in their source; they declare it because `config-file` asks for it | Not applicable |

No kit package uses the editing half. One known consumer outside the kit does:
[okfit](../consumers/okfit.md) calls `TomlFormat.modifyResult`,
`TomlFormat.insertTableResult` and `TomlFormat.insertTableToStringResult` in its
source to change configuration files that people wrote.

## Refusals found in the kit package

The evaluation found no case where the kit loses data without an error. It found
two valid inputs that the kit refuses on purpose. Neither finding is a defect to fix:
U+FFFD stays refused and the cap stays 256.

1. **A genuine U+FFFD in a document is refused.** The character is legal TOML. The
   kit treats it as proof of damaged UTF-8, and the toml-test suite expects such
   text to be refused. Its own writer escapes the character, so what it writes can
   be read back.
2. **More than 256 nested arrays are refused,** as shown in the first probe above. The cap is the
   nesting limit the [input-hardening standard](../conventions/input-hardening-standards.md)
   asks for.

This script tried the inputs that exposed faults in the kit's other two formats:

```ts
import { Jsonc, JsoncFormatter } from "@effected/jsonc";
import { Toml } from "@effected/toml";
import { Result } from "effect";
import * as CoreJsonc from "effect/encoding/Jsonc";
import * as CoreToml from "effect/encoding/Toml";

const ascii = (s: string) => s.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const show = (r: Result.Result<unknown, { message: string }>) => (Result.isSuccess(r) ? ascii(JSON.stringify(r.success) ?? "undefined") : `refused: ${ascii(r.failure.message)}`);
for (const [label, text] of [["no-break space", '\u00a0{"a": 1}'], ["vertical tab", '\u000b{"a": 1}'], ["form feed", '\f{"a": 1}'], ["second byte order mark", '\ufeff\ufeff{"a": 1}'], ["U+2028 ends a comment", '// c\u2028{"a": 1}']] as const)
  console.log(`jsonc, ${label}: kit ${show(Jsonc.parseResult(text))}, core ${show(CoreJsonc.parse(text))}`);
for (const [label, value] of [["Date", new Date(0)], ["Map", new Map([["k", 1]])], ["undefined member", undefined], ["NaN", Number.NaN]] as const)
  console.log(`written, ${label}: jsonc ${show(Jsonc.stringifyResult({ v: value }))}; toml ${show(Toml.stringifyResult({ v: value }))}`);
for (const c of ["\u00a0", "\u2028", "\u3000", "\ufeff", "\u0085"]) {
  const v = `${c}x${c}`, t = Toml.parseResult(Result.getOrThrow(Toml.stringifyResult({ v }))), j = Jsonc.parseResult(Result.getOrThrow(Jsonc.stringifyResult({ v })));
  console.log(`written then read, ${ascii(v)}: jsonc ${show(j)}; toml ${show(t)}`);
}
console.log(`toml, a genuine U+FFFD: kit ${show(Toml.parseResult('a = "\ufffd"\n'))}; written ${show(Toml.stringifyResult({ a: "\ufffd" }))}; core ${show(CoreToml.parse('a = "\ufffd"\n'))}`);
console.log(`jsonc, format of a comment after a comma: ${JSON.stringify(JsoncFormatter.formatToString('{\n  "a": 1, // why a\n  "b": 2\n}\n'))}`);
```

```text
jsonc, no-break space: kit {"a":1}, core refused: Invalid JSONC at line 1, column 1
jsonc, vertical tab: kit {"a":1}, core refused: Invalid JSONC at line 1, column 1
jsonc, form feed: kit {"a":1}, core refused: Invalid JSONC at line 1, column 1
jsonc, second byte order mark: kit {"a":1}, core refused: Invalid JSONC at line 1, column 2
jsonc, U+2028 ends a comment: kit {"a":1}, core refused: Invalid JSONC at line 1, column 14
written, Date: jsonc "{\n  \"v\": \"1970-01-01T00:00:00.000Z\"\n}"; toml refused: TOML stringify failed: UnsupportedValue unsupported Date value at v
written, Map: jsonc "{\n  \"v\": {}\n}"; toml refused: TOML stringify failed: UnsupportedValue unsupported Map value at v
written, undefined member: jsonc "{}"; toml refused: TOML stringify failed: UnsupportedValue unsupported undefined value at v
written, NaN: jsonc "{\n  \"v\": null\n}"; toml "v = nan\n"
written then read, \u00a0x\u00a0: jsonc {"v":"\u00a0x\u00a0"}; toml {"v":"\u00a0x\u00a0"}
written then read, \u2028x\u2028: jsonc refused: JSONC parse failed with 5 errors: UnexpectedEndOfString at 2:8; InvalidSymbol at 3:1; CommaExpected at 3:1; PropertyNameExpected at 3:1; UnexpectedEndOfString at 4:1; toml {"v":"\u2028x\u2028"}
written then read, \u3000x\u3000: jsonc {"v":"\u3000x\u3000"}; toml {"v":"\u3000x\u3000"}
written then read, \ufeffx\ufeff: jsonc {"v":"\ufeffx\ufeff"}; toml {"v":"\ufeffx\ufeff"}
written then read, \u0085x\u0085: jsonc {"v":"\u0085x\u0085"}; toml {"v":"\u0085x\u0085"}
toml, a genuine U+FFFD: kit refused: TOML parse failed with 1 error: InvalidUtf8 at 1:6 invalid UTF-8: U+FFFD REPLACEMENT CHARACTER marks a malformed byte sequence in the decoded input; written "a = \"\\uFFFD\"\n"; core {"a":"\ufffd"}
jsonc, format of a comment after a comma: "{\n  \"a\": 1,\n  // why a\n  \"b\": 2\n}\n"
```

A sweep over every character, quoted in the
[jsonc evaluation](jsonc-against-core-jsonc.md#every-character), printed for TOML:

```text
toml in a string: only the kit refuses fffd
toml between tokens: no difference
```

## Alternatives rejected

**Retire the package for core's module.** Both packages that use it write TOML,
and core cannot. `config-file` would lose saving a TOML file and `markdown` would
lose writing TOML front matter. okfit would lose its edits. Every consumer that
reads a date would have to move from the four classes to strings and `Date`, and a
document with a large integer would stop loading.

**Keep the package and read values through core.** Core's values differ for dates
and for large integers, so the kit would have to parse those again itself. The
document, editing and diagnostics need the kit's parser anyway, so core's 8.5 KB
would be added and nothing removed.

**Leave reading to core and keep a smaller package: a writer, and no editor.** This
is the design the next section argues for, and it loses on three points:

- *A round trip would change the file.* `config-file` reads a value and saves it. A
  local date read through core is a string, so the writer would put quotes round
  it, and an offset date-time would come back in UTC with its offset gone. No
  writer can repair that, because core's value no longer says what was written.
- *Files that load today would stop loading.* Core refuses any integer past
  2^53 - 1, which TOML allows.
- *okfit would have to write the editor again.* The editor needs a parser that keeps
  positions and comments. Core's keeps neither, so the kit's parser would move
  rather than disappear.

The module is also unstable, so core may change any of these answers in a minor
release.

## The strongest argument against this recommendation

Of the four packages compared, this is the one whose core rival is the best
parser: 213 of 214 valid files, every value right, in 581 lines and about a
quarter of the code. Inside the kit only reading and writing are used. The
document, the node classes, the formatter, the event stream and the table
insertion, most of the 5,022 lines, exist for one application. Dates and integers
past 2^53 are rare in configuration files. A writer of a few hundred lines beside
core's parser would cover both kit packages, if they could accept dates as strings
and refuse large integers.

## Consequences

- The package is converted to the new module shape. The conversion changes no
  behaviour: U+FFFD stays refused and the cap stays 256.
- A program that only reads TOML and holds no dates or large integers may use
  core.
- Core is a good second opinion for the kit's tests. A differential test like the
  one [semver](semver-stays-independent-of-core-semver.md) has against core would
  show a change on either side.
- Look at this again if core gains a writer and a value for each kind of date, or
  if okfit stops using the editor.

## Recommendation

Keep `@effected/toml` as it is, and convert it. The price is about 3.6 times the
code (31 KB against 8.6 KB) and 2 to 4 times the reading time (a few hundredths of
a millisecond for a small file), paid by every program that bundles it, including
those that only read.

[^owner-ruling]: conversation with the repository owner, 2026-12-28: the recommendations
    of the four evaluations are accepted.
[^core-toml]: `.repos/effect/packages/effect/src/encoding/Toml.ts`, the class
    `TomlParser` and the one export.
[^core-toml-test]: `.repos/effect/packages/effect/test/encoding/Toml.test.ts`.
[^core-stability]: `.repos/effect/MIGRATION.md`, "Unstable Module
    System".
[^kit-toml-suite]: `packages/toml/__test__/e2e/toml-test.e2e.test.ts`.
