# @effected/markdown

CommonMark 0.31.2 + GFM as pure schemas: parse to mdast-shaped nodes with UTF-16 code-unit offsets, **construct those nodes and serialize them back**, edit by offset splice, format, project to and from plain mdast, and read frontmatter through free-standing codecs. Second in size only to `yaml`. No IO: peers on `effect`, and *optionally* on `@effected/yaml` / `@effected/toml` / `@effected/jsonc` — consumed only by the three frontmatter codec modules, so parsing markdown pulls in none of them.

**It is not a parser-only package**, though most of its fifteen namespaces read, edit or walk a parsed document. The authoring surface is the node classes of the `MarkdownNode` module, which you construct with `make` and hand to `Markdown.stringify`. If you want to *build* a table, a heading or a link — not just read one — this is the package.

## Import

```ts
import { Markdown, MarkdownDocument, MarkdownFormat, MarkdownNode, Mdast } from "@effected/markdown";
```

Each of these is a module, and `@effected/markdown/<Module>` imports one alone. The names inside carry no prefix: `Markdown.ParseOptions`, `MarkdownDocument.Section`, `MarkdownEdit.Range`.

A bundle that only builds trees and serializes them, such as a Worker rendering content to markdown, imports two modules by their subpaths:

```ts
import * as MarkdownNode from "@effected/markdown/MarkdownNode";
import * as MarkdownStringify from "@effected/markdown/MarkdownStringify";
```

`MarkdownStringify` exports `stringify`, `stringifyResult` and `MarkdownStringifyError`, and nothing the two reach loads the block pass, the inline pass or the HTML entity table. The bytes are `Markdown.stringify`'s, which calls these functions.

Each frontmatter codec is a module the root does not list, because each needs an optional peer. Install the format package beside `@effected/markdown` for the codec you import:

```ts
import * as JsonFrontmatter from "@effected/markdown/JsonFrontmatter"; // needs @effected/jsonc
import * as TomlFrontmatter from "@effected/markdown/TomlFrontmatter"; // needs @effected/toml
import * as YamlFrontmatter from "@effected/markdown/YamlFrontmatter"; // needs @effected/yaml
```

Each holds one export of its own name, so the codec is `YamlFrontmatter.YamlFrontmatter`.

## Core API

- **`Markdown`** — `parseResult(text, options?)` → `Result<Root, MarkdownParseError>` and `parse` (the Effect form); `stringifyResult(root)` → `Result<string, MarkdownStringifyError>` and `stringify` (the Effect form); the `Markdown.FromString` codec, or `Markdown.schemaFromString(options)` for one with parse options. Both directions ship the sync `Result` primitive alongside the `Effect` per the house formatter convention.
- **`MarkdownStringify`** — `stringify` and `stringifyResult` with no parser behind them. `Markdown`'s functions of the same names call these.
- **The node classes** (`MarkdownNode`) — the 28 CommonMark/GFM nodes `Root Paragraph Heading Text Emphasis Strong Delete InlineCode Code Html Break Link LinkReference Image ImageReference Definition Footnote{Reference,Definition} List ListItem Blockquote ThematicBreak Table TableRow TableCell Frontmatter Point Position`, plus the eight MDX nodes `MdxJsxFlowElement MdxJsxTextElement MdxJsxAttribute MdxJsxExpressionAttribute MdxJsxAttributeValueExpression MdxFlowExpression MdxTextExpression MdxjsEsm` (constructed trees only — the parser reads no MDX syntax; a tree containing any MDX node serializes to valid MDX). Every one is a `Schema.Class`, so `MarkdownNode.Heading.make({ depth: 2, children: [...] })` validates on construction. Plus the supporting literal unions: `HeadingDepth`, `HeadingStyle`, `BulletChar`, `FenceChar`, `EmphasisChar`, `BreakStyle`, `ListDelimiter`, `TableAlign`, `ReferenceType`, `FrontmatterFormat`, and the content-set types `FlowContent` / `PhrasingContent` / `ListContent` / `TableContent` / `RowContent`.
- **`MarkdownOutline`** — a document's structure as a value, for checking a required structure: `MarkdownOutline.fromDocument(document)`.
  - `sections` is the tree of root-level headings. Each has `depth`, `text`, `slug`, `range`, `headingRange`, `bodyRange` (subsections included), `contentRange` (own content only), `content` flags (`orderedList`, `unorderedList`, `table`, `codeFence`, `link`, `empty`), `counts` and `children`. `preamble` covers what precedes the first heading.
  - `shape` is the same tree with no range and no count. `Equal.equals(a.shape, b.shape)` holds across an edit that changes only prose or offsets. A rule on a count must read `sections`.
  - `insertSectionResult({ heading, depth, at, body? })` → `Result<MarkdownEdit, OutlineInsertionError>`, with `at` one of `"end"`, `{ after: slug }`, `{ before: slug }`. It takes over no existing section and leaves no parent; the error's `reason` is `section-not-found`, `takes-over-section`, `unclosed-html-block` or `continues-definition`: before a setext heading with no blank line between it and a link definition, whose first line would open another block (a list, raw HTML, an indented quote or fence) after a blank line. `heading` is plain text. Call it on the outline of the current text, not on one kept because its shape compared equal.
- **`MarkdownProse`** — a document as running text, for style and readability checks: `MarkdownProse.fromDocument(document, { skip?, names? })`.
  - `paragraphs` holds each paragraph, heading and table cell as a `MarkdownProse.Paragraph`: `kind` (`paragraph`, `heading`, `orderedListItem`, `unorderedListItem`, `blockquote`, `footnoteDefinition`, `tableCell`), `within` (its containers, outermost first), `node`, `text`, `range`, `codeSpans` (offsets into `text`, so one view serves a rule that counts code and one that ignores it) and `sentences` (`{ text, start, range }`, only those with a letter or digit).
  - `paragraph.sourceRange({ offset, length })` maps a match in `text` to the source. Use it for a diagnostic, not two `toSource` calls: the offset after a match can lie past a link's URL. For a match in a sentence, add `sentence.start`.
  - `paragraph.words()` → `ReadonlyArray<MarkdownProse.Word>` (`{ offset, length, code }`, offsets into `text`). `don't`, `well-known`, `3.5`, `npm/cli` and a URL are one word each, and a code span is one word with what is joined to it. Use it for sentence length, banned words and heading case instead of a `/\S+/` of your own. An unbroken run of Chinese, Japanese or Thai is one word.
  - `paragraph.isVerbatim({ offset, length })` → `boolean`: whether a fix may replace the match. It is `false` across markup, an escape, a character reference, a line ending or skipped content, in an autolink or a `[label]` / `[label][]` reference, and for an empty or out-of-range span. Code can be verbatim, so check `word.code` too.
  - Code blocks, HTML, frontmatter and definitions never appear. `skip` adds `blockquote`, `footnoteDefinition`, `heading`, `image`, `inlineCode`, `list`, `table`. A skipped code span does not split its sentence.
  - English rules only. Pass lower-case names that open sentences as `names: ["npm"]`, or a function `(word) => boolean` for a rule such as "holds a digit or a `/`"; otherwise those sentences join the one before.
- **`MarkdownDocument.plainText(nodes)`** — the plain text of inline content, as heading text derives it.
- **`MarkdownDocument`** — the lossless document: `parseResult` / `parse`, `source`, `body`, `diagnostics`, plus the navigation accessors `headings`, `headingSlugs` (GitHub-style anchors, `github-slugger` dedupe; computed once per document; `MarkdownDocument.slug` is the undeduplicated primitive, which makes each space a hyphen without collapsing runs and drops a no-break space), `sections`, `links`, `frontmatter`, `hasFrontmatterBlock` and `frontmatterFence`. **`unresolvedFootnoteReferences`** → `ReadonlyArray<MarkdownDocument.UnresolvedFootnoteReference>` (`{ label, identifier, position }`) lists every GFM `[^label]` marker with no matching definition: such a marker stays literal text, so `findAll("footnoteReference")` cannot see it, and this is how a linter finds it. Always empty under the `commonmark` dialect. Every lookup that can miss — `frontmatter`, `find`, `firstSection`, `sectionByHeading` — returns an `Option`. Section finders: `firstSection`, `sectionByHeading` (`MarkdownDocument.FirstSectionOptions`, `MarkdownDocument.SectionHeadingMatch`), each `MarkdownDocument.Section` carrying `range` / `bodyRange` / `children`.
- **`MarkdownEdit`** + `MarkdownEdit.Range` + `applyAll` — the offset-splice edit vocabulary, parity-identical in shape to jsonc/yaml/toml. `applyAll` throws on overlapping edits and on an edit outside the text, so apply edits to the text they were computed from.
- **`MarkdownFormat`** — marker normalization and surgical replacement. `MarkdownFormat.FormatOptions` carries the knobs, including **`codeBlockStyle`** (`MarkdownFormat.CodeBlockStyle` = `"fenced" | "indented"`), the opt-in that converts between the two code-block spellings. Absent it, a language-less block keeps whatever it had.
  - `format` / `formatToString` never change what the document says: the result parses to the same blocks, and a marker whose other spelling would change one stays as it is. Do not expect every marker to reach the target.
  - `modify(document, node, replacement)` / `modifyToString` replace one node and keep every other block. The edit can add a blank line, change the indentation, choose another bullet or fence indented code to do so. It fails with `code: "UnsupportedTarget"` for the root, frontmatter, a list item or a table row; for a replacement of several lines inside a container; where every way to write it changes another block (removing the heading between two lists with the same marker, two list items above indented code, a second block in a tight list item); and where a phrasing replacement changes the block around it (a comment or `<div>` at the start of a paragraph, whatever follows it; the only text above a `---` line removed). `detail` names the block and what would happen to it. Handle that failure; do not retry it with the same node. When the text of a paragraph or heading cannot be removed, replace the block. A block replacement is judged by its text and not by its node type: a paragraph that starts with a `<div>` or a comment is written, and is read as an HTML block. Check its first child when it can hold raw HTML.
  - Each edit is judged alone. For two replacements, apply the first, parse again and find the second node in the new document. Replacing or adding a definition changes what `[label]` means elsewhere, and markers beside a replaced phrasing node in the same paragraph are not checked.
- **`Mdast`** — the remark-ecosystem interop boundary: project to plain mdast JSON and decode back, checked. Markdown→HTML and HTML→markdown are **permanently out of scope**; project via `Mdast` and hand the plain tree to a renderer.
- **`MarkdownVisitor`** — tree walk as `Enter`/`Exit` events: `walk` (synchronous, lazy, re-iterable `Iterable` — the primitive) and `visit` (the `Stream` derived from it).
- **Frontmatter** — `MarkdownFrontmatter` plus the three free-standing codecs `YamlFrontmatter` / `TomlFrontmatter` / `JsonFrontmatter`, each by its own subpath and never from the root (each drags only its own format package). `MarkdownFrontmatter.decodeWith(schema, codec)` builds a decoder over a parsed document, and `set` / `setToString` write a value back. `SchemaResolver` resolves a declared schema by name, path, URL or inline. `SchemaResolver.declarationOfResult(data)` is a lookup that can miss, so it returns `Result<Option<SchemaResolver.Declaration>, SchemaDeclarationInvalidError>` — `Option.none()` for non-mapping data or a mapping without `$schema`; hand the absent case to a resolver's `resolve` via `Option.getOrUndefined`, since that seam takes `SchemaResolver.Declaration | undefined`. With `{ requireDeclaration: true }` the overload returns the bare declaration and the miss becomes a typed `SchemaDeclarationMissingError`.
- **`FrontmatterSource.split` / `join`** — string-level frontmatter with no parse, byte-exact boundaries, for a body the CommonMark engine should not read (an MDX page, a template). `split` answers `frontmatter` (a block with `format`, `value`, and `valueStart`/`valueEnd` offsets into the source), `body`, `bodyOffset`, plus `fence` (`FrontmatterSource.FenceState`: `"absent" | "unclosed" | "closed"`) and `fenceFormat`, which tell "no frontmatter" apart from "an opening fence that never closes".
- **`FrontmatterDecodeError.diagnostics`** — where a frontmatter block failed to parse, as `SourceDiagnostic` values in one shape for yaml, toml and json, with no import of the format package and no `instanceof` on `cause`. Offsets are relative to the capture's `value`; a json entry's `message` is its `code`; empty when `cause` carries no positions.
- **Frontmatter diagnostics in file coordinates: `Frontmatter.valueStart`** — the parsed node's offset where `value` begins, after the opening fence line and its terminator. Add it to the offset a YAML, TOML or JSON parser reports inside `value`, with no fence arithmetic of your own. The parser always sets it; a node built with `make` or admitted by `Mdast.decode` has none.
- **`MarkdownDiagnostic`** — `code` (`MarkdownDiagnostic.ParseErrorCode`), message, offsets, zero-based line/character; satisfies `@effected/source`'s `SourceDiagnostic<MarkdownDiagnostic.ParseErrorCode>`. `fromRaw(source | SourceIndex, raw)`: the structural interface, so an index from a second installed copy of `@effected/source` is accepted.
- **Positions: `MarkdownDocument.MarkdownDocument.lineIndex`** — the index over `source`, declared as `SourceIndex` (name that, never the `LineIndex` class, when you pass it on; the class is nominal across installed copies) (the parse's own; built once for a `make`-constructed document). `positionAt(offset)` is what a `MarkdownDiagnostic` carries; `offsetAt`/`spanOf`/`rangeOf` convert LSP positions and ranges. Rules: `\n` / `\r\n` / bare `\r`, UTF-16 code units. A node's unist `Point` is `line = lineAt(offset) + 1`, `column = offset - lineStart(line) + 1` (equal to `positionAt` plus one except at the `\n` of a `\r\n`, which a Point counts as a column past the `\r`, as `vfile-location` does). `LineIndex` and the position shapes come from `@effected/source`; with no document, `LineIndex.make(text)` from `@effected/source/LineIndex` gives the same answers.

## Usage

Building a tree and serializing it — the surface most readers miss:

```ts
import { Markdown, MarkdownNode } from "@effected/markdown";
import { Effect } from "effect";

const program = Markdown.stringify(
 MarkdownNode.Root.make({
  children: [
   MarkdownNode.Heading.make({ depth: 2, children: [MarkdownNode.Text.make({ value: "Results" })] }),
   MarkdownNode.Paragraph.make({ children: [MarkdownNode.Text.make({ value: "All green." })] }),
  ],
 }),
);
```

A GFM table, node by node:

```ts
import { MarkdownNode } from "@effected/markdown";

const cell = (value: string) => MarkdownNode.TableCell.make({ children: [MarkdownNode.Text.make({ value })] });

const table = MarkdownNode.Table.make({
 align: ["left", "right"],
 children: [
  MarkdownNode.TableRow.make({ children: [cell("package"), cell("count")] }),
  MarkdownNode.TableRow.make({ children: [cell("markdown"), cell("101")] }),
 ],
});
```

Reading structure out of a document:

```ts
import { MarkdownDocument } from "@effected/markdown";
import { Effect } from "effect";

const program = Effect.gen(function* () {
 const document = yield* MarkdownDocument.parse("# Title\n\n## Install\n\nRun it.\n");
 const section = document.sectionByHeading("Install"); // Option<MarkdownDocument.Section>
 return { headings: document.headings.map((h) => h.text), section };
});
```

## Testing machinery

None exported. The conformance harness (652 CommonMark examples, the GFM extension corpora, the 27 position-complete mdast interop fixtures) is internal to the package and is not part of its published surface.

## Gotchas

- **Canonical text escaping has one opt-out: `escapeStyle: "literal"` on a `Text` node.** `~0.2.1` in a cell emits as `\~0.2.1` by default; with literal it emits verbatim. Only inline-syntax escapes are dropped — a cell's unescaped `|`, newlines in cells and headings, a heading's trailing `#` run, and line-start block openers stay escaped. A literal value that *parses* as markdown (`*a*`) does not round-trip; that is the caller's promise. `Mdast.decode` admits the field on a plain `text` node — the one fidelity field that crosses that boundary — so set it on the plain tree; every other fidelity field (`fenceChar`, `headingStyle`, ...) is stripped there and must go on the decoded tree.
- **Whitespace a text value holds is spelled as a character reference where the parser would change it.** A carriage return is always `&#13;`, because the parser ends a line at a bare one. A newline after a space, or ending a run at a block's end or before a spaces hard break, is `&#10;`. The space or tab touching the edge the parser strips (the end of a block, the start or end of an ATX heading's content, a table cell's edges) is `&#32;` or `&#9;`. Only a tree that did not round-trip changes bytes. `escapeStyle: "literal"` keeps the line-end rules and leaves a trailing space alone, which a literal value may mean as a hard break. Only the space and tab at an edge are protected: any other whitespace `String.prototype.trim` strips (U+00A0, U+3000, `\v`, `\f`) at a text node's edge is not, and `GitHubMarkdown.text` references it itself.
- **The node classes are the builder API.** Reaching for `remark`/`mdast-util-to-markdown` to *emit* markdown from this repo is re-implementing a surface the package already ships.
- **`Frontmatter` is captured behind a parse toggle**, and absence is ambiguous without help: `FrontmatterMissingError.reason` (`MarkdownFrontmatter.MissingReason` = `"absent" | "captureDisabled" | "unclosed"`) distinguishes "the source had no block" from "you parsed with capture off" from "an opening fence no closing fence follows," and `MarkdownDocument.MarkdownDocument.hasFrontmatterBlock` and `frontmatterFence` (`"absent" | "unclosed" | "closed"`) are the non-failing forms of the same questions, derived from `source` however the document was parsed. Reading an empty `frontmatter` (`Option.none()`) alone conflates all three. An unclosed fence is not frontmatter and emits no diagnostic, so a linter that wants to report it reads `frontmatterFence`.
- **Frontmatter codecs are free-standing**, one module each, and the root lists none of them, because touching one would otherwise reach every format engine. `import { YamlFrontmatter } from "@effected/markdown"` fails to compile: import `@effected/markdown/YamlFrontmatter`.
- **A constructed node needs no `position`.** Every node class defaults it to `MarkdownNode.syntheticPosition`, which is what makes `MarkdownNode.Heading.make({ depth, children })` ergonomic — but it also means a synthesized node's position is a shared sentinel. Never assert one by reference.
- Definitions and references are kept **unresolved** (a deliberate port delta from commonmark-js); resolve them yourself from `document.definitions` if you need link targets.
- Node offsets are **UTF-16 code-unit indices** into the source string (what `String.prototype.slice` takes), not UTF-8 byte offsets — the same convention as the other format packages, and the reason edits splice cleanly across them. A surrogate pair is two columns.
