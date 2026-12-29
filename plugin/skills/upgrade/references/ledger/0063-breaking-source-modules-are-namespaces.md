---
id: "0063"
title: "source: one namespace per module, TerminalText.replaceUnsafe is replaceUnsafeCodePoints and ByteOrderMark.restore takes { bom }"
kind: breaking
shows: typed
applies:
  "@effected/source": ">=0.7.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/yaml": ">=0.37.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(ByteOrderMarkSplit|EditDistanceSuggestOptions|LineDiffLine|LineDiffHunk|LineDiffOptions|DocumentLineEnding|LineBreaks|LineIndexOptions|ChunkSplitter|LineOverflow|LineNotUtf8|LineSplitterOptions|LineSplitterReportOptions|LineSplitterStrictOptions|LineSplitterTruncateOptions|SourceDiagnostic|SourceIndex|SourceLocation|SourcePosition|SourceRange|SourceSpan)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\"']@effected/source[\"']", "^[[:space:]]*(type[[:space:]]+)?(ByteOrderMarkSplit|EditDistanceSuggestOptions|LineDiffLine|LineDiffHunk|LineDiffOptions|DocumentLineEnding|ChunkSplitter|LineSplitterOptions|LineSplitterReportOptions|LineSplitterStrictOptions|LineSplitterTruncateOptions)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/source[\"'].*)?$", "TerminalText\\.(isUnsafe|replaceUnsafe)([^A-Za-z0-9_]|$)", "ByteOrderMark\\.restore\\(.*,[[:space:]]*(true|false|[A-Za-z0-9_.]*[Bb]om|ByteOrderMark\\.detect\\([^)]*\\))\\)", "(:|<|implements)[[:space:]]*LineIndex([^A-Za-z0-9_.(]|$)"]
exclude: ["*.md"]
---

- `@effected/source` now exports twelve namespaces, one per module, in place of a flat list: `ByteOrderMark`, `EditDistance`, `LineDiff`, `LineEnding`, `LineIndex`, `LineSplitter`, `TerminalText`, `SourceDiagnostic`, `SourceIndex`, `SourcePosition`, `SourceRange` and `SourceSpan`. Each is also a subpath, such as `import * as LineIndex from "@effected/source/LineIndex"`. Check them against the installed `.d.ts`.
- Calls such as `ByteOrderMark.strip(text)`, `LineIndex.make(text)` or `LineSplitter.text(options)` keep their spelling.
- A type import is rewritten to the module's member, per the table below.
- `LineIndex` and the five `Source*` names keep their spelling and now name a namespace, so a type annotation `LineIndex` or `SourcePosition` no longer compiles. Write `LineIndex.LineIndex` or `SourcePosition.SourcePosition`. The typecheck reports each one.
- The same holds for `LineIndex` imported from `@effected/markdown` or `@effected/yaml`, which re-export the namespace: `LineIndex.make(text)` keeps working and the class is `LineIndex.LineIndex`. Their other re-exported names are unchanged.
- `ByteOrderMark.restore(text, bom)` is `ByteOrderMark.restore(text, { bom })`. The value `split` answers can be passed as the second argument whole. An untyped caller still passing `true` now gets the text back without the mark, and nothing reports it.
- Under esbuild, import the module subpath to drop the members you do not use.
- The search does not find a type-only name of `LineOverflow`, `LineNotUtf8`, `LineBreaks`, `LineIndexOptions` or a `Source*` type on its own line of a multi-line import, nor a `LineIndex` or `Source*` annotation. Let the typecheck report them.
- Nor does it find a `restore` call that spans several lines.
- Rename:

| Was | Is |
| --- | --- |
| `ByteOrderMarkSplit` | `ByteOrderMark.Split` |
| `EditDistanceSuggestOptions` | `EditDistance.SuggestOptions` |
| `LineDiffLine` | `LineDiff.Line` |
| `LineDiffHunk` | `LineDiff.Hunk` |
| `LineDiffOptions` | `LineDiff.Options` |
| `DocumentLineEnding` | `LineEnding.DocumentLineEnding` |
| `LineIndex` (the type) | `LineIndex.LineIndex` |
| `LineBreaks` | `LineIndex.LineBreaks` |
| `LineIndexOptions` | `LineIndex.MakeOptions` |
| `ChunkSplitter` | `LineSplitter.ChunkSplitter` |
| `LineOverflow` | `LineSplitter.LineOverflow` |
| `LineNotUtf8` | `LineSplitter.LineNotUtf8` |
| `LineSplitterOptions` | `LineSplitter.Options` |
| `LineSplitterReportOptions` | `LineSplitter.ReportOptions` |
| `LineSplitterStrictOptions` | `LineSplitter.StrictOptions` |
| `LineSplitterTruncateOptions` | `LineSplitter.TruncateOptions` |
| `TerminalText.isUnsafe` | `TerminalText.isUnsafeCodePoint` |
| `TerminalText.replaceUnsafe` | `TerminalText.replaceUnsafeCodePoints` |
| `SourceLocation` | `SourceDiagnostic.SourceLocation` |
| `SourceDiagnostic`, `SourceIndex`, `SourcePosition`, `SourceRange`, `SourceSpan` | the type of the same name inside its namespace |
