# @effected/markdown

CommonMark 0.31.2 + GFM as pure schemas: parse to mdast-shaped nodes with UTF-16 code-unit offsets, **construct those nodes and serialize them back**, edit by offset splice, format, project to and from plain mdast, and read frontmatter through free-standing codecs. Second in size only to `yaml`. No IO: peers on `effect`, and *optionally* on `@effected/yaml` / `@effected/toml` / `@effected/jsonc` — consumed only by the three frontmatter codec modules, so parsing markdown pulls in none of them.

**It is not a parser-only package.** Three independent readers have concluded it was, from an `index.ts` that leads with `Markdown` / `MarkdownDocument` / `MarkdownEdit` / `MarkdownFormat` / `MarkdownVisitor` / `Mdast`. The authoring surface is the node classes in `MarkdownNode.ts`, which you construct with `new` and hand to `Markdown.stringify`. If you want to *build* a table, a heading or a link — not just read one — this is the package.

## Import

```ts
import { Markdown, MarkdownDocument, MarkdownFormat, Mdast } from "@effected/markdown";
import { Heading, Paragraph, Table, TableCell, TableRow, Text } from "@effected/markdown";
```

The root, plus `@effected/markdown/stringify`: the parser-free entry for a bundle that only builds trees and serializes them, such as a Worker rendering content to markdown.

```ts
import { Heading, Root, Text, stringifyResult } from "@effected/markdown/stringify";
```

It exports `stringify`, `stringifyResult`, `MarkdownStringifyError`, `MarkdownDiagnostic`, `MarkdownParseErrorCode` and the whole node vocabulary, and nothing it reaches loads the block pass, the inline pass or the HTML entity table. Its values are the root's, by identity, and the bytes are `Markdown.stringify`'s.

Each frontmatter codec has its own entry point, because each needs an optional peer that the root never loads. Install the format package beside `@effected/markdown` for the codec you import:

```ts
import { YamlFrontmatter } from "@effected/markdown/yaml"; // needs @effected/yaml
import { TomlFrontmatter } from "@effected/markdown/toml"; // needs @effected/toml
import { JsonFrontmatter } from "@effected/markdown/json"; // needs @effected/jsonc
```

## Core API

- **`Markdown`** (facade) — `parseResult(text, options?)` → `Result<Root, MarkdownParseError>` and `parse` (the Effect form); `stringifyResult(root)` → `Result<string, MarkdownStringifyError>` and `stringify` (the Effect form); the `MarkdownFromString` codec. Both directions ship the sync `Result` primitive alongside the `Effect` per the house formatter convention.
- **`stringify` / `stringifyResult`** (free functions, from the root and from `./stringify`) — what the `Markdown` statics delegate to. Reaching serialization through the `Markdown` class keeps the parser in a bundle, because a bundler cannot drop an unused static member; import the free functions when tree-shaking matters.
- **The node classes** (`MarkdownNode.ts`) — the 28 CommonMark/GFM nodes `Root Paragraph Heading Text Emphasis Strong Delete InlineCode Code Html Break Link LinkReference Image ImageReference Definition Footnote{Reference,Definition} List ListItem Blockquote ThematicBreak Table TableRow TableCell Frontmatter Point Position`, plus the eight MDX nodes `MdxJsxFlowElement MdxJsxTextElement MdxJsxAttribute MdxJsxExpressionAttribute MdxJsxAttributeValueExpression MdxFlowExpression MdxTextExpression MdxjsEsm` (constructed trees only — the parser reads no MDX syntax; a tree containing any MDX node serializes to valid MDX). Every one is a `Schema.Class`, so `new Heading({ depth: 2, children: [...] })` validates on construction. Plus the supporting literal unions: `HeadingDepth`, `HeadingStyle`, `BulletChar`, `FenceChar`, `EmphasisChar`, `BreakStyle`, `ListDelimiter`, `TableAlign`, `ReferenceType`, `FrontmatterFormat`, and the content-set types `FlowContent` / `PhrasingContent` / `ListContent` / `TableContent` / `RowContent`.
- **`MarkdownOutline`** — a document's structure as a value, for checking a required structure: `MarkdownOutline.of(document)`.
  - `sections` is the tree of root-level headings. Each has `depth`, `text`, `slug`, `range`, `headingRange`, `bodyRange` (subsections included), `contentRange` (own content only), `content` flags (`orderedList`, `unorderedList`, `table`, `codeFence`, `link`, `empty`), `counts` and `children`. `preamble` covers what precedes the first heading.
  - `shape` is the same tree with no range and no count. `Equal.equals(a.shape, b.shape)` holds across an edit that changes only prose or offsets. A rule on a count must read `sections`.
  - `insertSection({ heading, depth, at, body? })` → `Result<MarkdownEdit, OutlineInsertionError>`, with `at` one of `"end"`, `{ after: slug }`, `{ before: slug }`. It takes over no existing section and leaves no parent; the error's `reason` is `section-not-found`, `takes-over-section` or `unclosed-html-block`. `heading` is plain text. Call it on the outline of the current text, not on one kept because its shape compared equal.
- **`MarkdownProse`** — a document as running text, for style and readability checks: `MarkdownProse.of(document, { skip?, names? })`.
  - `paragraphs` holds each paragraph, heading and table cell as a `ProseParagraph`: `kind` (`paragraph`, `heading`, `orderedListItem`, `unorderedListItem`, `blockquote`, `footnoteDefinition`, `tableCell`), `within` (its containers, outermost first), `node`, `text`, `range`, `codeSpans` (offsets into `text`, so one view serves a rule that counts code and one that ignores it) and `sentences` (`{ text, start, range }`, only those with a letter or digit).
  - `paragraph.sourceRange({ offset, length })` maps a match in `text` to the source. Use it for a diagnostic, not two `toSource` calls: the offset after a match can lie past a link's URL. For a match in a sentence, add `sentence.start`.
  - `paragraph.words()` → `ReadonlyArray<ProseWord>` (`{ offset, length, code }`, offsets into `text`). `don't`, `well-known`, `3.5`, `npm/cli` and a URL are one word each, and a code span is one word with what is joined to it. Use it for sentence length, banned words and heading case instead of a `/\S+/` of your own. An unbroken run of Chinese, Japanese or Thai is one word.
  - `paragraph.isVerbatim({ offset, length })` → `boolean`: whether a fix may replace the match. It is `false` across markup, an escape, a character reference, a line ending or skipped content, in an autolink or a `[label]` / `[label][]` reference, and for an empty or out-of-range span. Code can be verbatim, so check `word.code` too.
  - Code blocks, HTML, frontmatter and definitions never appear. `skip` adds `blockquote`, `footnoteDefinition`, `heading`, `image`, `inlineCode`, `list`, `table`. A skipped code span does not split its sentence.
  - English rules only. Pass lower-case names that open sentences as `names: ["npm"]`, or a function `(word) => boolean` for a rule such as "holds a digit or a `/`"; otherwise those sentences join the one before.
- **`MarkdownDocument.plainText(nodes)`** — the plain text of inline content, as heading text derives it.
- **`MarkdownDocument`** — the lossless document: `parseResult` / `parse`, `source`, `body`, `diagnostics`, plus the navigation accessors `headings`, `headingSlugs` (GitHub-style anchors, `github-slugger` dedupe; computed once per document; static `MarkdownDocument.slug` is the undeduplicated primitive, which makes each space a hyphen without collapsing runs and drops a no-break space), `sections`, `links`, `frontmatter`, `hasFrontmatterBlock` and `frontmatterFence`. **`unresolvedFootnoteReferences`** → `ReadonlyArray<UnresolvedFootnoteReference>` (`{ label, identifier, position }`) lists every GFM `[^label]` marker with no matching definition: such a marker stays literal text, so `findAll("footnoteReference")` cannot see it, and this is how a linter finds it. Always empty under the `commonmark` dialect. Every lookup that can miss — `frontmatter`, `find`, `firstSection`, `sectionByHeading` — returns an `Option`. Section finders: `firstSection`, `sectionByHeading` (`SectionQueryOptions`, `SectionHeadingMatch`), each `DocumentSection` carrying `range` / `bodyRange` / `children`.
- **`MarkdownEdit`** + `MarkdownRange` + `applyAll` — the offset-splice edit vocabulary, parity-identical in shape to jsonc/yaml/toml. `applyAll` throws on overlapping edits and on an edit outside the text, so apply edits to the text they were computed from.
- **`MarkdownFormat`** — marker normalization and surgical replacement. `MarkdownFormattingOptions` carries the knobs, including **`codeBlockStyle`** (`CodeBlockStyle` = `"fenced" | "indented"`), the opt-in that converts between the two code-block spellings. Absent it, a language-less block keeps whatever it had.
- **`Mdast`** — the remark-ecosystem interop boundary: project to plain mdast JSON and decode back, checked. Markdown→HTML and HTML→markdown are **permanently out of scope**; project via `Mdast` and hand the plain tree to a renderer.
- **`MarkdownVisitor`** — tree walk as `Enter`/`Exit` events: `walk` (synchronous, lazy, re-iterable `Iterable` — the primitive) and `visit` (the `Stream` derived from it).
- **Frontmatter** — `MarkdownFrontmatter` plus the three free-standing codecs `YamlFrontmatter` / `TomlFrontmatter` / `JsonFrontmatter`, from `./yaml`, `./toml` and `./json` and never from the root (never a namespace object; each drags only its own format package). `FrontmatterResolver` / `SchemaResolver` resolve a declared schema by name, path, URL or inline. `SchemaResolver.declarationOf(data)` is a lookup that can miss, so it returns `Result<Option<SchemaDeclaration>, SchemaDeclarationInvalidError>` — `Option.none()` for non-mapping data or a mapping without `$schema`; hand the absent case to `FrontmatterSchemaResolver.resolve` via `Option.getOrUndefined`, since that seam takes `SchemaDeclaration | undefined`. With `{ requireDeclaration: true }` the overload returns the bare declaration and the miss becomes a typed `SchemaDeclarationMissingError`.
- **`FrontmatterSource.split` / `join`** — string-level frontmatter with no parse, byte-exact boundaries, for a body the CommonMark engine should not read (an MDX page, a template). `split` answers `frontmatter` (a block with `format`, `value`, and `valueStart`/`valueEnd` offsets into the source), `body`, `bodyOffset`, plus `fence` (`FrontmatterFenceState`: `"absent" | "unclosed" | "closed"`) and `fenceFormat`, which tell "no frontmatter" apart from "an opening fence that never closes".
- **`FrontmatterDecodeError.diagnostics`** — where a frontmatter block failed to parse, as `SourceDiagnostic` values in one shape for yaml, toml and json, with no import of the format package and no `instanceof` on `cause`. Offsets are relative to the capture's `value`; a json entry's `message` is its `code`; empty when `cause` carries no positions.
- **Frontmatter diagnostics in file coordinates: `Frontmatter.valueStart`** — the parsed node's offset where `value` begins, after the opening fence line and its terminator. Add it to the offset a YAML, TOML or JSON parser reports inside `value`, with no fence arithmetic of your own. The parser always sets it; a node built with `make` or admitted by `Mdast.fromMdast` has none.
- **`MarkdownDiagnostic`** — `code` (`MarkdownParseErrorCode`), message, offsets, zero-based line/character; satisfies `@effected/source`'s `SourceDiagnostic<MarkdownParseErrorCode>`. `fromRaw(source | SourceIndex, raw)`: the structural interface, so an index from a second installed copy of `@effected/source` is accepted.
- **Positions: `MarkdownDocument.lineIndex`** — the index over `source`, declared as `SourceIndex` (name that, never the `LineIndex` class, when you pass it on; the class is nominal across installed copies) (the parse's own; built once for a `make`-constructed document). `positionAt(offset)` is what a `MarkdownDiagnostic` carries; `offsetAt`/`spanOf`/`rangeOf` convert LSP positions and ranges. Rules: `\n` / `\r\n` / bare `\r`, UTF-16 code units. A node's unist `Point` is `line = lineAt(offset) + 1`, `column = offset - lineStart(line) + 1` (equal to `positionAt` plus one except at the `\n` of a `\r\n`, which a Point counts as a column past the `\r`, as `vfile-location` does). `LineIndex` and the position shapes are re-exported from `@effected/source`; with no document, `LineIndex.make(text)` gives the same answers.

## Usage

Building a tree and serializing it — the surface most readers miss:

```ts
import { Heading, Markdown, Paragraph, Root, Text } from "@effected/markdown";
import { Effect } from "effect";

const program = Markdown.stringify(
 new Root({
  children: [
   new Heading({ depth: 2, children: [new Text({ value: "Results" })] }),
   new Paragraph({ children: [new Text({ value: "All green." })] }),
  ],
 }),
);
```

A GFM table, node by node:

```ts
import { Table, TableCell, TableRow, Text } from "@effected/markdown";

const cell = (value: string) => new TableCell({ children: [new Text({ value })] });

const table = new Table({
 align: ["left", "right"],
 children: [
  new TableRow({ children: [cell("package"), cell("count")] }),
  new TableRow({ children: [cell("markdown"), cell("101")] }),
 ],
});
```

Reading structure out of a document:

```ts
import { MarkdownDocument } from "@effected/markdown";
import { Effect } from "effect";

const program = Effect.gen(function* () {
 const document = yield* MarkdownDocument.parse("# Title\n\n## Install\n\nRun it.\n");
 const section = document.sectionByHeading("Install"); // Option<DocumentSection>
 return { headings: document.headings.map((h) => h.text), section };
});
```

## Testing machinery

None exported. The conformance harness (652 CommonMark examples, the GFM extension corpora, the 27 position-complete mdast interop fixtures) is internal to the package and is not part of its published surface.

## Gotchas

- **Canonical text escaping has one opt-out: `escapeStyle: "literal"` on a `Text` node.** `~0.2.1` in a cell emits as `\~0.2.1` by default; with literal it emits verbatim. Only inline-syntax escapes are dropped — a cell's unescaped `|`, newlines in cells and headings, a heading's trailing `#` run, and line-start block openers stay escaped. A literal value that *parses* as markdown (`*a*`) does not round-trip; that is the caller's promise. `Mdast.fromMdast` admits the field on a plain `text` node — the one fidelity field that crosses that boundary — so set it on the plain tree; every other fidelity field (`fenceChar`, `headingStyle`, ...) is stripped there and must go on the decoded tree.
- **Whitespace a text value holds is spelled as a character reference where the parser would change it.** A carriage return is always `&#13;`, because the parser ends a line at a bare one. A newline after a space, or ending a run at a block's end or before a spaces hard break, is `&#10;`. The space or tab touching the edge the parser strips (the end of a block, the start or end of an ATX heading's content, a table cell's edges) is `&#32;` or `&#9;`. Only a tree that did not round-trip changes bytes. `escapeStyle: "literal"` keeps the line-end rules and leaves a trailing space alone, which a literal value may mean as a hard break. Only the space and tab at an edge are protected: any other whitespace `String.prototype.trim` strips (U+00A0, U+3000, `\v`, `\f`) at a text node's edge is not, and `GitHubMarkdown.text` references it itself.
- **The node classes are the builder API.** Reaching for `remark`/`mdast-util-to-markdown` to *emit* markdown from this repo is re-implementing a surface the package already ships.
- **`Frontmatter` is captured behind a parse toggle**, and absence is ambiguous without help: `FrontmatterMissingError.reason` (`FrontmatterMissingReason` = `"absent" | "captureDisabled" | "unclosed"`) distinguishes "the source had no block" from "you parsed with capture off" from "an opening fence no closing fence follows," and `MarkdownDocument.hasFrontmatterBlock` and `frontmatterFence` (`"absent" | "unclosed" | "closed"`) are the non-failing forms of the same questions, derived from `source` however the document was parsed. Reading an empty `frontmatter` (`Option.none()`) alone conflates all three. An unclosed fence is not frontmatter and emits no diagnostic, so a linter that wants to report it reads `frontmatterFence`.
- **Frontmatter codecs are free-standing named exports**, deliberately never collected into a namespace object — touching one would otherwise reach every format engine. They are not on the root entry: `import { YamlFrontmatter } from "@effected/markdown"` fails to compile, so import each from its `./yaml`, `./toml` or `./json` entry point.
- **A constructed node needs no `position`.** Every node class defaults it to `Position.synthetic`, which is what makes `new Heading({ depth, children })` ergonomic — but it also means a synthesized node's position is a shared sentinel. Never assert one by reference.
- Definitions and references are kept **unresolved** (a deliberate port delta from commonmark-js); resolve them yourself from `document.definitions` if you need link targets.
- Node offsets are **UTF-16 code-unit indices** into the source string (what `String.prototype.slice` takes), not UTF-8 byte offsets — the same convention as the other format packages, and the reason edits splice cleanly across them. A surrogate pair is two columns.
