---
type: Decision
title: "@effected/jsonc evaluated against core Jsonc"
description: "Keep @effected/jsonc as it is, because core's effect/encoding/Jsonc only reads a value and has no editing, formatting, node tree or fingerprint; the price is 3.5 times the code and 3 times the reading time, and the three defects the comparison found, U+2028 and U+2029 refused in a string, a corrupted edit after one, and white space JSON does not allow, are fixed."
status: stable
tags:
  - architecture
  - bundle
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: core-jsonc
    resource: ../../.repos/effect/packages/effect/src/encoding/Jsonc.ts
  - id: core-jsonc-test
    resource: ../../.repos/effect/packages/effect/test/encoding/Jsonc.test.ts
  - id: core-stability
    resource: ../../.repos/effect/MIGRATION.md
  - id: kit-jsonc
    resource: ../../packages/jsonc/src/Jsonc.ts
  - id: kit-jsonc-modifier
    resource: ../../packages/jsonc/src/JsoncFormat.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T21:16:22Z
x-okfit-integrity:
  generated:
    body: a64d75357bcc3e56
  verified:
    by: human:spencer
    at: 2026-12-31T23:03:28Z
    content: b82079ec7d4a58b0
verified:
  - by: human:spencer
    at: 2026-12-29T05:17:47Z
  - by: human:spencer
    at: 2026-12-29T18:44:07Z
  - by: human:spencer
    at: 2026-12-31T23:03:28Z
---

# @effected/jsonc evaluated against core Jsonc

## Context

JSONC is JSON with `//` and `/* */` comments, the format of `tsconfig.json`.
Effect 4.2.2 ships a module for it, `effect/encoding/Jsonc`. In this document
"core" means that module and "the kit" means
[`@effected/jsonc`](../modules/jsonc.md). The owner asked for a written
comparison of the two before the kit package is converted to the new module
shape, so that the package is converted only if it is worth keeping.

Core's module has one function, `parse`, with one option, `allowTrailingComma`.
It removes the comments, hands the rest to `JSON.parse`, and runs a parser of its
own only to find where a mistake is, or when trailing commas are
allowed.[^core-jsonc] Core marks the module `@stability unstable`, which Effect
defines as allowing breaking changes in a minor release.[^core-stability]

The kit package reads and writes plain values, and adds a tree of nodes, edits
to existing text, a formatter, an event stream, content fingerprints and Effect
`Schema` integration.

## Decision

Keep the kit package. The owner accepted this recommendation on
2026-12-28.[^owner-ruling] Kit packages that only read through it are not moved
to core in this rewrite. The defects found are fixed when the package that holds
them converts, test first and in commits apart from the conversion.

The kit package costs about 3.5 times the code of core's module and takes about 3
times as long to read a file, and every program that bundles it pays. The comparison
also found a defect that could corrupt a file it edits. That one and two others are
fixed, as [Defects found in the kit package](#defects-found-in-the-kit-package) says.

## What each one offers

Every public member of the kit package is named here. "None" means core has no
equivalent, found by reading core's module, which exports only `parse`.

| Kit member | Purpose | Core equivalent |
| --- | --- | --- |
| `Jsonc.parseResult`, `Jsonc.parse` | Read a value, as a `Result` or as an `Effect` with a tracing span | `parse`, a `Result` only |
| `JsoncParseOptions` (`allowTrailingComma`, on by default; `disallowComments`; `allowEmptyContent`) | Tune reading | `allowTrailingComma`, off by default |
| `Jsonc.stringifyResult`, `Jsonc.stringify`, `JsoncStringifyOptions` | Write plain JSON with typed failures | None |
| `Jsonc.stripComments`, `Jsonc.equals`, `Jsonc.equalsValue` | Remove comments; compare by meaning | None |
| `Jsonc.JsoncFromString`, `Jsonc.fromString`, `Jsonc.schema`, `Jsonc.bind`, `JsoncBoundCodec` | Read and write through a `Schema` | None |
| `Jsonc.parseTreeResult`, `Jsonc.parseTree`, `JsoncNode` (`find`, `findAtOffset`, `pathAt`, `toValue`), `JsoncNodeType` | A document as a tree of positioned nodes | None |
| `JsoncModifier.modifyResult`, `JsoncModifier.modify`, `JsoncModifyOptions`, `JsoncModificationError` | Change one value in existing text | None |
| `JsoncFormatter.format`, `JsoncFormatter.formatToString`, `JsoncFormattingOptions`, `JsoncFormattingOptionsLike` | Format text | None |
| `JsoncEdit`, `JsoncRange`, `JsoncPath`, `JsoncSegment` | The text edits those return, and how a place is named | None |
| `JsoncVisitor`, `JsoncVisitorEvent` | The document as a stream of events | None |
| `JsoncFingerprint` (`canonicalize`, `canonicalizeResult`, `hash`, `hashResult`, `hashText`, `hashTextResult`, `normalizeEol`), `JsoncDigest`, `JsoncCanonicalizeOptions`, `JsoncTextHashOptions`, `JsoncCanonicalizeError`, `JsoncCanonicalizeErrorCode` | Canonical JSON (RFC 8785) and SHA-256 content hashes | None |
| `JsoncParseError`, `JsoncParseErrorDetail`, `JsoncParseErrorCode` | An error listing every problem, each with a code and a position | `EncodingError`, one message |
| `JsoncStringifyError`, `JsoncStringifyErrorCode` | Why a value could not be written | None |

## How each one behaves

The same text was given to both through one script, run from the repository's
scratchpad workspace against `effect` 4.2.2. A line is cut at 170 characters.

```ts
import { Jsonc, JsoncEdit, JsoncFormatter, JsoncModifier } from "@effected/jsonc";
import { Result } from "effect";
import * as Core from "effect/encoding/Jsonc";

const ascii = (s: string) => s.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const show = (r: Result.Result<unknown, { _tag: string; message: string }>) =>
  ascii(Result.isSuccess(r) ? JSON.stringify(r.success) : `${r.failure._tag}: ${r.failure.message}`).slice(0, 170);
const inputs: Record<string, string> = {
  "comments (should agree)": '{"a": 1, /* c */ "b": [true]} // end',
  "trailing comma": '{"a": 1,}',
  "byte order mark": '\uFEFF{"a": 1}',
  "two byte order marks": '\uFEFF\uFEFF{"a": 1}',
  "CRLF": '{\r\n// c\r\n"a": 1\r\n}\r\n',
  "line comment ended by U+2028": '{// c\u2028"a": 1}',
  "no-break space between tokens": '{\u00A0"a": 1}',
  "duplicate key": '{"a": 1, "a": 2}',
  "__proto__ key": '{"__proto__": 1}',
  "two bad values": '{\n "a": x,\n "b": y\n}',
  "unterminated comment": '{"a": 1} /* c',
};
for (const [label, input] of Object.entries(inputs)) {
  console.log(label);
  console.log("  kit                  ", show(Jsonc.parseResult(input)));
  console.log("  core                 ", show(Core.parse(input)));
  console.log("  core, trailing commas", show(Core.parse(input, { allowTrailingComma: true })));
}
const outcome = (r: Result.Result<unknown, { message: string }>) => (Result.isSuccess(r) ? "ok" : r.failure.message);
for (const n of [256, 257, 100_000]) {
  const nested = "[".repeat(n) + "]".repeat(n);
  console.log(`${n} nested arrays: kit ${outcome(Jsonc.parseResult(nested))}; core ${outcome(Core.parse(nested))}`);
}
const source = '\uFEFF{\r\n    // compiler\r\n    "strict":true,  /* why */\r\n    "target": "ES2020", // old\r\n}\r\n';
const edits = Result.getOrThrow(JsoncModifier.modifyResult(source, ["target"], "ES2024"));
console.log("source     ", ascii(JSON.stringify(source)));
console.log("kit, edited", ascii(JSON.stringify(JsoncEdit.applyAll(source, edits))));
console.log("kit, format", ascii(JSON.stringify(JsoncFormatter.formatToString(source))));
console.log("core exports:", Object.keys(Core).join(", "));
```

It printed:

```text
comments (should agree)
  kit                   {"a":1,"b":[true]}
  core                  {"a":1,"b":[true]}
  core, trailing commas {"a":1,"b":[true]}
trailing comma
  kit                   {"a":1}
  core                  EncodingError: Invalid JSONC at line 1, column 9
  core, trailing commas {"a":1}
byte order mark
  kit                   {"a":1}
  core                  {"a":1}
  core, trailing commas {"a":1}
two byte order marks
  kit                   {"a":1}
  core                  EncodingError: Invalid JSONC at line 1, column 2
  core, trailing commas EncodingError: Invalid JSONC at line 1, column 2
CRLF
  kit                   {"a":1}
  core                  {"a":1}
  core, trailing commas {"a":1}
line comment ended by U+2028
  kit                   {"a":1}
  core                  EncodingError: Invalid JSONC at line 1, column 14
  core, trailing commas EncodingError: Invalid JSONC at line 1, column 14
no-break space between tokens
  kit                   {"a":1}
  core                  EncodingError: Invalid JSONC at line 1, column 2
  core, trailing commas EncodingError: Invalid JSONC at line 1, column 2
duplicate key
  kit                   {"a":2}
  core                  {"a":2}
  core, trailing commas {"a":2}
__proto__ key
  kit                   {"__proto__":1}
  core                  {"__proto__":1}
  core, trailing commas {"__proto__":1}
two bad values
  kit                   JsoncParseError: JSONC parse failed with 4 errors: InvalidSymbol at 2:7; ValueExpected at 2:7; InvalidSymbol at 3:7; ValueExpected at 3:7
  core                  EncodingError: Invalid JSONC at line 2, column 7
  core, trailing commas EncodingError: Invalid JSONC at line 2, column 7
unterminated comment
  kit                   JsoncParseError: JSONC parse failed with 1 error: UnexpectedEndOfComment at 1:10
  core                  EncodingError: Invalid JSONC at line 1, column 14
  core, trailing commas EncodingError: Invalid JSONC at line 1, column 14
256 nested arrays: kit ok; core ok
257 nested arrays: kit JSONC parse failed with 1 error: NestingDepthExceeded at 1:257; core ok
100000 nested arrays: kit JSONC parse failed with 1 error: NestingDepthExceeded at 1:257; core ok
source      "\ufeff{\r\n    // compiler\r\n    \"strict\":true,  /* why */\r\n    \"target\": \"ES2020\", // old\r\n}\r\n"
kit, edited "\ufeff{\r\n    // compiler\r\n    \"strict\":true,  /* why */\r\n    \"target\": \"ES2024\", // old\r\n}\r\n"
kit, format "\ufeff{\r\n  // compiler\r\n  \"strict\": true,\r\n  /* why */\r\n  \"target\": \"ES2020\",\r\n  // old\r\n}\r\n"
core exports: parse
```

What the output shows:

- **Editing.** The kit changed `target` and left every other byte alone, the byte
  order mark, the comments, the spacing and the CRLF line endings included. Core
  has no writer; reading, changing the value and calling `JSON.stringify` drops
  every comment. The kit's formatter keeps the comments too, though it moved a
  comment that followed a comma onto its own line.
- **Trailing commas.** The kit allows them unless told not to. Core refuses them
  unless told to allow them.
- **Byte order mark and CRLF.** Both accept both. The kit also accepts a second
  mark.
- **White space.** The kit accepts a no-break space between tokens and ends a
  line comment at U+2028. Core does neither, which is stricter and is what JSON
  itself says about white space. The kit also refuses U+2028 inside a string, where
  JSON allows it.
- **Duplicate keys.** The last one wins on both, without a warning.
- **Errors.** The kit reports every problem, each with a code, an offset, a line
  and a column. Core reports the first, always as "Invalid JSONC", with the line
  and column written into the message.
- **Limits.** The kit refuses more than 256 nested values with a positioned error.
  Core read 100,000 nested arrays. That is safe in the parser, but a program that
  then walks the value recursively can overflow its own stack.

## Conformance

JSONC has no official test suite, and neither project's tests run one. Core's
tests are ten blocks written by hand.[^core-jsonc-test] To compare the parsers
more widely, this script generated every string of up to six tokens from a small
alphabet and compared the answers:

```ts
import { Jsonc, JsoncParseOptions } from "@effected/jsonc";
import { Result } from "effect";
import * as Core from "effect/encoding/Jsonc";

type Parse = (s: string) => Result.Result<unknown, unknown>;
const answer = (r: Result.Result<unknown, unknown>) => (Result.isSuccess(r) ? JSON.stringify(r.success) : "refused");
/** Every string of up to `depth` tokens from `alphabet`, through both parsers. */
const run = (label: string, alphabet: ReadonlyArray<string>, depth: number, kit: Parse, core: Parse) => {
  let total = 0, accepted = 0;
  const differ: string[] = [];
  const walk = (s: string, left: number) => {
    total++;
    const k = answer(kit(s)), c = answer(core(s));
    if (c !== "refused") accepted++;
    if (k !== c) differ.push(`${JSON.stringify(s)} kit ${k}, core ${c}`);
    if (left > 0) for (const token of alphabet) walk(s + token, left - 1);
  };
  walk("", depth);
  console.log(`${label}: ${total} inputs, core accepts ${accepted}, ${differ.length} differ${differ.length ? `, first ${differ[0]}` : ""}`);
};
const structure = ["{", "}", "[", "]", ":", ",", '"a"', "1", "/**/", "//", "\n"];
const scalars = ["-", "0", "1", ".", "e", "+", "null", "true", '"', "\\", "u0041", "/", "*"];
const noTrailing = JsoncParseOptions.make({ allowTrailingComma: false });
const kit: Parse = (s) => Jsonc.parseResult(s), core: Parse = (s) => Core.parse(s, { allowTrailingComma: true });
run("trailing commas allowed on both", structure, 6, kit, core);
run("trailing commas refused on both", structure, 5, (s) => Jsonc.parseResult(s, noTrailing), (s) => Core.parse(s));
run("numbers, words and escapes", scalars, 5, kit, core);
run("control: defaults on both", structure, 5, kit, (s) => Core.parse(s));
```

```text
trailing commas allowed on both: 1948717 inputs, core accepts 56716, 0 differ
trailing commas refused on both: 177156 inputs, core accepts 5838, 0 differ
numbers, words and escapes: 402234 inputs, core accepts 2663, 0 differ
control: defaults on both: 177156 inputs, core accepts 5838, 27 differ, first "[{},]" kit [{}], core refused
```

With the same setting on both, the two parsers agreed on every one of 2,528,107
inputs. The last line is a control: with different settings the same script
finds the differences. A second script read every JSON file tracked in this
repository through both. It is quoted in the
[yaml evaluation](yaml-against-core-yaml.md#conformance), and printed:

```text
jsonc: 1006 files, 1006 same value, 0 refused by both, 0 differ
```

### Every character

Both comparisons use ordinary characters. This script puts every other character
in a string and between two tokens, for all three data formats:

```ts
// Every UTF-16 code unit but the surrogates, inside a string and between two tokens.
import { Jsonc } from "@effected/jsonc";
import { Toml } from "@effected/toml";
import { Yaml } from "@effected/yaml";
import { Result } from "effect";
import * as CoreJsonc from "effect/encoding/Jsonc";
import * as CoreToml from "effect/encoding/Toml";
import * as CoreYaml from "effect/encoding/Yaml";

type Parse = (text: string) => Result.Result<unknown, unknown>;
const answer = (r: Result.Result<unknown, unknown>) => (Result.isSuccess(r) ? JSON.stringify(r.success) : "refused");
const native: Parse = (s) => Result.try(() => JSON.parse(s));
const kitJson: Parse = (s) => Jsonc.parseResult(s), kitToml: Parse = (s) => Toml.parseResult(s), kitYaml: Parse = (s) => Yaml.parseResult(s);
const places: ReadonlyArray<readonly [string, (c: string) => string, Parse, Parse]> = [
  ["jsonc in a string, against JSON.parse", (c) => `{"a":"x${c}y"}`, kitJson, native],
  ["jsonc in a string, against core", (c) => `{"a":"x${c}y"}`, kitJson, CoreJsonc.parse],
  ["jsonc between tokens, against core", (c) => `{"a":${c}1}`, kitJson, CoreJsonc.parse],
  ["toml in a string", (c) => `a = "x${c}y"\n`, kitToml, CoreToml.parse],
  ["toml between tokens", (c) => `a =${c}1\n`, kitToml, CoreToml.parse],
  ["yaml in a quoted string", (c) => `a: "x${c}y"\n`, kitYaml, CoreYaml.parse],
  ["yaml inside a plain value", (c) => `a: x${c}y\n`, kitYaml, CoreYaml.parse],
  ["yaml at the end of a plain value", (c) => `a: x${c}\n`, kitYaml, CoreYaml.parse],
];
for (const [label, text, kit, core] of places) {
  const kinds = new Map<string, string[]>();
  for (let code = 0; code < 0xffff; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    const s = text(String.fromCharCode(code)), k = answer(kit(s)), c = answer(core(s));
    if (k === c) continue;
    const kind = k === "refused" ? "only the kit refuses" : c === "refused" ? "only the kit accepts" : "values differ";
    kinds.set(kind, [...(kinds.get(kind) ?? []), code.toString(16).padStart(4, "0")]);
  }
  console.log(`${label}: ${kinds.size === 0 ? "no difference" : [...kinds].map(([kind, codes]) => `${kind} ${codes.length > 24 ? `${codes.length} characters, ${codes.slice(0, 6).join(" ")} ...` : codes.join(" ")}`).join("; ")}`);
}
```

```text
jsonc in a string, against JSON.parse: only the kit refuses 2028 2029
jsonc in a string, against core: only the kit refuses 2028 2029
jsonc between tokens, against core: only the kit accepts 000b 000c 00a0 2028 2029 feff
toml in a string: only the kit refuses fffd
toml between tokens: no difference
yaml in a quoted string: only the kit refuses 29 characters, 0000 0001 0002 0003 0004 0005 ...
yaml inside a plain value: only the kit refuses 29 characters, 0000 0001 0002 0003 0004 0005 ...
yaml at the end of a plain value: only the kit refuses 29 characters, 0000 0001 0002 0003 0004 0005 ...; values differ 00a0 1680 2000 2001 2002 2003 2004 2005 2006 2007 2008 2009 200a 2028 2029 202f 205f 3000 feff
```

Here the parsers do differ. The kit refuses U+2028 and U+2029 in a string, which is
valid JSON, and accepts six characters between tokens that JSON does not allow.

## Cost

Sizes are minified bytes, with the gzipped size in brackets, of a file that
imports one member and nothing else, with `effect` left out. For core, "own code"
leaves out the shared Effect modules in the same way. The scripts for the sizes
and the times are quoted in the
[yaml evaluation](yaml-against-core-yaml.md#the-size-and-timing-scripts).

| Consumer of | Kit, rolldown | Kit, esbuild | Core's own code, rolldown | Core's own code, esbuild |
| --- | --- | --- | --- | --- |
| Read a value | 18,298 (5,693) | 18,213 (5,864) | 5,239 (2,388) | 5,079 (2,368) |
| Change a value in existing text | 25,240 (7,888) | 25,120 (8,186) | no such function | no such function |

The kit's source is 4,412 lines. Core's module is 134 lines and shares a parser
with its JSON5 module.

| Input | Kit | Core | Kit / core |
| --- | --- | --- | --- |
| `tsconfig.json` (1 KB) | 0.0044 ms | 0.0013 ms | 3.5 |
| `package.json` (5 KB) | 0.027 ms | 0.0085 ms | 3.2 |
| 20,000 generated entries (769 KB) | 13.7 ms | 4.61 ms | 3.0 |

For a real file the time does not matter. The extra 13 KB of code is the cost.

## Who depends on the kit package

Eleven packages depend on it, and seven use it in their source. `cli-kit` and
`lockfiles` have it for development only. "Could core serve it?" is judged from
each call site.

| Package | What it uses | Could core serve it? |
| --- | --- | --- |
| `package-json` | `JsoncModifier.modifyResult`, `JsoncEdit.applyAll`, to edit a `package.json` | No. Core has no editor |
| `engine` | `Jsonc.parseTreeResult`, `JsoncNode`, to place a schema error in a file | No. Core has no node tree |
| `bun` | `Jsonc.parse`, for `bun.lock` | Yes. It reports the line of a mistake, which core gives only inside its message |
| `config-file` | `Jsonc.parse`, in its JSONC codec; it writes with `JSON.stringify` | Yes, with the same loss for the line and column its errors expose |
| `markdown` | `Jsonc.parseResult`, `Jsonc.stringifyResult`, for front matter | Reading, yes, with the same loss. Core has no writer, but `JSON.stringify` would do |
| `markdown`, its config reader | `Jsonc.parseResult`, `JsoncParseOptions` | Yes, once it handles an empty file itself |
| `tsconfig-json` | `Jsonc.parse`, `Jsonc.schema` | Yes, but it would need its own `Schema` around `parse` |
| `app`, `bundler`, `workspaces`, `xdg` | Nothing in their source; they declare it because a package they use asks for it | Not applicable |

Core would serve five of the seven. It would need `allowTrailingComma: true` to
accept the files they accept now.

## Defects found in the kit package

**All three are fixed**, each in a commit of its own and with its own entry in the
upgrade ledger. The descriptions, the scripts and every output in this document are
of the kit as it was compared, before the fixes and under the names it exported then.

| Defect | Commit | Ledger entry |
| --- | --- | --- |
| 1 | `fix(jsonc): read U+2028 and U+2029 inside a string as JSON does` | `0074` |
| 2 | `fix(jsonc): keep an edit correct beside U+2028 and U+2029` | `0075` |
| 3 | `fix(jsonc)!: refuse white space JSON does not allow between tokens` | `0076` |

One case is [open](#open-where-a-line-comment-ends).

1. **Valid JSON with a raw U+2028 or U+2029 in a string is refused.** JSON allows
   both characters there, and `JSON.stringify` writes them unescaped, so the kit
   cannot read back its own output. The scanner treats them as line breaks.

   Expected after the fix: inside a string both are ordinary characters, so the text
   reads as `JSON.parse` reads it, and the kit reads back what it writes. Positions
   still count both as line breaks, as the owner ruled for
   [the module](../modules/jsonc.md).
2. **Editing such a document can go wrong without an error.** The editor uses the
   same scanner, so it loses its place at the character. Edits to keys before the
   character are correct. What happens to the others depends on the layout:
   - *Setting a key after the character* adds that key a second time. One-line text
     is then no longer JSON. An indented `package.json` still parses, but holds two
     `version` keys, the new one last.
   - *Adding a key* makes one-line text invalid. Indented text comes out right.
   - *Replacing the value that holds the character* gives invalid text in both
     layouts.
   - *Removing a key after the character* silently does nothing in both layouts.

   `package-json` is affected, because it edits through this function.

   Expected after the fix: every edit in the second script below prints `correct`, in
   both layouts and for both characters.
3. **Characters JSON does not count as white space are accepted between tokens,**
   and so is a second byte order mark.

   Expected after the fix: both are refused with the usual typed parse error, as core
   does, because JSON allows only the space, the tab and the two line ends there. The
   repository owner ruled so on 2026-12-28.[^owner-ruling] The case against was that the
   scanner is a port of `jsonc-parser` and files that load today will stop loading.

The first script reproduces the first defect. The second runs each kind of edit
through `package-json`, on one-line and on indented text:

```ts
import { Jsonc, JsoncEdit, JsoncModifier } from "@effected/jsonc";
import { Result } from "effect";
import * as Core from "effect/encoding/Jsonc";

const show = (r: Result.Result<unknown, { message: string }>) => (Result.isSuccess(r) ? JSON.stringify(r.success).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`) : `refused: ${r.failure.message}`);
const text = JSON.stringify({ a: "x\u2028y", b: 1 });
console.log("JSON.parse                 ", show(Result.try(() => JSON.parse(text)) as never));
console.log("kit Jsonc.parseResult      ", show(Jsonc.parseResult(text)));
console.log("core parse                 ", show(Core.parse(text)));
console.log("kit reads what it wrote    ", show(Jsonc.parseResult(Result.getOrThrow(Jsonc.stringifyResult({ a: "x\u2028y" })))));
console.log("kit edit, setting b to 2   ", show(Result.map(JsoncModifier.modifyResult(text, ["b"], 2), (edits) => JsoncEdit.applyAll(text, edits))));
```

```text
JSON.parse                  {"a":"x\u2028y","b":1}
kit Jsonc.parseResult       refused: JSONC parse failed with 7 errors: UnexpectedEndOfString at 1:6; InvalidSymbol at 2:1; CommaExpected at 2:1; PropertyNameExpected at 2:1; InvalidSymbol at 2:5; UnexpectedEndOfString at 2:6; CloseBraceExpected at 2:10
core parse                  {"a":"x\u2028y","b":1}
kit reads what it wrote     refused: JSONC parse failed with 5 errors: UnexpectedEndOfString at 2:8; InvalidSymbol at 3:1; CommaExpected at 3:1; PropertyNameExpected at 3:1; UnexpectedEndOfString at 3:2
kit edit, setting b to 2    "{\"a\":\"x\u2028y\",\"b\":1},\n  \"b\": 2"
```

```ts
import { PackageJsonFormat } from "@effected/package-json";
import { Option, Result } from "effect";

const ascii = (s: string) => JSON.stringify(s).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
let first = "";
for (const character of ["\u2028", "\u2029"]) {
const lines: string[] = [];
const before = { name: "a", description: `x${character}y`, version: "1.0.0" }, after = { version: "1.0.0", description: `x${character}y` };
const cases: ReadonlyArray<readonly [string, object, string, unknown]> = [
  ["set a key after the character", before, "version", "2.0.0"],
  ["set a key before the character", after, "version", "2.0.0"],
  ["add a key", before, "license", "MIT"],
  ["replace the value that holds it", before, "description", "z"],
  ["remove a key after the character", before, "version", undefined],
  ["remove a key before the character", before, "name", undefined],
];
for (const [layout, indent] of [["one line", undefined], ["indented", 2]] as const) {
  lines.push(layout);
  for (const [label, value, key, next] of cases) {
    const text = JSON.stringify(value, null, indent), edited = PackageJsonFormat.modifyToStringResult(text, [key], next);
    if (Result.isFailure(edited)) { lines.push(`  ${label}: refused, ${edited.failure.message}`); continue; }
    const parsed = Option.getOrUndefined(Result.getSuccess(Result.try(() => JSON.parse(edited.success) as Record<string, unknown>)));
    const copies = edited.success.split(`"${key}":`).length - 1;
    const right = parsed !== undefined && copies === (next === undefined ? 0 : 1) && parsed[key] === next;
    lines.push(`  ${label}: ${right ? "correct" : edited.success === text ? "text unchanged" : parsed === undefined ? "not JSON" : `JSON with ${copies} "${key}" keys, read as ${JSON.stringify(parsed[key])}`}${right ? "" : ` ${ascii(edited.success)}`}`);
  }
}
const report = lines.join("\n");
if (character === "\u2028") first = report;
console.log(character === "\u2028" ? report : `U+2029 gives the same results: ${report.replaceAll("\\u2029", "\\u2028") === first}`);
}
```

```text
one line
  set a key after the character: not JSON "{\"name\":\"a\",\"description\":\"x\u2028y\",\"version\":\"1.0.0\"},\n  \"version\": \"2.0.0\""
  set a key before the character: correct
  add a key: not JSON "{\"name\":\"a\",\"description\":\"x\u2028y\",\"version\":\"1.0.0\"},\n  \"license\": \"MIT\""
  replace the value that holds it: not JSON "{\"name\":\"a\",\"description\":\"z\"\u2028y\",\"version\":\"1.0.0\"}"
  remove a key after the character: text unchanged "{\"name\":\"a\",\"description\":\"x\u2028y\",\"version\":\"1.0.0\"}"
  remove a key before the character: correct
indented
  set a key after the character: JSON with 2 "version" keys, read as "2.0.0" "{\n  \"name\": \"a\",\n  \"description\": \"x\u2028y\",\n  \"version\": \"1.0.0\"\n,\n  \"version\": \"2.0.0\"}"
  set a key before the character: correct
  add a key: correct
  replace the value that holds it: not JSON "{\n  \"name\": \"a\",\n  \"description\": \"z\"\u2028y\",\n  \"version\": \"1.0.0\"\n}"
  remove a key after the character: text unchanged "{\n  \"name\": \"a\",\n  \"description\": \"x\u2028y\",\n  \"version\": \"1.0.0\"\n}"
  remove a key before the character: correct
U+2029 gives the same results: true
```

The probe that shows the third is quoted in the
[toml evaluation](toml-against-core-toml.md#refusals-found-in-the-kit-package).

### Open: where a line comment ends

In the kit a `//` comment ends at U+2028 or U+2029. Since the third fix that
character is then refused, because it stands between tokens. Core lets the comment run
on to the next line feed or carriage return. So the kit refuses a file whose `//`
comment holds one of the two characters, where core accepts it if the rest is valid.

The outcomes ruled for the three defects do not cover comments, and the owner has not
ruled on this case. The kit refuses for now. Letting the comment run on would accept
those files, and would also move text after the character, which the kit had read as
members, into the comment without an error.

## Alternatives rejected

**Retire the package for core's module.** `package-json` would lose editing a
manifest without disturbing it, `engine` would lose the positions it reports, and
consumers would lose formatting, fingerprints and the `Schema` functions. The other
five packages could move with little work.

**Keep the package and read values through core.** This is the closest of the four
packages to being worth it. The kit could return core's answer when core succeeds,
and run its own parser only to describe a failure. That would even fix the first
defect for reading. It would not fix the editor, which uses the kit's scanner, so
the scanner needs the repair in any case. Even then the two would not agree on
everything: the kit accepts other white space between tokens and a second byte order
mark, ends a line comment at U+2028, and stops at 256 nested values. The kit's parser would stay, for the tree and the errors, so a bundle would grow by
about 5 KB. In return a kit package would rest on an unstable module to save a few
hundredths of a millisecond on files of ordinary size.

## The strongest argument against this recommendation

For reading a value, the kit's parser earns nothing on valid input, and on one kind
of valid input it is wrong where core is right. Core is about three times faster
and under a third of the size, and five of the seven packages that use the kit
could read through it. The unstable label is a weak reason to hold back, because
the kit pins one Effect minor at a time and already checks itself against each new
one, so a break would be found before a release. Reading through core would keep
every kit feature and speed up every caller, and the first defect would never have
been there.

## Consequences

- The package is converted to the new module shape, and the defects above are fixed
  when it converts, in commits of their own. The second one can write a broken or a
  wrong file, so it comes first.
- A program that only reads JSONC, and is content with one message on failure,
  may use core with `allowTrailingComma: true`.
- The comparisons above are cheap and exact, so they would make a good permanent
  test, like the one [semver](semver-stays-independent-of-core-semver.md) has
  against core. A sweep over every character would have caught the first defect.
- Look at this again when someone shows JSONC reading to be slow in practice, or
  when core marks its module stable.

## Recommendation

Keep `@effected/jsonc` as it is, and convert it. The price is about 3.5 times the
code (18 KB against 5 KB) and 3 times the reading time (0.03 ms against 0.01 ms for
a `package.json`), paid by every program that bundles it, including those that only
read.

[^owner-ruling]: conversation with the repository owner, 2026-12-28: the recommendations
    of the four evaluations are accepted, and the defects are fixed at conversion.
[^core-jsonc]: `.repos/effect/packages/effect/src/encoding/Jsonc.ts`,
    `parseUnsafe` and `reparse`.
[^core-jsonc-test]: `.repos/effect/packages/effect/test/encoding/Jsonc.test.ts`.
[^core-stability]: `.repos/effect/MIGRATION.md`, "Unstable Module
    System".
