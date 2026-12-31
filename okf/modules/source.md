---
type: Module
title: "@effected/source"
description: "Source-text positions as plain values: a LineIndex from offsets to LSP-style zero-based line and character and back, a pure LineDiff of two texts into unified-diff hunks, the structural range, position and diagnostic shapes the kit's format packages share, a bounded LineSplitter for streams, TerminalText, the characters unsafe on a terminal, ByteOrderMark, the UTF-8 byte-order mark, and LineEnding, a document's line ending."
status: draft
x-okfit-kind: package
resource: ../../packages/source
tags:
  - architecture
  - bundle
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-10-28T00:00:00Z
  - id: issue-1126
    resource: https://github.com/spencerbeggs/effected/issues/1126
    title: "markdown/yaml: export the offset-to-line/character conversion"
  - id: issue-1127
    resource: https://github.com/spencerbeggs/effected/issues/1127
    title: "lsp: file: URI <-> path helpers (LspUri)"
  - id: issue-1030
    resource: https://github.com/spencerbeggs/effected/issues/1030
    title: "markdown: a markdownlint-compatible lint shape"
  - id: issue-1721
    resource: https://github.com/spencerbeggs/effected/issues/1721
    title: "three helpers duplicated across packages"
  - id: lsp-position
    resource: https://microsoft.github.io/language-server-protocol/specifications/lsp/3.17/specification/#position
    title: "LSP 3.17 Position: zero-based, UTF-16 by default, line endings \\n, \\r\\n and \\r"
generated:
  by: "claude-code/sonnet-5.6"
  at: 2026-12-31T21:16:22Z
x-okfit-integrity:
  generated:
    body: 8f61bf7738d64282
---

# @effected/source

`@effected/source` is source-text positions as plain values. It exists because
four format packages each hand-rolled the same contract: `jsonc`, `yaml`,
`toml` and `markdown` all carry a private loop turning a UTF-16 offset into a
zero-based `{ line, character }`, and all four give their diagnostics the same
`{ code, message, offset, length, line, character }` core and their ranges the
same `{ offset, length }` shape. Two consumer requests asked for the
conversion to be exported ([#1126][issue-1126], okfit's language server and
CLI annotations), and the LSP position helpers ([#1127][issue-1127]) and the
planned markdownlint-compatible lint shape ([#1030][issue-1030]) need lines
with positions too. The owner approved the package on 2026-10-28.[^owner]

## Dependencies and IO

**Pure, with no dependency at all**: no `effect` (not even a peer), no
`node:` import, no service, no `@effected/*` edge, `"sideEffects": false`.
Nothing in it needs Schema: positions are numbers, and the conversion is a
total function over a string. Its adopters take it as a **regular
dependency**, never a peer, which the peer discipline allows only because it
carries no shared-instance contract. That is a design rule here, not a
convenience:

- The shapes are **structural interfaces**, never Schema classes compared by
  identity. Two installed copies of this package must never disagree about
  what a position is, and a class identity would make them disagree.
- `LineIndex` is a class, but nothing checks `instanceof LineIndex` and every
  value it returns is a plain record, so two copies interoperate at runtime.
- **At the type level the class is nominal**, because it has `private`
  members: a `LineIndex` from one installed copy is not assignable to another
  copy's `LineIndex` (TS2345, reproduced with tsc 7.1). So every signature
  that takes or returns an index, in this package and in its adopters, names
  the structural **`SourceIndex`** interface (its public methods and readonly
  properties only), which `LineIndex` implements. `YamlDiagnostic.fromRaw`,
  `MarkdownDiagnostic.fromRaw` and `MarkdownDocument.lineIndex` take or return
  `SourceIndex`; a type-level test in each package passes a second-copy
  stand-in with its own `private` members. `LineIndex` is the only class in
  the surface with `private` or `#private` members; the other modules are
  plain functions, and their options and results are interfaces.

[`@effected/config-file`](config-file.md) depends on it too, beyond the
format packages, for the `SourceDiagnostic` its `ConfigCodecError.diagnostic`
returns. So do [`commands`](commands.md),
[`github-actions`](github-actions.md) and [`mcp-kit`](mcp-kit.md) for
`LineSplitter`, and [`kit`](kit.md),
[`github-commands`](github-commands.md), [`git`](git.md) and
[`cli-kit`](cli-kit.md) for `TerminalText`: helpers each had written for
itself, homed here because this is the one package all of them can depend
on ([#1721][issue-1721]).

This is not the rejected shared errors package
(`okf/decisions/no-shared-errors-package.md`). It ships no error class, no
base class and no code union: each format package keeps its own diagnostic
class, its own `code` literals and its own tagged errors as part of its own
API. `SourceDiagnostic` only names the shape they already share, so a consumer
(an LSP server, a CLI printing annotations, a lint host) is written once.

## The surface

One module per concept: the root is one `export * as` line per module and
each is a subpath. A function-only concept is plain exports, `LineIndex` is
a class beside its factory, and the five `Source*` modules are types only.

| Module | Exports | Concept |
| --- | --- | --- |
| `LineIndex` | `LineIndex` (class), `make`, `LineBreaks`, `Options` | A line table built once over a text by one forward scan; every query is a binary search. `positionAt` / `offsetAt` convert both ways; `lineCount`, `lineAt`, `lineStart`, `lineEnd` (excluding the terminator) and `lineText`; `spanOf` / `rangeOf` between offsets and an LSP `Range`; `locationOf` for the shape a diagnostic carries. |
| `LineDiff` | `compute`, `unified`, `Hunk`, `Line`, `Options` | A pure line diff: `compute(before, after, options?)` runs Myers over the lines (common prefix and suffix trimmed first; past `maxEditDistance`, default 4096, the middle becomes one remove-all, add-all block) and groups the edits into unified-diff hunks with `context` lines (default 3); `unified(hunks, labels)` prints git-style text. Lines split on `\n` (a final `\n` ends the last line; an unterminated last line carries `noNewline`) and keep a trailing `\r`. No Effect, no colour. |
| `EditDistance` | `between`, `suggest`, `SuggestOptions` | Pure Levenshtein: `between(a, b)` is the distance over UTF-16 code units, case-sensitive; `suggest(input, candidates, { maxDistance? })` is the candidates at the smallest distance up to the maximum (2 by default; a number, or a function of the input for a threshold that grows with a longer word), ties in the order given, each once, `[]` when none is that close. Only the band of the matrix within the maximum of its diagonal is computed and a candidate whose length is further off is skipped, so cost is linear in the candidates. A resolved maximum that is not a non-negative integer throws a `RangeError`. It exists so a library that may not depend on `@effected/cli-kit` gets a "did you mean" (#1190); `Fmt.suggest` delegates to it. |
| `LineSplitter` | `text`, `bytes`, `ChunkSplitter`, `LineOverflow`, `LineNotUtf8`, `Options`, `ReportOptions`, `StrictOptions`, `TruncateOptions` | A stream of chunks into lines, holding at most `limit` of a line. See [the line splitter](#the-line-splitter). |
| `TerminalText` | `HIDDEN_CONTROLS`, `isControl`, `isLineSeparator`, `isBidiControl`, `isBlankFiller`, `isUnsafeCodePoint`, `replaceUnsafeCodePoints`, `jsonEscape` | The characters untrusted text must not carry to a terminal. See [terminal text](#terminal-text). |
| `ByteOrderMark` | `BYTE_LENGTH`, `detect`, `detectBytes`, `strip`, `stripBytes`, `split`, `splitBytes`, `restore`, `Split`, `RestoreOptions` | The UTF-8 byte-order mark only: U+FEFF at the start of a string, `EF BB BF` at the start of bytes. `detect` / `detectBytes`, `strip` / `stripBytes` (a view, not a copy), and `split` / `restore(text, { bom })`, which round-trip every text. `splitBytes` decodes bytes as UTF-8 and splits the result. Only the first mark is one; a second or a later U+FEFF is content. UTF-16 and UTF-32 marks answer `false` and are left untouched. |
| `LineEnding` | `detect`, `normalize`, `apply`, `DocumentLineEnding` | A whole document's line ending: `detect` answers its most common break of `\n`, `\r\n` and `\r` (a tie goes to LF, then CRLF; none is LF), `normalize` makes every break `\n`, and `apply` makes every break the ending given. A `\r\n` is one break; U+2028 and U+2029 are none. See [the line-ending convention](../conventions/line-endings-first-class.md). |
| `SourceEdit` | `applyAll`, `isInside` | `isInside(text, { offset, length })` says whether an edit lies inside the text (`offset` and `length` integers of zero or more, an end at `text.length` at most); `applyAll` refuses by it, and `YamlLint` and `markdown`'s lint refuse a custom rule's fix by it. `applyAll(text, edits, label)` applies `{ offset, length, content }` edits in one pass, offsets those of the original text, and of two at one offset the one given last written first. An edit outside the text (`offset` or `length` not an integer of zero or more, or an end past `text.length`) and overlapping edits each throw an `Error` whose message begins with `label`; bounds are checked first, in the order given. It is the body behind the `applyAll` of `jsonc`, `toml`, `yaml` and `markdown`, so a change to it changes all four. |
| `SourceIndex` | `SourceIndex` | `LineIndex`'s public surface as a structural interface: the type to name in a signature that takes or returns an index, so two installed copies interoperate. |
| `SourcePosition` | `SourcePosition` | `{ line, character }`, zero-based, `character` in UTF-16 code units: an LSP `Position`. |
| `SourceRange` | `SourceRange` | `{ offset, length }` in UTF-16 code units. |
| `SourceSpan` | `SourceSpan` | `{ start, end }` positions, `end` exclusive: an LSP `Range`. |
| `SourceDiagnostic` | `SourceDiagnostic`, `SourceLocation` | The positional core (`SourceRange` plus the start's `SourcePosition`), and that core with `code` and `message`. |

`LineIndex.LineIndex` is a class with an ordinary constructor that takes a
line table already built and checks nothing about it. Callers use the module
function `LineIndex.make`, which builds the table from the text. No module
function duplicates an instance method (no
`LineIndex.positionAt(text, offset)`), so a one-shot
conversion is `LineIndex.make(text).positionAt(offset)`; building the table
costs the same single scan the hand-rolled loops cost.

## The line splitter

`LineSplitter.text(options)` splits decoded text and counts UTF-16 code
units; `LineSplitter.bytes(options)` splits bytes, counts bytes and decodes
each line as UTF-8. Both answer a mutable `ChunkSplitter` (`push`, `flush`,
`held`), which a caller drives from its own stream, since this package has
no `effect`. Two units are needed, not one: `commands` promises a limit in
raw bytes, as `maxOutputBytes` counts, and the other two promise one in
decoded text, as core's stdio frame cap counts.

A line ends at LF, CRLF or a lone CR, a CRLF split across chunks being one
break, as core's `Stream.splitLines` splits; `lineBreaks: "lf"` ends it at LF
alone and keeps the CR, as core's NDJSON decoder reads frames. The break is
not counted, an empty line is kept, and an unterminated last line comes from
`flush`. `overflow` decides what a line past the limit becomes:

| `overflow` | The line past the limit | Then | Caller |
| --- | --- | --- | --- |
| `"fail"` | one `LineOverflow`, after the lines before it | the splitter reads nothing more | `commands`' `Run.stream` |
| `"drop"` | one `LineOverflow`, as soon as it passes | the rest is dropped, reading resumes at the next line | `mcp-kit`'s test clients and its stdin frame guard |
| `"truncate"` | cut into pieces of at most the limit, each later one starting with `continuation` | the next line starts afresh | `github-actions`' `ActionLogger.command` |

- A `LineOverflow` holds only the `head` its caller asks for, none by
  default, so an error built from it holds no stream content by accident.
- No cut separates a surrogate pair or a UTF-8 sequence, so `"truncate"` has
  a smallest limit of 2 code units or 4 bytes.
- `bytes` drops the stream's own leading byte-order mark after counting it.
  A line that is not UTF-8 reads with U+FFFD, or is a `LineNotUtf8` under
  `invalidUtf8: "report"`, which spoils no other line.
- A `NaN` limit throws `RangeError`: every comparison with it is false, so it
  would bound nothing. A fraction is rounded down and `Infinity` never cuts.

## Terminal text

`TerminalText` is what the kit's neutralizers agree on, as predicates over
one code point: `isControl` (C0, DEL, C1), `isLineSeparator` (U+2028,
U+2029), `isBidiControl` (every `Bidi_Control` character, the three marks
that draw nothing included), `isUnsafeCodePoint` (any of those) and `isBlankFiller`
(the braille blank and the Hangul fillers). `replaceUnsafeCodePoints` writes each
unsafe character as its caller says, and `jsonEscape` spells text as
`\uXXXX`. `HIDDEN_CONTROLS`, every control that is not white space, is a
regular-expression class body rather than a predicate because `kit` and
`github-commands` compose larger classes from it.

What stays with each caller is its own grammar: the runner's two command
parsers and `quote` in `github-commands`, the line, block and verbatim
profiles, the emoji and joiner rules and the TAG block in `kit`'s
`UntrustedText`, the escape spelling in `git`'s commit report. The bundler's
`control-bytes` is not a caller: it works on the bytes of emitted code and
keeps the tab and line breaks.

## Rulings

**Base: zero-based.** Every package's structured `line` and `character` is
zero-based today (jsonc, yaml and toml say "LSP convention" in their TSDoc),
and LSP is zero-based. A person reads `line + 1:character + 1`, which is what
the packages' error `message`s already print. markdown's mdast `Point` is the
one one-based surface; it maps through `lineAt` and `lineStart`, not `positionAt` + 1 (below).

**Encoding: UTF-16 code units, no code-point option.** LSP's default
encoding, what a JavaScript string index is, and what every kit format
package's offsets already are. LSP 3.17 lets a server negotiate `utf-32` or
`utf-8`, but every client must accept `utf-16`, so a kit server never needs
another. An encoding option would be additive later; adding it now would be
a surface no adopter uses. A position can name the low half of a surrogate
pair, as LSP allows.

**Line terminators: LSP's `\n`, `\r\n` and bare `\r` by default**, with two
other rules (`LineBreaks`): `"unicode"` (`"lsp"` plus U+2028 and U+2029),
which `@effected/jsonc` uses to reproduce its scanner's diagnostic
positions, and `"lf"` (a line ends at `\n` only; `\r\n` stays one
terminator; a bare `\r` is text).[^lsp-position] No kit package uses
`"lf"` now: yaml held its tokens and lint lines on it only until its
composer broke lines at a bare `\r`, and moved to `"lsp"` then (see the
findings below). It stays because a consumer reproducing a `\n`-only line
count, such as a tool that splits text on `\n`, has no other way to get
one, and removing a published option would be a breaking change.

**Clamping follows `vscode-languageserver-textdocument`**, the `TextDocument`
most LSP servers already use, so a kit server agrees with it on every edge:

- an offset below `0` reads as `0`, and one past the end as `text.length`;
- an offset **inside a `\r\n`** (at its `\n`) reads as the end of its line:
  LSP cannot name the middle of a terminator, and this is the case where all
  four hand-rolled loops answer `character: -1` (see the bug below);
- in `offsetAt`, a `character` past its line clamps to the line's end before
  its terminator, a negative one to the line's start, a `line` below `0` to
  offset `0`, and a `line` past the last to `text.length`;
- `lineStart` / `lineEnd` / `lineText` clamp the line into `[0, lineCount - 1]`.
- `spanOf` places each end as `positionAt` does, so a span can be narrower
  than its range, down to zero width: one character at the end of the text
  (`offset` equal to `text.length`) and one on the `\r` of a `\r\n` both
  clamp. The span, an LSP `Range`, carries no flag; `rangeOf(spanOf(range))`
  equals `range` exactly when neither end was clamped, which is how a caller
  that must not show a zero-width span detects it and widens the range
  itself.

**A non-integer argument throws `RangeError`**, as a programmer error rather
than out-of-range input: `NaN`, `1.5` and an infinity of either sign. Clamping `NaN` would
silently answer "line 0", the bare-`<`-guard failure the input-hardening
convention names. `spanOf` and `locationOf` both reject a `length` that is
not a non-negative integer, through one shared guard (`locationOf` once
accepted `NaN` and negatives, passing them through to the location
unchanged), and `rangeOf` rejects a span whose end precedes its start.

**Every text has at least one line.** The empty text has one empty line, and a
text ending in a terminator has an empty last line after it (`"a\n"` has two
lines), as an editor shows it and as markdown's AST already places its root's
end point.

**`LineDiff` stays hand-rolled; it is not rebuilt on core's `TextDiff.hunks`.**
Core's `TextDiff.lines` plus `hunks` covers the same ground (a line diff
grouped `diff -u` style, changes sharing a hunk when at most `2 * context`
equal lines separate them), but it lives in `effect`, and this package takes
no dependency of any kind. Adopting it would hand an `effect` edge to every
format package and LSP server that depends on `source`. The owner ruled on
2026-11-21, during the Effect 4.1.5 advance, to keep `LineDiff`. A caller
that already peers `effect` and needs no `LineDiff` shape may reach for
`TextDiff` directly.

## What each package computed before adopting `LineIndex`

The table records the hand-rolled loops as they stood before the adoption
wave, and the mapping that reproduced each. It is not today's state for
yaml: after the findings below, every yaml producer uses the default
`"lsp"` rule, and only jsonc keeps `"unicode"`.

Measured by a scratchpad probe against the built packages, then by a
differential run of every string of up to five characters over
`{a, \n, \r, U+2028, U+2029, U+1F600}` at every offset.

| Producer | Base | Line breaks | Offset at the `\n` of a `\r\n` | Out-of-range offset | `LineIndex` mapping |
| --- | --- | --- | --- | --- | --- |
| `JsoncParseErrorDetail` (`Jsonc.ts` `lineChar`) | 0 | `\n`, `\r\n`, `\r`, U+2028, U+2029 | next line, `character: -1` | unclamped (`character` past the line, or negative) | `{ lineBreaks: "unicode" }` then `positionAt` |
| `YamlDiagnostic` (`YamlDiagnostic.ts` `lineChar`) | 0 | `\n`, `\r\n`, `\r`, U+2028, U+2029 | next line, `-1` | unclamped | `{ lineBreaks: "unicode" }` then `positionAt` |
| `YamlToken` (`YamlToken.ts` `promoteAll`) | 0 | `\n` only (`\r` of a `\r\n` stays on its line; bare `\r` is not a break) | not reached: no token starts there | n/a | `{ lineBreaks: "lf" }` then `positionAt` |
| yaml lint lines (`YamlLint.ts` `buildLines`) | 0 | `\n` only; a `\r` before `\n` is stripped from the line's text | n/a | n/a | `"lf"`: `lineText(n)` for `n < lineCount - 1` when the text ends in `\n`, else every line; the empty text has none |
| `TomlDiagnostic` (`TomlDiagnostic.ts` `lineChar`) | 0 | `\n`, `\r\n`, `\r` | next line, `-1` | unclamped | `positionAt` (default `"lsp"`) |
| `MarkdownDiagnostic` (`MarkdownDiagnostic.ts` `lineChar`) | 0 | `\n`, `\r\n`, `\r` | next line, `-1` | unclamped | `positionAt` (default `"lsp"`) |
| markdown mdast `Point` (now `LineIndex`; was `internal/lineIndex.ts`, fed the preprocessor's line table) | 1 (`line`, `column`) | `\n`, `\r\n`, `\r`, plus a final empty line after a trailing `\n` | reached: a node can end at the `\n` of a `\r\n` (the empty list item in `*\r\na` ends at offset 2, line 1, column 3) | clamped | `"lsp"`: `line = lineAt(o) + 1`, `column = o - lineStart(lineAt(o)) + 1`, as `vfile-location` counts. Not `positionAt` + 1, which clamps that offset to the line's end and changes 130 parsed trees in the differential |

The differential found **zero** disagreements under those mappings except at
one offset class, an offset at the `\n` of a `\r\n`, where all four
diagnostic loops disagree with `LineIndex` in every case (985 of 985 per
package). Out-of-range offsets were not in the corpus: no engine emits one,
and `LineIndex` clamps them where the loops do not.

## Findings for the adoption wave

- **Bug, all four diagnostic loops: `character: -1` at the `\n` of a
  `\r\n`.** The loop advances past the pair and then subtracts. Reproduced on
  `YamlDiagnostic.fromRaw`, `TomlDiagnostic.fromRaw` and
  `MarkdownDiagnostic.fromRaw` with `"a\r\nb"` at offset 2 (`1:-1`); jsonc's
  loop is the same code, but jsonc's scanner never emits that offset (zero in
  over 2 million generated parse errors), so there it is reachable only through
  the internal materializer. okfit's own `lineCharacter` (the #1126 consumer)
  carries the same bug. Adopting `LineIndex` fixes it, and changes output
  only at that offset class.
- **Bug, `@effected/yaml`: diagnostics count U+2028 and U+2029 as line
  breaks.** YAML 1.2 does not (only 1.1 did), yaml's own lexer and
  `YamlToken.YamlToken` positions do not, and an LSP client does not: in
  `"a: 1\u2028b: 2"` the token at `b` is `0:6` while a diagnostic there is
  `1:0`. The comment claims parity with jsonc. Recommend yaml adopt the
  default `"lsp"` rule, an observable change after a separator.
- **Choice, probably a bug for LSP consumers: `@effected/jsonc` counts
  U+2028 and U+2029** because its scanner, inherited from VS Code's
  `jsonc-parser`, treats them as line breaks. Positions after one disagree
  with any LSP client. `"unicode"` reproduces it; the ruling is jsonc's.
- **Resolved, `@effected/yaml`: a bare `\r` is a line break everywhere.**
  YAML 1.2 counts a bare `\r` as a line break (`b-break`). yaml's composer
  once did not, so moving `YamlToken.YamlToken` positions and lint lines to `"lsp"`
  alone put lint fixes inside scalars and changed parsed values; they were
  held on `"lf"` until the composer was fixed. The composer now breaks at a
  bare `\r` like `\n`, so tokens, lint lines and diagnostics all use
  `"lsp"`, and a lint-fix property holds every rule's fix to the parsed
  value.
- **Not a bug: markdown's two conversions.** The diagnostic loop and the AST
  index agree on line breaks; one is zero-based and one-based by design.
- `Jsonc.ParseErrorDetail` has no `message` field, so it satisfies
  `SourceLocation` and not `SourceDiagnostic`.

## Testing

`__test__/surface.test.ts` pins each module's members. `__test__/LineIndex.test.ts` pins every edge by example (empty text, offset at
the end of the text, the `\r\n` split, a surrogate pair, each clamping rule,
each `RangeError`) and then checks `LineIndex` against an **independent
oracle**: a regular-expression splitter sharing no code with it, over every
string of up to six characters drawn from `{a, \n, \r, U+2028, \uD83D,
\uDE00}`, every offset, and all three rules, including the
position-to-offset round trip. `__test__/entrypoints.test.ts` pins the export
list (one namespace per module, thirteen in all), that `src/`
imports nothing but itself, and that the manifest declares no dependency or
peer.

`LineSplitter.test.ts` runs one table of streams through every policy, both
units and every way to cut each stream into three chunks;
`LineSplitter.property.test.ts` checks it against a regular-expression split
of the whole text, and `LineSplitter.hostile.test.ts` bounds its growth. `LineEnding.test.ts` pins
the rule by example, and `LineEnding.hostile.test.ts` bounds its growth.
`TerminalText.test.ts` checks each class against Unicode's own properties
over every code point.

[issue-1126]: https://github.com/spencerbeggs/effected/issues/1126
[issue-1127]: https://github.com/spencerbeggs/effected/issues/1127
[issue-1721]: https://github.com/spencerbeggs/effected/issues/1721
[issue-1030]: https://github.com/spencerbeggs/effected/issues/1030

[^owner]: The owner approved a new pure `@effected/source` package on
    2026-10-28, with `jsonc`, `yaml`, `toml`, `markdown` and `lsp` adopting it
    in a later wave.
[^lsp-position]: LSP 3.17 `Position`: lines and characters are zero-based,
    `character` is in the negotiated encoding with UTF-16 the default, and the
    line endings are `\n`, `\r\n` and `\r`.
