# @effected/markdown

CommonMark 0.31.2 + GFM as pure schemas: parse to mdast-shaped nodes with UTF-16 code-unit offsets, **construct those nodes and serialize them back**, edit by offset splice, format, project to and from plain mdast, read frontmatter through free-standing codecs, and lint with markdownlint's rules ([Linting](#linting)). No IO outside `MarkdownlintConfigFile`: peers on `effect`, and *optionally* on `@effected/yaml` / `@effected/toml` / `@effected/jsonc` — consumed only by the three frontmatter codec modules and `MarkdownlintConfigFile`, so parsing or linting markdown pulls in none of them.

**It is not a parser-only package**, though most of its namespaces read, edit, lint or walk a parsed document. The authoring surface is the node classes of the `MarkdownNode` module, which you construct with `make` and hand to `Markdown.stringify`. If you want to *build* a table, a heading or a link — not just read one — this is the package.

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

## Linting

Lint markdown with markdownlint's rules and configuration over this package's trees, and write your own rules once for two hosts: a pure programmatic linter, or markdownlint itself (and so markdownlint-cli2 and the VS Code extension) as a custom rule. Line numbers, ranges and fixes come from the kit's own positions, so both hosts report the same findings on the same lines. **It imports no markdownlint**: the adapter satisfies markdownlint's custom-rule contract structurally, so you bring your own and this package never pins it.

Reach for it to lint markdown in-process with markdownlint's rule set, or when a rule would otherwise be written twice, over kit nodes for your own linter and over markdownlint's micromark tokens for the editor. A parse's own facts (`frontmatterFence`, `unresolvedFootnoteReferences`) need no rule machinery.

```ts
import * as LintRule from "@effected/markdown/LintRule";
import { all, MD001, MD022, uncovered } from "@effected/markdown/LintRules";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";
import * as MarkdownlintAdapter from "@effected/markdown/MarkdownlintAdapter";
import * as MarkdownlintConfigFile from "@effected/markdown/MarkdownlintConfigFile"; // needs @effected/jsonc and @effected/yaml
```

- **Each lint module is a namespace**, imported from its subpath or named through the root: `InlineDirectives`, `LintConfig`, `LintContext`, `LintDiagnostic`, `LintRule`, `LintRules`, `MarkdownLint`, `MarkdownlintAdapter`, `MarkdownlintConfigFile` and `PositionMapping`. The functions are its own exports (`MarkdownLint.lint`). `LintRule`, `LintDiagnostic`, `LintContext`, `LintConfig` and `PositionMapping` each hold a class or type of the same name, so a rule is `LintRule.LintRule.make({ … })` and a finding's type is `LintDiagnostic.LintDiagnostic`.
- **Only `LintRules` reaches a rule.** Import the rules by name from its subpath: rolldown and esbuild then keep only those, while esbuild keeps all 53 for one named through the root. The other lint modules carry none.
- **Only `MarkdownlintConfigFile` does IO**, through core `FileSystem` and `Path` in `R`. The root does not list it, because it needs the `@effected/jsonc` and `@effected/yaml` optional peers: install both.

### Lint API

- **`LintRule.LintRule.make({ names, description, tags, information?, check })`** → a rule. Metadata is validated to markdownlint's custom-rule validation (non-empty names and tags, no name twice ignoring case, no tag equal to a name, an absolute URL for `information`) and a violation **throws**. The first name is the rule's identity (`name` getter); the rest are aliases.
- **`LintRule.Check`** — `(context: LintContext.LintContext, report: (diagnostic: LintDiagnostic.LintDiagnostic) => void) => void`. Synchronous, because markdownlint calls a custom rule synchronously. A `throw` is a broken rule, not a finding.
- **`LintContext.LintContext`** — `name`, `document` (`MarkdownDocument.MarkdownDocument`), `root`, `source` (the whole text, frontmatter included), `lines`, `frontmatter: Option<LintContext.Frontmatter>` (`node: Option<MarkdownNode.Frontmatter>`, `lineCount`, `lines`: markdownlint's own `frontMatterLines`), `mapping` (a `PositionMapping.PositionMapping`), **`config`** (the rule's settings from the configuration, without `enabled` and `severity`: markdownlint's `params.config`), and **`diagnostic(report)`** → a finding.
- **`LintContext.Report`** — `at` (a node or an offset span), optional `detail`, `context`, `range` (`true` for `at`'s span, or another span), `fix` (a kit offset edit over `source`) and `deletesLine` (`true` when `fix` deletes the diagnostic's whole line: its `fixInfo` is then markdownlint's `{ deleteCount: -1 }` whatever the edit spans, and the edit should span the line).
- **`LintDiagnostic.LintDiagnostic`** — `ruleNames`, `lineNumber`, `column`, `severity` (`"error"` or `"warning"`, from the configuration), and `Option`s of `detail`, `context`, `range` (`[column, length]`), `fixInfo` (`LintDiagnostic.FixInfo`, markdownlint's one-line fix) and `edit` (the kit `MarkdownEdit.MarkdownEdit`).
- **`MarkdownLint.lint(source, rules, options?)`** → the findings. Pure, synchronous and total. `MarkdownLint.Options`: `name` (default `"<input>"`), `dialect` (default `"gfm"`), `frontmatter` (default `true`), `config` (markdownlint's configuration object, default `{ default: true }`) and `noInlineConfig` (default `false`: inline `<!-- markdownlint-disable -->`, `enable`, `capture`/`restore`, `-file`, `-line`, `-next-line` and `configure-file` comments are honoured). Only rules enabled on some line run; a finding on a line where its rule is disabled is dropped. **`lintDocument(document, rules, options?)`** runs over an already-parsed `MarkdownDocument` with the same reading; pass `dialect: "commonmark"` if you parsed that way, since the document does not record its dialect. **`lintEffect`** is `lint` under an `effected.markdown.MarkdownLint.lint` span.
- **`MarkdownLint.applyFixes(source, findings)`** → `string`. Applies findings' fixes as `markdownlint-cli2 --fix` does, in any order (it sorts them by rule name, then line, as markdownlint does): identical fixes once, overlapping ones skipped, a whole-line delete taking its line's other fixes, then every line break rewritten to the source's most common ending. It matches markdownlint's output exactly and is unguarded: some of markdownlint's own fixes change content (MD010 turns the tab of a tab-indented code block into one space, which makes the code a paragraph).
- **`MarkdownLint.fixReport(source, findings, options?)`** → `{ text, withheld }`. Applies the same fixes as `applyFixes`, but withholds each one that changes the document's content: the front matter, a word or the kind of text it is in (prose, inline code, a code block, raw HTML), or a link or image destination. `withheld` lists each as `{ diagnostic, reason }`, `"content-change"` or `"unverified"` (not checked within the re-parse budget, or the source does not parse). `options` is the `dialect` and `frontmatter` the source was linted with. Pure, synchronous and total. A fix that reaches outside the source (a custom rule's `offset` or `length` that is not an integer of zero or more, or an end past the text) is never applied: the finding carries the `edit` but no `fixInfo`, `applyFixes` ignores it and `fixReport` lists it as `"content-change"`.
- **`MarkdownlintAdapter.fromRule(lintRule, options?)`** / **`fromRules(lintRules, options?)`** → markdownlint `Rule` objects with `parser: "none"`. Parses once per file however many adapted rules run, and renumbers to markdownlint's front matter convention; markdownlint then does config, inline comments, severity and `--fix` itself, and hands the rule its settings as `context.config`.
- **`LintConfig`** — pure functions: `LintConfig.resolve(config, rules)` resolves a configuration object (`default`, rule names, aliases and tags as keys, case-insensitive, later keys winning) to per-rule `enabled`, `severity` and `settings` maps; `merge(base, over)` is markdownlint's shallow `extends` merge; `ruleKey(rule)` is the key a rule's state lives under. **`InlineDirectives.resolve(lines, config, rules, options?)`** gives the effective config after `configure-file` and each line's enabled map. `MarkdownLint` uses both; call them directly only to build another host.
- **`PositionMapping.fromSource(source)`** / **`fromDocument(document)`** — the one place an offset becomes a markdownlint coordinate: `lineNumber`, `column`, `lineStart(lineNumber)` (a line's start offset), `lineText`, `nodeLineNumber`, `range(span, lineNumber?)` → `Option<LintDiagnostic.Range>`, `fixInfo(edit, lineNumber)` → `Option<LintDiagnostic.FixInfo>`.

### The rule set

`LintRules` ports all 53 of markdownlint 0.42's built-in rules, each carrying markdownlint's names, aliases, description, tags and settings (read from `context.config` under markdownlint's names and defaults), and each held finding for finding to markdownlint, fixes included, by a differential test over markdownlint's own fixture corpus: `MD001` `MD003` `MD004` `MD005` `MD007` `MD009` `MD010` `MD011` `MD012` `MD013` `MD014` `MD018` `MD019` `MD020` `MD021` `MD022` `MD023` `MD024` `MD025` `MD026` `MD027` `MD028` `MD029` `MD030` `MD031` `MD032` `MD033` `MD034` `MD035` `MD036` `MD037` `MD038` `MD039` `MD040` `MD041` `MD042` `MD043` `MD044` `MD045` `MD046` `MD047` `MD048` `MD049` `MD050` `MD051` `MD052` `MD053` `MD054` `MD055` `MD056` `MD058` `MD059` `MD060`. Configure them by number or alias (`"heading-increment": false`) exactly as in a `.markdownlint.jsonc`.

**`uncovered` is how you say what was not checked.** It lists the first names of the built-in rules not ported, in markdownlint's order, and is currently empty: every built-in rule is ported. It is a static list, not a live comparison: when a markdownlint release adds a rule, the kit's metadata test fails until a maintainer ports the rule or adds its name to `uncovered`. Keep reading it rather than assuming parity.

### Config files

`MarkdownlintConfigFile` needs `FileSystem` and `Path` in `R`, and every failure is a `MarkdownlintConfigError` (`reason`: `unreadable`, `parse`, `extends-missing`, `extends-cycle`, `extends-depth`, `too-large`, `unsupported`; the offending `path`; optional `detail`, `cause`).

- **`MarkdownlintConfigFile.read(path)`** → the configuration object, with the file's `extends` chain merged (paths relative to the extending file, or absolute; at most 16 links, 1 MiB per file).
- **`MarkdownlintConfigFile.load(filePath, { root })`** → `MarkdownlintConfigFile.Resolved` (`config`, `files` it came from, `skipped` unsupported files). It walks from the file's directory up to `root` and the **nearest** directory holding `.markdownlint.jsonc`, `.json`, `.yaml` or `.yml` (first in that order) decides; a farther config is replaced, not merged, as markdownlint-cli2 does. No config found gives `{}`; a `filePath` outside `root` fails `unreadable`.

```ts
import { all, uncovered } from "@effected/markdown/LintRules";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";
import * as MarkdownlintConfigFile from "@effected/markdown/MarkdownlintConfigFile";
import { Effect, FileSystem } from "effect";

const lintFile = Effect.fn("lintFile")(function* (file: string, root: string) {
  const fs = yield* FileSystem.FileSystem;
  const { config } = yield* MarkdownlintConfigFile.load(file, { root });
  const source = yield* fs.readFileString(file);
  return { findings: MarkdownLint.lint(source, all, { name: file, config }), notChecked: uncovered };
});
```

### Writing a rule

```ts
import * as LintRule from "@effected/markdown/LintRule";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";

export const NoH1 = LintRule.LintRule.make({
  names: ["no-h1", "X001"],
  description: "No level-1 headings",
  tags: ["headings"],
  information: "https://example.com/rules/no-h1",
  check: (context, report) => {
    for (const heading of context.document.findAll("heading")) {
      if (heading.depth !== 1) continue;
      const start = heading.position.start.offset;
      report(context.diagnostic({ at: heading, detail: "Use ## for top-level sections", range: true, fix: { offset: start, length: 1, content: "##" } }));
    }
  },
});

MarkdownLint.lint(source, [NoH1], { config: { default: false, "no-h1": { severity: "warning" } } });
```

```js
// .markdownlint-cli2.mjs
import * as MarkdownlintAdapter from "@effected/markdown/MarkdownlintAdapter";
import { NoH1 } from "./rules/no-h1.js";

export default { customRules: MarkdownlintAdapter.fromRules([NoH1]) };
```

`MarkdownVisitor.traverse` is the synchronous, skip-aware walk a check usually wants.

### Lint traps

- **Apply fixes with `MarkdownLint.applyFixes`, not `MarkdownEdit.applyAll`.** Fixes from several findings can meet (two headings each asking for the blank line between them); `applyAll` refuses the overlap, `applyFixes` resolves it as markdownlint does.
- **Choose `fixReport` when a fix must never change what the document says**, such as an unattended fix pass over files nobody reviews; choose `applyFixes` when the result must equal `markdownlint-cli2 --fix`. A custom rule whose fix changes or adds words is withheld by `fixReport`: apply it with `applyFixes`.
- **A fix does not always map to `fixInfo`.** Only an edit within one line, or one deleting exactly one whole line (`deleteCount: -1`, or any fix reported with `deletesLine`), does; any other keeps only its kit `edit`, which markdownlint's `--fix` skips.
- **A whole-line delete is not just its `edit`.** `MD053` reports `deletesLine` to remove an unused definition. Applying each finding's `edit` in turn leaves a stray line break where a run of deleted lines ends the source (`x\n\n[a]: u\n[b]: v` becomes `x\n\n`); `applyFixes` removes the line break before the run, as markdownlint does (`x\n`). Code applying `fixInfo` itself reads `deleteCount: -1` as the whole line, terminator included.
- **A `range` lies on the finding's own line**, cut to it and absent when nothing of the span is there, because markdownlint rejects any other range and fails the whole file.
- **A parse refusal is a finding, not a throw:** one per rule, always at severity `error` in the programmatic host, at the configured severity under the adapter.
- **Two rules sharing a name throw**, ignoring case, as a wiring error.
- **Findings are ordered differently across hosts.** `MarkdownLint.lint` keeps rule order then report order; markdownlint sorts by rule name then line.
- **No rule can read a comment's text, on either host.** Comment bodies after the front matter are masked before the parse, so `source`, `lines` and the tree's `html` nodes all hold `.` runs, as under markdownlint. A check on what a comment says belongs outside a `LintRule`.
- **Settings are coerced as markdownlint coerces them**, not type-checked: `"50"` is `50`, `0` is `false`, a number where a string goes is its text. Where markdownlint itself hangs or throws on a setting, the kit stays total instead: a blank-line count past the document's edge stops there (`lines_above: 1e999` hangs markdownlint), a repeat is capped at 1,000 (MD010 `spaces_per_tab`, MD022's inserted lines), an invalid `front_matter_title` reads as the default and a non-list `ignore_code_languages` as none. A fractional MD013 limit reports its finding with no `range`, and an MD022 fix that inserts nothing has no `fixInfo`.
- **`extends` is a file path only.** markdownlint also resolves a package specifier (`markdownlint/style/prettier`, `@org/markdownlint-config`) and a leading `~`; the reader treats each as a path relative to the extending file and fails `extends-missing`.
- **Under markdownlint a rule sees normalized text:** `\n` endings, HTML comment bodies replaced by `.` runs. So MD025 and MD041 under the adapter can read a comment markdownlint does not treat as one (`<!-- a --->`) as a comment; the programmatic host reads it as written.
- **`MarkdownlintConfigFile` models markdownlint's config files, not markdownlint-cli2's.** No JavaScript config (`.markdownlint.cjs`/`.mjs`) and no `.markdownlint-cli2.*` is read: a directory holding only those lands in `skipped` and the walk continues past it (cli2 would stop there), and naming one directly fails `unsupported`. cli2's `overrides`, globs and `customRules` are not modelled. TOML content and `.markdownlint.toml` are not read.
- **A config whose parsed value is not an object fails `parse`** (markdownlint would read it as `{}`); an empty document reads as `{}`.
- **The line ending a fix inserts** (MD047, and `applyFixes`'s rewrite) is the source's most common one, or `\n` when it has none; markdownlint takes `os.EOL`, so on Windows a file with no line break differs.
- **Two or more leading byte order marks diverge** from markdownlint wherever a rule reads a heading level or range; one mark is dropped by both hosts.
- **A GFM short table row is padded in the tree** with zero-width cells, so a rule cannot count the cells an author wrote.
- **No math nodes in the tree:** the rules read `$$` blocks and inline `$` math from source lines, as markdownlint's math extension parses them, so a custom rule that must skip math has to do the same.

### Not included in the lint

Any markdownlint dependency, and markdownlint-cli2's options files and `overrides`. The rules and the adapter are differentially tested against markdownlint 0.42.2, the version markdownlint-cli2 0.24.2 runs.
