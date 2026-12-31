# @effected/source

[![npm](https://img.shields.io/npm/v/@effected%2Fsource?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/source)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

Source-text positions as plain values: a line index that turns an offset into an LSP-style zero-based line and character and back, and the range, position and diagnostic shapes the `@effected` format packages share. Beside it, a line splitter for streams that holds a bounded amount of text, the characters untrusted text must not carry to a terminal, the UTF-8 byte-order mark, and a document's line ending. No service, no platform, no `effect`, and no dependency at all.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, still in `0.x`
> development. It has no dependencies, not even `effect`.
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version. Full
> policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/source

A parser reports where something went wrong as an offset into the text. An editor, a language server and a person all want a line and a column. The conversion looks like a five-line loop, and that loop is easy to get subtly wrong: which characters end a line, what an offset between the `\r` and `\n` of a Windows line ending means, and whether a column counts code units or characters. This package is the conversion written once, by the rules the Language Server Protocol uses.

## Install

```bash
npm install @effected/source
```

```bash
pnpm add @effected/source
```

Requires Node.js >=24.11.0. No dependencies and no peers. ESM-only: import it from an ES module.

## Usage

Each concept is a module: import it from its subpath, as below, or as a namespace from the root (`import { LineIndex } from "@effected/source"`). Under esbuild, import the subpath: a root import keeps every member of each namespace it reaches.

```ts
import * as LineIndex from "@effected/source/LineIndex";

const index = LineIndex.make("name: kit\r\nversion: 1\n");

index.positionAt(11);
// { line: 1, character: 0 }

index.offsetAt({ line: 1, character: 9 });
// 20

index.spanOf({ offset: 11, length: 7 });
// { start: { line: 1, character: 0 }, end: { line: 1, character: 7 } }
```

- **`LineIndex.make(text, options?)`** builds the line table once; every query after that is a binary search. `positionAt` and `offsetAt` convert both ways, `lineCount`, `lineAt`, `lineStart`, `lineEnd` and `lineText` describe the lines, and `spanOf`, `rangeOf` and `locationOf` convert ranges.
- **Positions are zero-based** and `character` counts UTF-16 code units, LSP's default. Add 1 to both for a person.
- **Lines end at `\n`, `\r\n` or a bare `\r`** by default. `lineBreaks: "lf"` ends them at `\n` only, and `lineBreaks: "unicode"` also at U+2028 and U+2029.
- **Out-of-range input clamps** to the nearest valid position, as `vscode-languageserver-textdocument` does. A value that is not an integer throws a `RangeError`.
- **`SourcePosition`, `SourceRange`, `SourceSpan` and `SourceDiagnostic`** (which holds `SourceLocation`) are modules of structural interfaces, so the diagnostics and ranges of `@effected/jsonc`, `@effected/yaml`, `@effected/toml` and `@effected/markdown` can be read through them as they are.

### Apply text edits

```ts
import * as SourceEdit from "@effected/source/SourceEdit";

SourceEdit.applyAll(
  "a: 1\nb: 2\n",
  [
    { offset: 8, length: 1, content: "3" },
    { offset: 3, length: 1, content: "0" },
  ],
  "Rename.applyAll",
);
// "a: 0\nb: 3\n"
```

`SourceEdit.applyAll` replaces `length` code units at `offset` with `content`, for every edit, in one pass. Each offset is one of the original text, whatever order the edits are in. Every edit must lie inside the text, and no two may overlap: otherwise it throws an `Error` whose message begins with the label you pass. The edits of `@effected/jsonc`, `@effected/yaml`, `@effected/toml` and `@effected/markdown` have this shape, and each package's own `applyAll` delegates here.

`SourceEdit.isInside(text, edit)` answers whether one edit lies inside the text, so you can check an edit you computed, such as a custom lint rule's fix, before you apply it: `offset` and `length` are integers of zero or more, ending at `text.length` at most.

```ts
import * as SourceEdit from "@effected/source/SourceEdit";

SourceEdit.isInside("a: 1\n", { offset: 5, length: 0 }); // true: an insertion at the end
SourceEdit.isInside("a: 1\n", { offset: 4, length: 2 }); // false: it ends past the text
```

### Split a stream into lines, under a limit

A splitter that waits for a line break holds everything until one arrives, so a peer that never writes one decides how much memory it uses. `LineSplitter` holds at most `limit` of a line, and `overflow` says what a longer one becomes: `"fail"` reports it and reads nothing more, `"drop"` reports it and resumes at the next line, `"truncate"` cuts it into pieces.

```ts
import * as LineSplitter from "@effected/source/LineSplitter";

const splitter = LineSplitter.text({ limit: 8, overflow: "drop", head: 4 });

splitter.push("one\r"); // ["one"]
splitter.push("\nfar too long"); // [{ _tag: "LineOverflow", head: "far ", limit: 8 }]
splitter.push("\nlast"); // []
splitter.flush(); // ["last"]
```

`LineSplitter.bytes` takes `Uint8Array` chunks, counts bytes and decodes each line as UTF-8, a character split across chunks included.

### Show untrusted text on a terminal

```ts
import * as TerminalText from "@effected/source/TerminalText";

TerminalText.replaceUnsafeCodePoints("a\u001b[2Jb", (code) => `\\u{${code.toString(16)}}`);
// "a\\u{1b}[2Jb"
```

`TerminalText` names the control characters, line separators and bidirectional controls, and the blanks that are not spaces; `replaceUnsafeCodePoints` writes each of the first three as you say, line breaks and tabs included. It does not know the grammar of whatever reads the output next, such as a CI log.

### Edit a file and keep its mark and line endings

`ByteOrderMark` knows the UTF-8 byte-order mark, over text and bytes. `LineEnding` answers a document's line ending, its most common break, and rewrites every break to the one you name.

```ts
import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as LineEnding from "@effected/source/LineEnding";

const { bom, text } = ByteOrderMark.splitBytes(new TextEncoder().encode("\uFEFFa\r\nb\r\n"));
// bom: true, text: "a\r\nb\r\n"

const edited = `${text}c\n`;
ByteOrderMark.restore(LineEnding.apply(edited, LineEnding.detect(text)), { bom });
// "\uFEFFa\r\nb\r\nc\r\n"
```

## Documentation

The guide and the API reference are at [effected.spencerbeg.gs/source](https://effected.spencerbeg.gs/source).

## License

[MIT](LICENSE)
