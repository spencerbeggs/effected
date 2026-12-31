# @effected/source

Source-text positions as plain values. `LineIndex` is a line table built once over a text: offset to zero-based `{ line, character }` and back, in UTF-16 code units, the LSP default. Beside it sit the structural shapes the kit's format packages already share: `SourcePosition`, `SourceRange`, `SourceSpan` (an LSP `Range`), `SourceLocation` and `SourceDiagnostic`. `SourceEdit` applies `{ offset, length, content }` edits to a text, and says whether one lies inside it. `LineSplitter` splits a stream into lines without holding more than a limit, and `TerminalText` names the characters untrusted text must not carry to a terminal. `ByteOrderMark` detects, strips and restores the UTF-8 byte-order mark. `LineEnding` detects, normalizes and applies a document's line ending. No IO, no dependency and no peer, not even `effect`, so any package, and any LSP server, CLI or lint host, may take it as a regular dependency.

The shapes are interfaces, not Schema classes. `YamlDiagnostic.YamlDiagnostic`, `TomlDiagnostic.TomlDiagnostic` and `MarkdownDiagnostic.MarkdownDiagnostic` satisfy `SourceDiagnostic` as they stand, `Jsonc.ParseErrorDetail` and `YamlToken.YamlToken` satisfy `SourceLocation` (the jsonc detail carries no `message`), and `JsoncEdit.Range`, `YamlEdit.Range`, `TomlEdit.Range` and `MarkdownEdit.Range` satisfy `SourceRange`. Each package keeps its own classes and error types.

## Import

One module per concept, each a namespace of the root and a subpath of its own: `ByteOrderMark`, `EditDistance`, `LineDiff`, `LineEnding`, `LineIndex`, `LineSplitter`, `SourceEdit`, `TerminalText`, and the type-only `SourceDiagnostic` (with `SourceLocation`), `SourceIndex`, `SourcePosition`, `SourceRange` and `SourceSpan`, whose types are named after their module (`SourcePosition.SourcePosition`).

```ts
import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as LineIndex from "@effected/source/LineIndex";
import type * as SourcePosition from "@effected/source/SourcePosition";
// or: import { ByteOrderMark, LineIndex } from "@effected/source";
```

Under esbuild, import the module subpath: a root import keeps every member of each namespace it reaches.

## Core API

- **`LineIndex.make(text, { lineBreaks? })`**: a `LineIndex.LineIndex`, built with one forward scan, `O(n)`; every query is a binary search, so build one per text and reuse it.
- **`lineCount`**, **`lineAt(offset)`**, **`lineStart(line)`**, **`lineEnd(line)`** (excluding the terminator), **`lineText(line)`**.
- **`positionAt(offset)`** and **`offsetAt(position)`**: the conversion both ways.
- **`spanOf(range)`** (offsets to an LSP `Range`), **`rangeOf(span)`** (back), **`locationOf(range)`** (the range plus its start position, the shape a diagnostic carries).
- **`SourceEdit.applyAll(text, edits, label)`**: replaces `length` code units at `offset` with `content`, for every `{ offset, length, content }` edit, in one pass; offsets are those of the original text, and of two edits at one offset the one given last is written first. Every edit must lie inside the text (`offset` and `length` integers of zero or more, ending at `text.length` at most; an insertion at the end is inside), and no two may overlap: otherwise it throws an `Error` whose message begins with `label`. Apply edits to the same text they were computed against. `JsoncEdit.applyAll`, `TomlEdit.applyAll`, `YamlEdit.applyAll` and `MarkdownEdit.applyAll` delegate to it; call theirs for their edits, and this one for edits of your own.
- **`SourceEdit.isInside(text, { offset, length })`**: whether an edit lies inside the text, by the rule `applyAll` enforces. Use it on an edit you computed, such as a custom lint rule's fix, to drop or report it instead of catching the throw. It does not look for overlaps. `YamlLint` and `MarkdownLint` refuse a rule's fix for which it is `false`.
- **`SourceIndex`**: (`SourceIndex.SourceIndex`) the public surface of `LineIndex.LineIndex` as a structural interface, which it implements. Name it, never the class, in any signature that takes or returns an index: the class has `private` members, so TypeScript compares it nominally and a `LineIndex` from a second installed copy fails with TS2345. `YamlDiagnostic.fromRaw`, `MarkdownDiagnostic.fromRaw` and `MarkdownDocument.lineIndex` use it.
- **`EditDistance.between(a, b)`** and **`EditDistance.suggest(input, candidates, { maxDistance? })`**: Levenshtein distance, and the "did you mean" list: the candidates at the smallest distance up to `maxDistance` (2 by default; a number, or a function of the input), ties in the order given, each once, `[]` when none is that close. A maximum that is not a non-negative integer throws a `RangeError`. For a library that cannot depend on `@effected/cli-kit`; `Fmt.suggest` delegates to it.
- **`LineSplitter.text(options)`** and **`LineSplitter.bytes(options)`**: a mutable `LineSplitter.ChunkSplitter` (`push(chunk)` and `flush()` answer completed lines, `held` is what it keeps) over chunks of decoded text, `limit` in UTF-16 code units, or of UTF-8 bytes, `limit` in bytes. `overflow` is what a line past the limit becomes: `"fail"` emits one `LineOverflow` and reads nothing more, `"drop"` emits one and resumes at the next line, `"truncate"` cuts it into pieces, each later one starting with `continuation`. `head` (default 0) is how much of the line a `LineOverflow` quotes. On `bytes`, `invalidUtf8: "report"` emits a `LineNotUtf8` in place of a line with U+FFFD in it.
- **`TerminalText`**: `isControl`, `isLineSeparator`, `isBidiControl`, `isUnsafeCodePoint` (any of the three) and `isBlankFiller` over one code point; `replaceUnsafeCodePoints(text, (codePoint) => string)`; `jsonEscape(text)`; `HIDDEN_CONTROLS`, the controls that are not white space as a regular-expression class body.
- **`ByteOrderMark`**: the UTF-8 mark over text (`detect`, `strip`, `split` to `{ bom, text }`, `restore(text, { bom })`, which also takes a whole `Split`) and over bytes (`detectBytes`, `stripBytes`, which returns a view and not a copy; `splitBytes`, which decodes UTF-8 and answers what `split` does; `BYTE_LENGTH` is 3). To edit a file and keep its mark, read bytes and `splitBytes` (or `split` a text that still has its mark) before parsing, and `restore` before writing. Only the first U+FEFF is a mark, and `restore` prepends without looking at the text, so pass it only a text whose mark was removed (`AtomicFile.readText`'s `text` keeps the mark: `split` it first). UTF-16 and UTF-32 marks answer `false` and are left untouched.
- **`LineEnding`**: a whole document's line ending. `detect(text)` answers its most common break, `"\n"`, `"\r\n"` or `"\r"` (a `LineEnding.DocumentLineEnding`): a tie goes to LF, then CRLF, and a text with no break is LF. `normalize(text)` makes every break `\n`, to compare texts whatever their endings; `apply(text, ending)` makes every break `ending`. To rewrite a file, `detect` on the original and `apply` to the result. A `\r\n` is one break, and U+2028 and U+2029 are none.
- **`lineBreaks`**: `"lsp"` (default) ends a line at `\n`, `\r\n` or a bare `\r`; `"lf"` at `\n` only (a `\r\n` stays one terminator, a bare `\r` is text); `"unicode"` adds U+2028 and U+2029.

## Usage

```ts
import * as LineIndex from "@effected/source/LineIndex";

const index = LineIndex.make("name: kit\r\nversion: 1\n");

console.log(index.positionAt(11)); // { line: 1, character: 0 }
console.log(index.offsetAt({ line: 1, character: 9 })); // 20
console.log(index.spanOf({ offset: 11, length: 7 }));
// { start: { line: 1, character: 0 }, end: { line: 1, character: 7 } }
console.log(index.lineCount); // 3: the text ends in a terminator, so its last line is empty
```

A bounded `Stream.splitLines`, which core's is not:

```ts
import * as LineSplitter from "@effected/source/LineSplitter";
import { Stream } from "effect";

const boundedLines = <E, R>(self: Stream.Stream<string, E, R>) =>
  Stream.mapAccum(
    self,
    () => LineSplitter.text({ limit: 1024 * 1024, overflow: "truncate", continuation: "> " }),
    (splitter, chunk: string) => [splitter, splitter.push(chunk)] as const,
    { onHalt: (splitter) => splitter.flush() },
  );
```

## Gotchas

- **Make a splitter per run, in `mapAccum`'s initial thunk.** It is mutable, so one shared by two runs mixes their lines.
- **A splitter's `lineBreaks: "lf"` keeps the `\r`** of a `\r\n` in the line; `LineIndex`'s counts the pair as one terminator. A `NaN` limit throws `RangeError`.
- **`TerminalText.replaceUnsafeCodePoints` replaces the tab and the line breaks too**, and knows nothing of what reads the output next. For whole untrusted text use `UntrustedText` in `@effected/kit`; under GitHub Actions add `CommandNeutralizer` from `@effected/github-commands`.
- **Out-of-range input clamps, as `vscode-languageserver-textdocument` does**: an offset below `0` or past the end reads as the nearest end; an offset inside a `\r\n` (at its `\n`) reads as the end of its line; a `character` past its line reads as the line's end, before the terminator; a `line` past the last reads as `text.length`.
- **`spanOf` clamps silently, and `rangeOf` is how you see it.** The span is an LSP `Range` with no room for a flag, so a one-character range at the end of the text, or on the `\r` of a `\r\n` (its end falls at the `\n`), comes back zero-width. `index.rangeOf(index.spanOf(range))` is the range the span really names: it equals `range` exactly when neither end clamped. Compare the two before you publish a span that must be visible, and widen it yourself.
- **A non-integer throws `RangeError`** (`NaN`, `1.5`, `Infinity`): clamping `NaN` would answer "line 0" for a value that was never a position. `spanOf` and `locationOf` also throw on a negative `length`.
- **Positions are zero-based.** Add 1 to both fields for a person (`line + 1:character + 1`); a unist/mdast `Point` is `{ line: positionAt(o).line + 1, column: positionAt(o).character + 1 }`.
- **`character` counts UTF-16 code units**, so an emoji is two, and a position can land between the halves of a surrogate pair. There is no code-point or UTF-8 encoding option: every LSP client accepts UTF-16.
- **`"unicode"` exists to reproduce `@effected/jsonc`'s diagnostic positions.** An LSP client does not count U+2028 or U+2029 as line breaks, so positions after one disagree with the editor's. `@effected/yaml` uses the default `"lsp"` everywhere.
- **No kit package uses `LineIndex`'s `"lf"`.** It stays for a consumer that must reproduce a `\n`-only line count, such as a tool that splits text on `\n`.
