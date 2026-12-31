# @effected/source

Source-text positions as plain values, one module per concept (`src/index.ts` holds only `export * as` lines; import a module from its subpath): `LineIndex` converts a UTF-16 offset to a zero-based `{ line, character }` and back, and `SourcePosition`, `SourceRange`, `SourceSpan`, `SourceDiagnostic` (with `SourceLocation`) are the structural shapes the kit's format packages (`jsonc`, `yaml`, `toml`, `markdown`) already share. `SourceEdit` applies `{ offset, length, content }` edits to a text in one pass, and throws on an edit outside the text or on overlapping edits: it is the body behind the four format packages' `applyAll`, so a change to it changes all four. `SourceEdit.isInside` is the kit's one bounds check for an edit: `applyAll` refuses by it, and `@effected/yaml` and `@effected/markdown-lint` refuse a custom rule's fix by it, so never write the comparison again. `LineDiff` is a pure line diff; `EditDistance` is a pure Levenshtein distance and "did you mean" list (`Fmt.suggest` in `@effected/cli-kit` delegates to it). `LineSplitter` splits a stream of text or bytes into lines under a limit, and `TerminalText` names the characters untrusted text must not carry to a terminal. `ByteOrderMark` is the UTF-8 mark, over text and bytes; no other encoding's mark is known. `LineEnding` is a document's line ending: its most common break (a tie goes to LF, then CRLF).

No `effect` (not even a peer), no `node:` import, no service, no dependency of any kind, no `@effected/*` edge, `"sideEffects": false`. Never add one: format packages and LSP servers in every layer depend on this one, as a REGULAR dependency, and that is only sound while it asks for nothing and carries no shared-instance contract. `__test__/entrypoints.test.ts` pins both.

**Design doc:** `@./okf/modules/source.md` — Load when: changing a ruling (base, encoding, line breaks, clamping), adding an option, or adopting `LineIndex` in a format package. Its "What each package computes today" table is the byte-for-byte mapping each adopter needs, and its findings list the bugs adoption fixes.

## Rules that are load-bearing

- **Name `SourceIndex.SourceIndex`, never the `LineIndex.LineIndex` class, in any signature that takes or returns an index** — here and in every adopter. `LineIndex.LineIndex`'s `private` members make it nominal, so two installed copies fail TS2345 against each other's class; `__test__/SourceIndex.test.ts` pins the difference. Never add a `private` or `#private` member to any other exported type.
- **The shapes are interfaces, never Schema classes.** Two installed copies must never disagree about what a position is; a class compared by identity would. Each format package keeps its own diagnostic class, code union and errors — this is not a shared errors package (`okf/decisions/no-shared-errors-package.md`).
- **Zero-based, UTF-16 code units, LSP line breaks (`\n`, `\r\n`, bare `\r`) by default.** `"unicode"` exists to reproduce `@effected/jsonc`'s diagnostic positions. `"lf"` has no kit adopter now (yaml moved to `"lsp"` once its composer broke lines at a bare `\r`); it stays for a consumer that must reproduce a `\n`-only line count, and removing it would be a breaking change. Do not add a rule without an adopter.
- **Clamp out-of-range input the way `vscode-languageserver-textdocument` does**, including an offset inside a `\r\n` reading as the end of its line. Every hand-rolled loop in the kit answered `character: -1` there.
- **`LineSplitter` is the kit's one bounded line splitter.** `@effected/commands`, `@effected/github-actions` and `@effected/mcp-kit` each wrap it in a `Stream.mapAccum`; what a line past the limit becomes is the `overflow` parameter, so never fork the split for a fourth policy. A `NaN` limit throws: it would bound nothing.
- **`TerminalText` holds only what every caller agrees on.** The runner's grammar stays in `@effected/github-commands`, the lines and the text profiles in `@effected/kit`'s `UntrustedText`. `HIDDEN_CONTROLS` is a regular-expression class body in printable ASCII, so both build their patterns from it.
- **A non-integer argument throws `RangeError`.** Never clamp `NaN`.
- **No module function that duplicates an instance method** (no `LineIndex.positionAt(text, offset)`). Build an index with `LineIndex.make`; the class's constructor takes a line table already built and checks nothing about it.
- **The differential tests' oracles share no code with `LineIndex` or `LineSplitter`.** Keep each a regular-expression splitter; never make it call `src/`.
- **Write astral and separator characters as escapes** (`\u2028`, `\u{1F600}`) in source and tests, never literally.

```bash
pnpm vitest run packages/source/__test__
pnpm build --filter '@effected/sourc*'
```
