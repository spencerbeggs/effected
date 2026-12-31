---
type: Decision
title: "@effected/yaml evaluated against core Yaml"
description: "Keep @effected/yaml as it is, because pnpm edits workspace files through it and core's effect/encoding/Yaml has no editor, comments or positions; the price is 4.7 times the code and 9 to 22 times the reading time, and the five defects that lost data are fixed."
status: stable
tags:
  - architecture
  - bundle
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: core-yaml
    resource: ../../.repos/effect/packages/effect/src/encoding/Yaml.ts
  - id: core-yaml-test
    resource: ../../.repos/effect/packages/effect/test/encoding/Yaml.test.ts
  - id: core-stability
    resource: ../../.repos/effect/MIGRATION.md
  - id: core-changelog
    resource: ../../.repos/effect/packages/effect/CHANGELOG.md
  - id: kit-yaml
    resource: ../../packages/yaml/src/Yaml.ts
  - id: kit-yaml-format
    resource: ../../packages/yaml/src/YamlFormat.ts
  - id: kit-yaml-suite
    resource: ../../packages/yaml/__test__/e2e/yaml-test-suite.e2e.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T21:16:22Z
x-okfit-integrity:
  generated:
    body: 9bc5860869f49a02
  verified:
    by: human:spencer
    at: 2026-12-31T23:03:31Z
    content: 37bcc8c84333e510
verified:
  - by: human:spencer
    at: 2026-12-29T05:17:41Z
  - by: human:spencer
    at: 2026-12-30T16:14:21Z
  - by: human:spencer
    at: 2026-12-31T23:03:31Z
---

# @effected/yaml evaluated against core Yaml

## Context

Effect 4.2.2 ships a YAML module of its own, `effect/encoding/Yaml`. In this
document "core" means that module and "the kit" means
[`@effected/yaml`](../modules/yaml.md). The owner asked for a written
comparison of the two before the kit package is converted to the new module
shape, so that the package is converted only if it is worth keeping.

Core's module has four functions: `parse`, `parseAll`, `stringify` and
`stringifyAll`.[^core-yaml] They turn YAML text into plain JavaScript values
and back. Core marks the module `@stability unstable`, which Effect defines as
allowing breaking changes in a minor release.[^core-stability] That has
happened once already: in 4.2.0, `Yaml.parse` stopped throwing and began to
return a `Result`, and its rules for scalars, tags and keys
changed.[^core-changelog]

The kit package reads and writes plain values too, and adds a tree of nodes
that carries comments, edits to existing text, a formatter, a linter, a token
stream, an event stream and Effect `Schema` integration.

## Decision

Keep the kit package. The owner accepted this recommendation on
2026-12-28.[^owner-ruling] Kit packages that only read through it are not moved
to core in this rewrite. The defects found are fixed when the package that holds
them converts, test first and in commits apart from the conversion.

The kit package costs about 4.7 times the code of core's module and takes 9 to 22
times as long to read a file, and every program that bundles it pays. The
evaluation found five defects that lose data without an error. They are fixed, and
listed under [Defects found in the kit package](#defects-found-in-the-kit-package).

## What each one offers

Every public member of the kit package is named here. "None" means core has no
equivalent, found by reading core's module, which exports exactly the four
functions above.

| Kit member | Purpose | Core equivalent |
| --- | --- | --- |
| `Yaml.parseResult`, `Yaml.parse` | Read one document, as a `Result` or as an `Effect` with a tracing span | `parse`, a `Result` only |
| `Yaml.parseAllResult`, `Yaml.parseAll` | Read a stream of documents | `parseAll`, a `Result` only |
| `YamlParseOptions` (`strict`, `maxAliasCount`, `uniqueKeys`) | Tune reading | None; the limits are fixed |
| `Yaml.stringifyResult`, `Yaml.stringify` | Write one value | `stringify`, a `Result` only |
| `YamlStringifyOptions` (ten fields: indent, line width, scalar and collection style, key sorting, sequence indent, quote style, quote compatibility, final newline, forced styles) | Tune writing | `indent` only |
| None | Write a stream of documents | `stringifyAll` |
| `Yaml.stripComments`, `Yaml.equals`, `Yaml.equalsValue` | Remove comments; compare by meaning | None |
| `Yaml.YamlFromString`, `Yaml.fromString`, `Yaml.allFromString`, `Yaml.schema`, `Yaml.bind`, `YamlBoundCodec` | Read and write through a `Schema` | None |
| `YamlDocument` (`parse`, `parseResult`, `parseAll`, `parseAllResult`, `schema`, `toValue`, `stringify`, `stringifyResult`), `YamlDirective` | A document as a tree, with its comments, errors and warnings | None |
| `YamlNode`, `YamlScalar`, `YamlMap`, `YamlSeq`, `YamlPair`, `YamlAlias`, and `YamlScalarEncoded`, `YamlMapEncoded`, `YamlSeqEncoded`, `YamlAliasEncoded` | The nodes of that tree, with `find`, `findAtOffset`, `pathOf` and `toValue` | None |
| `ScalarStyle`, `ScalarChomp`, `CollectionStyle`, `QuoteStyle`, `QuoteCompat` | How a node is written | None |
| `YamlFormat.format`, `formatToString`, `modify`, `modifyResult`, `modifyToString`, `modifyToStringResult`, `YamlFormattingOptions`, `YamlModificationError` | Format text; change one value in existing text | None |
| `YamlEdit`, `YamlRange`, `YamlRangeLike`, `YamlPath`, `YamlSegment` | The text edits those return, and how a place is named | None |
| `YamlVisitor`, `YamlVisitorEvent` | The document as a stream of events | None |
| `YamlTokens`, `YamlToken`, `YamlTokenKind` | The text as positioned tokens | None |
| `YamlLint`, `YamlLintConfig`, `YamlLintRuleSetting`, `YamlLintDiagnostic`, `YamlLintSeverity`, `YamlLintContext`, `YamlRule`, `LintLine`, `YamlLintFixReport`, `YamlLintInference`, `YamlLintWithheldFix`, `YamlLintWithheldReason` | A linter with fixes | None |
| `StyleEvidence`, `StyleVote`, `StyleVoteTally`, `StyleFloor`, `StyleFloorTally`, `StyleObservation`, `StyleConflict`, `YamlStyleConflictError` | Working out the style a file already follows | None |
| `YamlParseError`, `YamlStringifyError` | Errors holding a list of positioned diagnostics | `EncodingError`, one message |
| `YamlDiagnostic`, `YamlErrorCode`, `YamlLexErrorCode`, `YamlParseErrorCode`, `YamlComposerErrorCode`, `YamlStringifyErrorCode`, `YamlModifyErrorCode` | One problem, with a code and a position | None |
| `LineIndex`, `LineBreaks`, `LineIndexOptions`, `SourceDiagnostic`, `SourceIndex`, `SourceLocation`, `SourcePosition`, `SourceRange`, `SourceSpan` (from `@effected/source`) | Turn an offset into a line and column | None |

## How each one behaves

The same text was given to both through one script, run from the repository's
scratchpad workspace against `effect` 4.2.2. An output line longer than 130
characters is reported as a length, and an error message is cut at 120.

```ts
import { Yaml, YamlFormat } from "@effected/yaml";
import { Result } from "effect";
import * as Core from "effect/encoding/Yaml";

const ascii = (s: string) => s.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const text = (v: unknown) => ascii(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? `${x}n` : x)) ?? "undefined");
const show = (r: Result.Result<unknown, { _tag: string; message: string }>) =>
  Result.isSuccess(r) ? text(r.success) : ascii(`${r.failure._tag}: ${r.failure.message}`.slice(0, 120));
const both = (label: string, kit: string, core: string) => console.log(`${label}\n  kit  ${kit}\n  core ${core}`);

const read: Record<string, string> = {
  "plain mapping (should agree)": "a: 1\nb: [x, y]\n",
  "byte order mark": "\uFEFFa: 1\n",
  "CRLF and a block scalar": "a: |\r\n  x\r\n  y\r\n",
  "duplicate key": "a: 1\nb: 2\na: 3\n",
  "two unknown aliases": "a: *x\nb: *y\n",
  "unclosed list": "a: 1\nb: [1, 2\nc: 3\n",
  "explicit key": "? a\n: 1\n",
  "anchor on a key": "&k a: 1\nb: *k\n",
  "custom tag": "a: !Ref Bucket\n",
  "merge key": "base: &b {x: 1}\nd:\n  <<: *b\n  y: 2\n",
  "integer past 2^53": "a: 9007199254740993\n",
  "control character": 'a: "x\u0001y"\n',
  "two documents": "a: 1\n---\nb: 2\n",
  "a mapping as a key": "{a: 1}: 2\n",
  "101 aliases of one scalar": `x: &a 1\nl: [${Array(101).fill("*a").join(", ")}]\n`,
  "257 nested lists": "[".repeat(257) + "]".repeat(257),
};
for (const [label, input] of Object.entries(read)) {
  const cut = (s: string) => (s.length > 130 ? `ok, ${s.length} characters` : s);
  both(label, cut(show(Yaml.parseResult(input))), cut(show(Core.parse(input))));
}
const write: Record<string, unknown> = {
  "write: strings (should mostly agree)": { a: "true", b: ["x"] },
  "write: YAML 1.1 words": { a: "yes", b: "2024-01-01" },
  "write: a Date": { a: new Date(0) },
  "write: a bigint": { a: 1n },
  "write: a lone U+2028": { a: "\u2028" },
};
for (const [label, value] of Object.entries(write)) both(label, show(Yaml.stringifyResult(value)), show(Core.stringify(value)));
const back = (r: Result.Result<string, unknown>, parse: (s: string) => Result.Result<unknown, any>) => show(parse(Result.getOrThrow(r)));
both("the U+2028 text read back", back(Yaml.stringifyResult({ a: "\u2028" }), Yaml.parseResult), back(Core.stringify({ a: "\u2028" }), Core.parse));

const source = "# header\r\nname:   app   # the name\r\nport: '80'\r\n";
const coreEdit = { ...(Result.getOrThrow(Core.parse(source)) as object), port: 90 };
both("edit: replace a value", show(YamlFormat.modifyToStringResult(source, ["port"], 90)), show(Core.stringify(coreEdit)));
both("edit: add a key", show(YamlFormat.modifyToStringResult(source, ["host"], "h")), "none");
```

It printed:

```text
plain mapping (should agree)
  kit  {"a":1,"b":["x","y"]}
  core {"a":1,"b":["x","y"]}
byte order mark
  kit  {"a":1}
  core {"a":1}
CRLF and a block scalar
  kit  {"a":"x\ny\n"}
  core {"a":"x\ny\n"}
duplicate key
  kit  YamlParseError: YAML parse failed with 1 error: DuplicateKey at 3:1
  core EncodingError: Duplicate key 'a' at line 3
two unknown aliases
  kit  YamlParseError: YAML parse failed with 2 errors: UndefinedAlias at 1:4; UndefinedAlias at 2:4
  core EncodingError: Unknown YAML alias '*x'
unclosed list
  kit  YamlParseError: YAML parse failed with 3 errors: InvalidIndentation at 3:1; MalformedFlowCollection at 2:4; UnexpectedTo
  core EncodingError: Expected ',' at flow offset 5
explicit key
  kit  {"a":1}
  core EncodingError: YAML explicit keys (`?`) are not supported at line 1
anchor on a key
  kit  {"a":1,"b":"a"}
  core EncodingError: Mapping keys cannot carry an anchor, tag or alias at line 1
custom tag
  kit  {"a":"Bucket"}
  core EncodingError: Unsupported YAML tag '!Ref', only the core tags !!str, !!int, !!float, !!bool, !!null, !!seq, !!map are s
merge key
  kit  {"base":{"x":1},"d":{"<<":{"x":1},"y":2}}
  core {"base":{"x":1},"d":{"x":1,"y":2}}
integer past 2^53
  kit  {"a":"9007199254740993n"}
  core {"a":9007199254740992}
control character
  kit  YamlParseError: YAML parse failed with 1 error: UnexpectedCharacter at 1:6
  core {"a":"x\u0001y"}
two documents
  kit  {"a":1}
  core EncodingError: Expected a single YAML document, use parseAll to parse a document stream at line 2
a mapping as a key
  kit  {"":2}
  core {"{a: 1}":2}
101 aliases of one scalar
  kit  YamlParseError: YAML parse failed with 1 error: AliasCountExceeded at 2:405
  core ok, 215 characters
257 nested lists
  kit  YamlParseError: YAML parse failed with 1 error: NestingDepthExceeded at 1:257
  core ok, 514 characters
write: strings (should mostly agree)
  kit  "a: 'true'\nb:\n- x\n"
  core "a: \"true\"\nb:\n  - x\n"
write: YAML 1.1 words
  kit  "a: yes\nb: 2024-01-01\n"
  core "a: \"yes\"\nb: \"2024-01-01\"\n"
write: a Date
  kit  "a: {}\n"
  core "a: \"1970-01-01T00:00:00.000Z\"\n"
write: a bigint
  kit  "a: 1\n"
  core EncodingError: Cannot print a bigint at value.a
write: a lone U+2028
  kit  "a: \u2028\n"
  core "a: \"\\L\"\n"
the U+2028 text read back
  kit  {"a":null}
  core {"a":"\u2028"}
edit: replace a value
  kit  "# header\r\nname:   app   # the name\r\nport: 90\r\n"
  core "name: app\nport: 90\n"
edit: add a key
  kit  "# header\nname: app # the name\nport: '80'\nhost: h\n"
  core none
```

What the output shows:

- **Editing.** The kit changed `port` in the text and left every other byte
  alone, the comment, the odd spacing and the CRLF line endings included. Core
  can only read the value and print a new document, which lost both comments.
- **Only that kind of edit is local.** Replacing one scalar with another touches
  nothing else. Adding a key kept the comments but printed the whole document
  again: the spacing around `app` was normalized and every CRLF became LF.
  Appending to a list, removing a key and writing a list do the same, and removing
  the first key also deletes the comment above it. The probe is under
  [Defects found in the kit package](#defects-found-in-the-kit-package).
- **Byte order mark and CRLF.** Both accept both.
- **Errors.** The kit reports every problem, each with a code, an offset, a line
  and a column. Core stops at the first, and its `EncodingError` has only
  `kind`, `module`, `input` and `message`. The position, when there is one, is a
  line number or an offset inside a flow collection written into the message
  text. An unknown alias has none.
- **Limits.** The kit stops at 256 nested collections and at 100 aliases, the
  second of which refuses an ordinary document with 101 aliases unless the
  caller raises `maxAliasCount`. Core stops at 1,000 nested collections and does
  not limit aliases, because an alias shares the object it points to.
- **Merge keys.** Core applies `<<`, a YAML 1.1 feature that copies one mapping
  into another. The kit leaves `<<` in the value as an ordinary key.
- **Integers past 2^53.** The kit returns a `bigint`. Core returns a rounded
  `number`.

The probe also found places where the kit is the worse of the two: the `Date`, the
lone U+2028, the second document and the mapping used as a key.

## Conformance

Both target YAML 1.2. The kit runs the official yaml-test-suite, 402 cases
committed in the package, with no case skipped.[^kit-yaml-suite] Core's tests
run no such suite; they are written by hand, with expected values checked
against the `yaml` and `js-yaml` packages.[^core-yaml-test] This script ran the
kit's copy of the suite through both, at their default settings:

```ts
import { Yaml } from "@effected/yaml";
import { Result } from "effect";
import * as Core from "effect/encoding/Yaml";
import { loadAllTestCases } from "../../../packages/yaml/__test__/e2e/support/suite.js";

const same = (a: any, b: any): boolean =>
  Object.is(a, b) || (a === 0 && b === 0) ||
  (!!a && !!b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b) &&
    Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => Object.hasOwn(b, k) && same(a[k], b[k])));

const engines = { kit: [Yaml.parseResult, Yaml.parseAllResult], core: [Core.parse, Core.parseAll] } as const;
for (const [name, [one, all]] of Object.entries(engines)) {
  const n = { valid: 0, accepted: 0, valued: 0, right: 0, invalid: 0, refused: 0 };
  const reasons = new Map<string, number>(), wrong: string[] = [], letThrough: string[] = [];
  for (const c of loadAllTestCases()) {
    const r: Result.Result<unknown, { message: string }> = c.isMultiDocument ? all(c.yaml) : one(c.yaml);
    if (c.isError) {
      n.invalid++;
      if (Result.isFailure(r)) n.refused++;
      else letThrough.push(c.id);
      continue;
    }
    n.valid++;
    if (c.json !== undefined) n.valued++;
    if (Result.isFailure(r)) {
      const why = r.failure.message.replace(/( at (line|flow offset) \d+|'[^']*'|, .*$)/g, "").trim();
      reasons.set(why, (reasons.get(why) ?? 0) + 1);
      continue;
    }
    n.accepted++;
    if (c.json !== undefined) same(r.success, c.json) ? n.right++ : wrong.push(c.id);
  }
  console.log(`${name}: accepts ${n.accepted} of ${n.valid} valid, right value for ${n.right} of ${n.valued}, refuses ${n.refused} of ${n.invalid} invalid`);
  console.log(`  wrong value: ${wrong.join(" ") || "none"}; invalid but accepted: ${letThrough.join(" ") || "none"}`);
  for (const [why, count] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`  refused ${count}: ${why}`);
}
```

```text
kit: accepts 307 of 308 valid, right value for 274 of 274, refuses 94 of 94 invalid
  wrong value: none; invalid but accepted: none
  refused 1: YAML parse failed with 1 error: DuplicateKey at 2:1
core: accepts 222 of 308 valid, right value for 208 of 274, refuses 87 of 94 invalid
  wrong value: JEF9/02 L24T/01; invalid but accepted: 2G84/00 2G84/01 9MAG CTN5 CVW2 S4GJ X4QW
  refused 23: YAML explicit keys (`?`) are not supported
  refused 16: Mapping keys cannot carry an anchor
  refused 13: Unsupported YAML tag
  refused 13: Tabs cannot be used for YAML indentation
  refused 11: Unsupported YAML directive
  refused 4: Unsupported YAML version
  refused 2: A flow collection cannot be a mapping key
  refused 1: Duplicate key
  refused 1: Flow mapping key  has no value
  refused 1: Expected a single YAML document
  refused 1: A flow plain scalar cannot contain  or
```

The one valid case the kit refuses has a duplicate key, which its `uniqueKeys`
option allows.

The kit's score of 274 right values out of 274 does not mean it reads every valid
document correctly. The suite has no plain value that begins or ends with a
no-break space, U+2028, U+3000 or a similar character, and for those the kit
returns the wrong string.

Core refuses most of its 86 on purpose: its documentation lists
explicit keys (`? key`), properties on keys, custom tags and other directives as
unsupported.[^core-yaml] The seven invalid documents it accepts and the two
wrong values are not documented.

The suite is built from rare syntax, so a second script read every tracked data
file in this repository, except the two test suites, through both:

```ts
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { Jsonc } from "@effected/jsonc";
import { Toml } from "@effected/toml";
import { Yaml } from "@effected/yaml";
import { Result } from "effect";
import * as CoreJsonc from "effect/encoding/Jsonc";
import * as CoreToml from "effect/encoding/Toml";
import * as CoreYaml from "effect/encoding/Yaml";

type Parse = (text: string) => Result.Result<unknown, { readonly message: string }>;
const formats: ReadonlyArray<readonly [string, ReadonlyArray<string>, Parse, Parse]> = [
  ["yaml", ["*.yaml", "*.yml"], (s) => Yaml.parseAllResult(s), CoreYaml.parseAll],
  ["toml", ["*.toml"], (s) => Toml.parseResult(s), CoreToml.parse],
  ["jsonc", ["*.json", "*.jsonc"], (s) => Jsonc.parseResult(s), (s) => CoreJsonc.parse(s, { allowTrailingComma: true })],
];
const root = new URL("../../../", import.meta.url).pathname;
const plain = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x) => (typeof x === "bigint" ? `${x}n` : x)) ?? "null");
for (const [name, globs, kit, core] of formats) {
  const listed = execFileSync("git", ["ls-files", ...globs], { cwd: root, encoding: "utf8", maxBuffer: 1e9 }).trim().split("\n");
  const files = listed.filter((f) => !/fixtures\/(yaml-test-suite|toml-test)/.test(f));
  let same = 0, bothFail = 0;
  const differ: string[] = [];
  for (const file of files) {
    const text = readFileSync(root + file, "utf8"), k = kit(text), c = core(text);
    if (Result.isFailure(k) && Result.isFailure(c)) bothFail++;
    else if (Result.isSuccess(k) && Result.isSuccess(c) && isDeepStrictEqual(plain(k.success), plain(c.success))) same++;
    else differ.push(`${file}\n    kit ${Result.isSuccess(k) ? "ok" : k.failure.message.slice(0, 80)}; core ${Result.isSuccess(c) ? "ok" : c.failure.message.slice(0, 80)}`);
  }
  console.log(`${name}: ${files.length} files, ${same} same value, ${bothFail} refused by both, ${differ.length} differ`);
  for (const d of differ) console.log(`  ${d}`);
}
```

```text
yaml: 155 files, 147 same value, 0 refused by both, 8 differ
  packages/yaml/__test__/fixtures/explicit-key/boundary-1025-explicit.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 1
  packages/yaml/__test__/fixtures/explicit-key/map-value.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 1
  packages/yaml/__test__/fixtures/explicit-key/null-value.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 1
  packages/yaml/__test__/fixtures/explicit-key/pnpm-snapshots.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 2
  packages/yaml/__test__/fixtures/explicit-key/scalar-value.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 1
  packages/yaml/__test__/fixtures/explicit-key/seq-value.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 1
  packages/yaml/__test__/fixtures/explicit-key/single-pair-map-value.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 1
  packages/yaml/__test__/fixtures/explicit-key/two-entries.yaml
    kit ok; core YAML explicit keys (`?`) are not supported at line 1
toml: 12 files, 12 same value, 0 refused by both, 0 differ
jsonc: 1006 files, 1006 same value, 0 refused by both, 0 differ
```

The eight YAML files that differ are all kit test fixtures for explicit keys. One
of them, `pnpm-snapshots.yaml`, has the shape of a lockfile whose package keys
are very long.

## Cost

Sizes are minified bytes, with the gzipped size in brackets, of a file that
imports one member and nothing else, with `effect` left out. That is the method
of `lib/scripts/bundle-budgets.ts`. For core, "own code" leaves out the shared
Effect modules in the same way.

| Consumer of | Kit, rolldown | Kit, esbuild | Core's own code, rolldown | Core's own code, esbuild |
| --- | --- | --- | --- | --- |
| Read one document | 105,049 (27,661) | 106,064 (29,762) | 22,287 (7,382) | 22,436 (7,574) |
| Write one value | 105,053 (27,663) | 106,068 (29,763) | 6,168 (2,784) | 6,156 (2,858) |
| Both | the same code as either | the same code as either | 27,380 (9,284) | 27,577 (9,562) |
| Change a value in existing text | 126,623 (32,761) | 128,172 (35,557) | no such function | no such function |

Reading and writing cost the same in the kit because both are static methods of
one class, `Yaml`, and a bundler keeps a class whole. The new module shape makes
each of them a separate function, which should let a bundler drop the unused one.
How many bytes that saves has not been measured.

The kit's source is 19,396 lines and core's is 1,973.

Times are medians, with the kit running as the minified bundle measured above:

| Input | Kit | Core | Kit / core |
| --- | --- | --- | --- |
| A GitHub workflow, `release.yml` (1 KB) | 0.155 ms | 0.011 ms | 14 |
| `pnpm-workspace.yaml` (13 KB) | 1.51 ms | 0.177 ms | 9 |
| `pnpm-lock.yaml` (479 KB) | 75.1 ms | 5.31 ms | 14 |
| 20,000 generated entries (549 KB) | 322 ms | 14.7 ms | 22 |

For the small files most programs read, the difference is a millisecond or two.
The extra 83 KB of code is the larger cost, and every program that bundles the
kit's reader carries it.

### The size and timing scripts

These two scripts measured all four packages. The other three evaluations link
here. The machine was an Apple M4 Pro under Node 26.15, busy with other work
(load average about 20). A second run gave ratios within 15% of the first.

```ts
// Minified bytes (gzip) of a file that imports one member, with `effect` left out. Writes each bundle to OUT for timing.ts.
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { Effect } from "effect";
import { build } from "esbuild";
import { type Bundler, bundle } from "../../../lib/scripts/bundle-budgets.js";

const ROOT = new URL("../../../", import.meta.url).pathname, OUT = process.env.OUT!;
const { rolldown } = await import(createRequire(join(ROOT, "packages/bundler/package.json")).resolve("rolldown"));
const size = (code: string) => `${Buffer.byteLength(code)} (${gzipSync(code).length})`;
mkdirSync(OUT, { recursive: true });

const kit = ["yaml Yaml.parseResult", "yaml Yaml.stringifyResult", "yaml YamlFormat.modifyResult", "toml Toml.parseResult", "toml Toml.stringifyResult", "toml TomlFormat.modifyResult",
  "jsonc Jsonc.parseResult", "jsonc JsoncModifier.modifyResult", "glob GlobPattern.compileResult", "glob GlobSet.compileResult", "glob Wildcard.compile"];
for (const row of kit) {
  const [name, member] = row.split(" ") as [string, string];
  const code = (bundler: Bundler) => Effect.runPromise(bundle({ package: `@effected/${name}`, entry: ".", member, marker: "", rolldown: 0, esbuild: 0 }, bundler));
  const rolled = await code("rolldown");
  writeFileSync(join(OUT, `kit-${member}.mjs`), rolled.replace(/globalThis\.keep=([^;]+);?/, "export const keep=$1;"));
  console.log(`kit  ${member}: rolldown ${size(rolled)}, esbuild ${size(await code("esbuild"))}`);
}
// Core has no package of its own to leave out, so every effect file but the module's own is external.
const core: ReadonlyArray<readonly [string, string, RegExp]> = [
  ["effect/encoding/Yaml", "parse", /Yaml\.js$/], ["effect/encoding/Yaml", "stringify", /Yaml\.js$/], ["effect/encoding/Yaml", "parse,stringify", /Yaml\.js$/],
  ["effect/encoding/Toml", "parse", /Toml\.js$/], ["effect/encoding/Jsonc", "parse", /Jsonc\.js$|jsonParser\.js$/],
  ["effect/Glob", "make,match", /Glob\.js$|internal\/glob\.js$/], ["effect/PathFilter", "select,excludes", /PathFilter\.js$|internal\/(glob|pathFilter)\.js$/i],
];
for (const [spec, members, own] of core) {
  const input = join(ROOT, "scratchpad/probes/t9q/.consumer.mjs");
  writeFileSync(input, `import * as M from "${spec}";\nexport const keep = [${members.split(",").map((m) => `M.${m}`)}];\n`);
  const external = (id: string, from: string | undefined) => from !== undefined && from !== input && !own.test(id);
  const b = await rolldown({ input, platform: "node", external });
  const rolled = (await b.generate({ format: "esm", minify: true })).output[0].code as string;
  await b.close();
  const plugin = { name: "own", setup: (p: any) => p.onResolve({ filter: /.*/ }, (a: any) => (external(a.path, a.importer || undefined) ? { path: a.path, external: true } : undefined)) };
  const es = await build({ entryPoints: [input], bundle: true, format: "esm", platform: "node", minify: true, write: false, plugins: [plugin] });
  console.log(`core ${spec} ${members}: rolldown ${size(rolled)}, esbuild ${size(es.outputFiles[0]!.text)}`);
}
```

```text
kit  Yaml.parseResult: rolldown 105049 (27661), esbuild 106064 (29762)
kit  Yaml.stringifyResult: rolldown 105053 (27663), esbuild 106068 (29763)
kit  YamlFormat.modifyResult: rolldown 126623 (32761), esbuild 128172 (35557)
kit  Toml.parseResult: rolldown 31092 (9530), esbuild 30567 (9999)
kit  Toml.stringifyResult: rolldown 31096 (9530), esbuild 30571 (9999)
kit  TomlFormat.modifyResult: rolldown 47957 (14112), esbuild 47613 (14951)
kit  Jsonc.parseResult: rolldown 18298 (5693), esbuild 18213 (5864)
kit  JsoncModifier.modifyResult: rolldown 25240 (7888), esbuild 25120 (8186)
kit  GlobPattern.compileResult: rolldown 49769 (16991), esbuild 48993 (17602)
kit  GlobSet.compileResult: rolldown 52513 (17812), esbuild 51685 (18515)
kit  Wildcard.compile: rolldown 1146 (674), esbuild 1132 (670)
core effect/encoding/Yaml parse: rolldown 22287 (7382), esbuild 22436 (7574)
core effect/encoding/Yaml stringify: rolldown 6168 (2784), esbuild 6156 (2858)
core effect/encoding/Yaml parse,stringify: rolldown 27380 (9284), esbuild 27577 (9562)
core effect/encoding/Toml parse: rolldown 8555 (2845), esbuild 8450 (2864)
core effect/encoding/Jsonc parse: rolldown 5239 (2388), esbuild 5079 (2368)
core effect/Glob make,match: rolldown 8544 (3317), esbuild 7723 (3320)
core effect/PathFilter select,excludes: rolldown 12870 (4818), esbuild 12210 (4961)
```

```js
// The bundles size.ts wrote for the kit, and the installed effect for core, under plain Node.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [out, root] = process.argv.slice(2);
const effect = (spec) => import(pathToFileURL(createRequire(join(root, "scratchpad/package.json")).resolve(spec)).href);
const kit = async (member) => (await import(pathToFileURL(join(out, `kit-${member}.mjs`)).href)).keep;
const [Yaml, Toml, Jsonc, Glob] = await Promise.all([effect("effect/encoding/Yaml"), effect("effect/encoding/Toml"), effect("effect/encoding/Jsonc"), effect("effect/Glob")]);
const [yaml, toml, jsonc, glob] = [await kit("Yaml.parseResult"), await kit("Toml.parseResult"), await kit("Jsonc.parseResult"), await kit("GlobPattern.compileResult")];
const median = (f, runs) => {
  for (let i = 0; i < runs / 5; i++) f();
  const times = Array.from({ length: runs }, () => { const start = performance.now(); f(); return performance.now() - start; });
  return times.sort((a, b) => a - b)[Math.floor(runs / 2)];
};
const print = (label, k, c, runs = 501) => { const [a, b] = [median(k, runs), median(c, runs)]; console.log(`${label}: kit ${a.toPrecision(3)} ms, core ${b.toPrecision(3)} ms, ratio ${(a / b).toFixed(1)}`); };
const parsers = { yaml: [yaml, (s) => Yaml.parse(s)], toml: [toml, (s) => Toml.parse(s)], jsonc: [jsonc, (s) => Jsonc.parse(s, { allowTrailingComma: true })] };
const files = ["yaml .github/workflows/release.yml", "yaml pnpm-workspace.yaml", "yaml pnpm-lock.yaml", "toml .config/okfit.toml", "toml packages/plugin/effected.toml", "jsonc tsconfig.json", "jsonc package.json"];
for (const row of files) {
  const [format, file] = row.split(" "), text = readFileSync(join(root, file), "utf8");
  // The lockfile is a stream of documents: read its last one, which is nearly all of it.
  const last = file === "pnpm-lock.yaml" ? text.slice(text.lastIndexOf("\n---\n") + 5) : text;
  print(`${row} (${last.length} characters)`, () => parsers[format][0](last), () => parsers[format][1](last), last.length > 100_000 ? 25 : 501);
}
const entries = (f, join) => Array.from({ length: 20_000 }, (_, i) => f(i)).join(join);
const large = { yaml: entries((i) => `key${i}: {a: 1, b: [x, y]}`, "\n"), toml: entries((i) => `key${i} = { a = 1, b = ["x", "y"] }`, "\n"), jsonc: `{${entries((i) => `"key${i}": {"a": 1, "b": ["x", "y"]}`, ",\n")}}` };
for (const [format, text] of Object.entries(large)) print(`${format}, 20,000 entries (${text.length} characters)`, () => parsers[format][0](text), () => parsers[format][1](text), 25);
const pattern = "packages/*/src/**/*.{ts,tsx}", path = "packages/a/src/b/c.ts", k = glob(pattern).success, c = Glob.make(pattern);
print("glob, compile one pattern", () => glob(pattern), () => Glob.make(pattern));
print("glob, match 1,000 paths", () => { for (let i = 0; i < 1000; i++) k.matches(path); }, () => { for (let i = 0; i < 1000; i++) Glob.match(c, path); });
```

```text
yaml .github/workflows/release.yml (1230 characters): kit 0.155 ms, core 0.0111 ms, ratio 14.0
yaml pnpm-workspace.yaml (13059 characters): kit 1.51 ms, core 0.177 ms, ratio 8.5
yaml pnpm-lock.yaml (479381 characters): kit 75.1 ms, core 5.31 ms, ratio 14.1
toml .config/okfit.toml (1145 characters): kit 0.0245 ms, core 0.0119 ms, ratio 2.1
toml packages/plugin/effected.toml (2090 characters): kit 0.0366 ms, core 0.0156 ms, ratio 2.3
jsonc tsconfig.json (774 characters): kit 0.00442 ms, core 0.00125 ms, ratio 3.5
jsonc package.json (5317 characters): kit 0.0269 ms, core 0.00846 ms, ratio 3.2
yaml, 20,000 entries (548889 characters): kit 322 ms, core 14.7 ms, ratio 21.9
toml, 20,000 entries (728889 characters): kit 102 ms, core 24.9 ms, ratio 4.1
jsonc, 20,000 entries (768890 characters): kit 13.7 ms, core 4.61 ms, ratio 3.0
glob, compile one pattern: kit 0.0136 ms, core 0.00267 ms, ratio 5.1
glob, match 1,000 paths: kit 0.192 ms, core 0.102 ms, ratio 1.9
```

## Who depends on the kit package

Ten packages depend on it. `cli-kit` and `lockfiles` have it for development
only. "Could core serve it?" is judged from each call site.

| Package | What it uses | Could core serve it? |
| --- | --- | --- |
| `pnpm` | `Yaml.parseAll` on lockfiles; `YamlFormat.modifyToStringResult`, `YamlDocument`, the node classes and `YamlLint` to edit `pnpm-workspace.yaml` in the file's own style | No. It adds, removes and reorders entries and keeps their comments |
| `bundler` | `Yaml.parseResult`; `YamlFormat.modifyToStringResult` to replace a path in a copy of `action.yml` | Reading, yes. The replacement, which keeps the comments, no |
| `config-file` | `Yaml.parse`, `Yaml.stringify`, in its YAML codec | Values, yes. Its errors expose the line and column from the kit's diagnostics, which core gives only inside a message |
| `markdown` | `Yaml.parseResult`, `Yaml.stringifyResult`, for front matter | The same as `config-file` |
| `workspaces` | `Yaml.parse`, `Yaml.parseResult`; one `YamlFormat.modifyToStringResult` | Yes. Its one edit removes a key from a scratch copy of pnpm's configuration, where comments do not matter |
| `changesets` | `Yaml.parseResult`, `Yaml.stringifyResult` | Yes |
| `github-actions` | `Yaml.parseResult`, on `action.yml` | Yes |
| `markdown`, its config reader | `Yaml.parseResult`, on its configuration file | Yes |
| `app`, `xdg` | Nothing in their source; they declare it because `config-file` asks for it | Not applicable |

"Yes" still means the changes of behaviour shown above: core would apply merge
keys, and refuse explicit keys and custom tags.

Inside the kit, then, the case for editing is `pnpm`, and one replacement in
`bundler`. `pnpm` also works around the editor: it puts CRLF line endings back
itself, because the edit turns them into LF.

## Defects found in the kit package

This script reproduces each defect:

```ts
import { Yaml, YamlDocument, YamlFormat } from "@effected/yaml";
import { Result } from "effect";
import * as Core from "effect/encoding/Yaml";

const ascii = (s: string) => s.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
const show = (r: Result.Result<unknown, { message: string }>) => (Result.isSuccess(r) ? ascii(JSON.stringify(r.success)) : `refused: ${r.failure.message}`);

console.log("A plain value with one of these characters at each end, read from valid YAML");
for (const code of ["00a0", "2028", "2029", "3000", "feff", "2003", "0085"]) {
  const c = String.fromCharCode(Number.parseInt(code, 16)), text = `v: ${c}x${c}\n`;
  const written = Result.getOrThrow(Yaml.stringifyResult({ v: `${c}x${c}` })), core = Core.stringify({ v: `${c}x${c}` });
  console.log(`  U+${code.toUpperCase()}: kit ${show(Yaml.parseResult(text))}, core ${show(Core.parse(text))}; written then read: kit ${show(Yaml.parseResult(written))}, core ${show(Result.flatMap(core, Core.parse))}`);
}
console.log("Mappings as keys");
for (const text of ["{a: 1}: 2\n", "? {a: 1}\n: 2\n? {c: 1}\n: 3\n", "[a]: 1\n[b]: 2\n"]) console.log(`  ${JSON.stringify(text)}: kit ${show(Yaml.parseResult(text))}, core ${show(Core.parse(text))}`);
console.log("Values with no YAML form");
for (const [label, value] of [["Date", new Date(0)], ["Map", new Map([["k", 1]])], ["Set", new Set([1])], ["class with a private field", new (class { #x = 1; get x() { return this.#x; } })()]] as const)
  console.log(`  ${label}: kit ${show(Yaml.stringifyResult({ v: value }))}, core ${show(Core.stringify({ v: value }))}`);
console.log("Two documents given to the functions that read one");
const two = "a: 1\n---\nb: 2\n", doc = Result.getOrThrow(YamlDocument.parseResult(two));
console.log(`  kit Yaml.parseResult ${show(Yaml.parseResult(two))}; YamlDocument.parseResult ${doc.errors.length} errors, ${doc.warnings.length} warnings; core ${show(Core.parse(two))}`);

const source = "# header\r\nname:   app   # the name\r\nport: 80\r\non:\r\n    - push\r\n    - pull\r\n";
console.log(`Edits to ${JSON.stringify(source)}`);
const edits: ReadonlyArray<readonly [string, ReadonlyArray<string | number>, unknown]> = [
  ["replace a scalar", ["port"], 90], ["add a key", ["host"], "h"], ["append to a list", ["on", 2], "tag"], ["remove a key", ["port"], undefined],
  ["remove the first key", ["name"], undefined], ["replace a scalar with a list", ["port"], [1]], ["replace a list item", ["on", 0], "tag"],
];
for (const [label, path, value] of edits) console.log(`  ${label}: ${show(YamlFormat.modifyToStringResult(source, path, value))}`);
console.log("Aliases of one scalar, default options");
for (const n of [100, 101]) { const text = `x: &a 1\nl: [${Array(n).fill("*a").join(", ")}]\n`; console.log(`  ${n}: kit ${Result.isSuccess(Yaml.parseResult(text)) ? "ok" : show(Yaml.parseResult(text))}, core ${Result.isSuccess(Core.parse(text)) ? "ok" : "refused"}`); }
console.log("Errors reported for nested lists");
for (const n of [257, 1000, 100_000]) { const r = Yaml.parseResult("[".repeat(n) + "]".repeat(n)); console.log(`  ${n} levels: kit ${Result.isFailure(r) ? r.failure.diagnostics.length : 0}`); }
```

```text
A plain value with one of these characters at each end, read from valid YAML
  U+00A0: kit {"v":"x"}, core {"v":"\u00a0x\u00a0"}; written then read: kit {"v":"x"}, core {"v":"\u00a0x\u00a0"}
  U+2028: kit {"v":"x"}, core {"v":"\u2028x\u2028"}; written then read: kit {"v":"x"}, core {"v":"\u2028x\u2028"}
  U+2029: kit {"v":"x"}, core {"v":"\u2029x\u2029"}; written then read: kit {"v":"x"}, core {"v":"\u2029x\u2029"}
  U+3000: kit {"v":"x"}, core {"v":"\u3000x\u3000"}; written then read: kit {"v":"x"}, core {"v":"\u3000x\u3000"}
  U+FEFF: kit {"v":"x"}, core {"v":"\ufeffx\ufeff"}; written then read: kit {"v":"x"}, core {"v":"\ufeffx\ufeff"}
  U+2003: kit {"v":"x"}, core {"v":"\u2003x\u2003"}; written then read: kit {"v":"x"}, core {"v":"\u2003x\u2003"}
  U+0085: kit {"v":"\u0085x\u0085"}, core {"v":"\u0085x\u0085"}; written then read: kit {"v":"\u0085x\u0085"}, core {"v":"\u0085x\u0085"}
Mappings as keys
  "{a: 1}: 2\n": kit {"":2}, core {"{a: 1}":2}
  "? {a: 1}\n: 2\n? {c: 1}\n: 3\n": kit {"":3}, core refused: YAML explicit keys (`?`) are not supported at line 1
  "[a]: 1\n[b]: 2\n": kit {"":2}, core {"[a]":1,"[b]":2}
Values with no YAML form
  Date: kit "v: {}\n", core "v: \"1970-01-01T00:00:00.000Z\"\n"
  Map: kit "v: {}\n", core refused: Cannot print a Map instance without toJSON at value.v
  Set: kit "v: {}\n", core refused: Cannot print a Set instance without toJSON at value.v
  class with a private field: kit "v: {}\n", core refused: Cannot print a object instance without toJSON at value.v
Two documents given to the functions that read one
  kit Yaml.parseResult {"a":1}; YamlDocument.parseResult 0 errors, 0 warnings; core refused: Expected a single YAML document, use parseAll to parse a document stream at line 2
Edits to "# header\r\nname:   app   # the name\r\nport: 80\r\non:\r\n    - push\r\n    - pull\r\n"
  replace a scalar: "# header\r\nname:   app   # the name\r\nport: 90\r\non:\r\n    - push\r\n    - pull\r\n"
  add a key: "# header\nname: app # the name\nport: 80\non:\n- push\n- pull\nhost: h\n"
  append to a list: "# header\nname: app # the name\nport: 80\non:\n- push\n- pull\n- tag\n"
  remove a key: "# header\nname: app # the name\non:\n- push\n- pull\n"
  remove the first key: "port: 80\non:\n- push\n- pull\n"
  replace a scalar with a list: "# header\nname: app # the name\nport:\n- 1\non:\n- push\n- pull\n"
  replace a list item: "# header\r\nname:   app   # the name\r\nport: 80\r\non:\r\n    - tag\r\n    - pull\r\n"
Aliases of one scalar, default options
  100: kit ok, core ok
  101: kit refused: YAML parse failed with 1 error: AliasCountExceeded at 2:405, core ok
Errors reported for nested lists
  257 levels: kit 1
  1000 levels: kit 737
  100000 levels: kit 99737
```

The repository owner ruled on 2026-12-28 on the results that were open: the writing
of dates and collections, keys that are not scalars, a second document and structural
edits.[^owner-ruling]

Five of them lose data without an error:

1. **Reading drops characters at the ends of a plain value.** YAML's white space
   is the space and the tab only. The kit also strips the no-break space, U+2028,
   U+3000, U+FEFF and others, so valid YAML reads as the wrong value. Its writer
   leaves such a string unquoted, so the kit cannot read back its own output.

   Expected after the fix: only the space and the tab are stripped. A plain value keeps
   the no-break space, U+2028, U+3000, U+FEFF and the rest, and the writer quotes any
   string that would not read back as itself.

   Fixed: `fix(yaml): strip only the space and the tab from a plain value`, ledger `0078`,
   and `fix(yaml): read back every string the writer writes`, ledger `0085`.
2. **`Yaml.stringifyResult` writes a `Date`, `Map` or `Set` as `{}`.** So does any
   object with no properties of its own. Core writes the date and refuses the
   others.

   Expected after the fix: a `Date` is written as its quoted ISO 8601 string, as core
   writes it. A `Map`, a `Set` and the other objects core refuses are refused with a
   typed error.

   Fixed: `fix(yaml)!: write a date as its ISO string and refuse values with no YAML form`,
   ledger `0079`.
3. **A mapping or list used as a key becomes the empty string.** Two such keys
   collide, and the first entry is lost.

   Expected after the fix: a mapping or list used as a key is refused with a typed
   error when the document is read into a plain value.

   Fixed: `fix(yaml)!: refuse a mapping or a list used as a key`, ledger `0080`.
4. **A second document is dropped.** `Yaml.parseResult` returns the first and
   `YamlDocument.parseResult` reports no error and no warning.

   Expected after the fix: a function that reads one document fails on a stream of
   several, with an error that names the multi-document functions. The lint engine does
   not change: `buildContext` in `YamlLint.ts` reads the first document through the
   internal `composeFirstDocument`, not through `Yaml.parse`. Only the comments that say
   its scope matches `Yaml.parse` change, in `YamlLint.ts` and on `YamlLintContext` in
   `YamlLintRule.ts`.

   Fixed: `fix(yaml)!: fail on a second document where one is read`, ledger `0081`.
5. **Removing the first key of a document also removes the header comment above
   it.**

   Expected after the fix: the header comment stays.

   Fixed: `fix(yaml): keep the header comment when the first key is removed`, ledger
   `0082`.

The rest are not silent losses of data:

1. **Only replacing one scalar with another is a local edit.** Adding a key,
   appending to a list, removing a key or writing a list prints the whole document
   again: spacing is normalized, lists are re-indented and CRLF becomes LF.

   Expected after the fix: a structural edit keeps CRLF line ends and the header
   comment. Making every structural edit local is out of scope for the rewrite.

   Fixed: `fix(yaml): keep CRLF line ends and the header comment across a structural edit`,
   ledger `0083`.
2. **A document past the nesting limit reports one error for each extra level,**
   99,737 of them at 100,000 levels.

   Expected after the fix: it reports one error and stops.

   Fixed: `fix(yaml): report one error for a document past the nesting limit`, ledger
   `0084`.

The checks written for these fixes found more defects, which are fixed too. Each has
an entry in the upgrade ledger, with its text before and after:

- **First finds, `0088` to `0094`**: 7 entries, on byte order marks, lists written at
  each `indent`, collections written into a flow collection, block scalars with no
  body, CRLF in a flow collection, comments in a nested flow collection, and long
  runs of blank or comment lines that overflowed the stack.
- **The reader, `0095` to `0175`**: 81 entries. 6 are texts that took quadratic time or
  threw a `RangeError`. 59 are breaking: by their titles 39 refuse malformed text that
  was read, and the others read a value as the specification has it or accept valid
  text. 16 are other changes of behaviour.
- **The writer and the formatter, `0176` to `0204`**: 29 entries, 2 of them breaking.
  They keep comments, blank lines, line breaks, anchors, tags and values that a format
  or an edit lost or moved.

What each sweep covered is in [the format wave's
measurement](../measurements/format-wave-conversion.md).

The script also shows a document with 101 aliases being refused. That is not a
defect: `maxAliasCount` is documented, its default of 100 guards against denial of
service by aliases, and a caller can raise it.

A sweep over every character found which ones the first defect affects. The script
is quoted in the
[jsonc evaluation](jsonc-against-core-jsonc.md#every-character), and printed for
YAML:

```text
yaml in a quoted string: only the kit refuses 29 characters, 0000 0001 0002 0003 0004 0005 ...
yaml inside a plain value: only the kit refuses 29 characters, 0000 0001 0002 0003 0004 0005 ...
yaml at the end of a plain value: only the kit refuses 29 characters, 0000 0001 0002 0003 0004 0005 ...; values differ 00a0 1680 2000 2001 2002 2003 2004 2005 2006 2007 2008 2009 200a 2028 2029 202f 205f 3000 feff
```

The 29 characters only the kit refuses are control characters, which YAML does not
allow. There the kit is right and core is lenient.

## Alternatives rejected

**Retire the package for core's module.** `pnpm` would have no way to change a
workspace file without losing its comments and style, and `bundler` would lose
the comments in a copied `action.yml`. `config-file` and `markdown` would lose
the line and column in their errors. Consumers would lose the `Schema` functions,
`bigint` integers, and any document with an explicit key or a custom tag.
`changesets`, `github-actions`, `markdown`'s config reader and `workspaces` could move with
little work.

**Keep the package and read values through core.** The kit could ask core first
and use its own engine only when core refuses. That changes answers, because core
succeeds on inputs where its value differs: merge keys, large integers, the two
wrong suite values and the seven invalid documents. It would also add core's 22 KB
to a consumer rather than replace the kit's engine, which the node tree, editing
and diagnostics still need.

**Leave reading to core and keep a smaller package that only edits.** This is the
strongest alternative, and it loses on three points:

- *It does not make the kit much smaller.* An edit starts by parsing the text into
  the node tree, so the engine stays. The package would shed the functions that
  return plain values, which are a thin layer over that tree. What shrinks is the
  bundle of a program that only reads.
- *One file would have two readings.* `workspaces` would read
  `pnpm-workspace.yaml` through core and `pnpm` would edit it through the kit. The
  two disagree on merge keys and large integers, and core refuses explicit keys,
  which the kit's pnpm lockfile fixture uses. A `config-file` user would see the
  same changes in their own files.
- *Every reader would follow an unstable module.* Core's YAML rules changed in
  4.2.0. The kit pins one Effect minor at a time, so such a change would be met on
  a planned upgrade, but it would still change what users' files mean.

## The strongest argument against this recommendation

Seven of the eight packages that use the kit in their source could read through
core, at the price of a plainer error message. Core read every ordinary YAML file in this repository to the same value,
in about a fifth of the code and 9 to 22 times faster. The kit's claim is
fidelity, and this evaluation found five ways it loses data without an error. Core
has no editor, so the fifth does not arise there, and it does not lose data in any
of the other four. Five of the seven edits tried reprinted the document, and the
one package that makes such edits has to repair the result. A
maintainer who had only `pnpm` to serve would not write 19,396 lines for it.

## Consequences

- The package has the new module shape, and the defects above are fixed in commits of
  their own, the five that lose data first. The findings, scripts and outputs above
  describe the package as it was evaluated.
- A program that only reads or writes ordinary YAML, and has no other reason to
  depend on the kit, is better served by core today.
- Reading speed is worth its own investigation.
- Look at this again if core gains a node tree or an editing function.

## Recommendation

Keep `@effected/yaml` as it is, and convert it. The price is about 4.7 times the
code (105 KB against 22 KB) and 9 to 22 times the reading time (1.5 ms against
0.2 ms for a 13 KB file), paid by every program that bundles it, including those
that only read.

[^owner-ruling]: conversation with the repository owner, 2026-12-28: the recommendations
    of the four evaluations are accepted, and the defects are fixed at conversion.
[^core-yaml]: `.repos/effect/packages/effect/src/encoding/Yaml.ts`, the module
    comment and the four exports.
[^core-yaml-test]: `.repos/effect/packages/effect/test/encoding/Yaml.test.ts`.
[^core-stability]: `.repos/effect/MIGRATION.md`, "Unstable Module
    System".
[^core-changelog]: `.repos/effect/packages/effect/CHANGELOG.md`, the 4.2.0
    entries for `Yaml.parse` and `Yaml.stringify`.
[^kit-yaml-suite]: `packages/yaml/__test__/e2e/yaml-test-suite.e2e.test.ts`, with
    the empty skip maps in `support/skip-map.ts`.
