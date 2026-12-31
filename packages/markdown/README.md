# @effected/markdown

[![npm](https://img.shields.io/npm/v/@effected%2Fmarkdown?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/markdown)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

CommonMark 0.31.2 and GFM parsing, editing and transformation expressed as Effect schemas and pure functions. Parse markdown into mdast-shaped nodes carrying byte offsets, navigate headings, sections and links, compute surgical offset-splice edits, normalize markers, decode frontmatter into a validated domain schema, project to and from plain mdast for the remark ecosystem, walk a document as a `Stream`, and lint with markdownlint's rules in your own program or inside markdownlint.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, built on stable
> Effect v4 (`effect` `~4.1.0`) and still in `0.x` development. Stable Effect
> makes a kit `1.0.0` possible, not automatic. To keep your `effect` and
> `@effect/*` versions on the line the kit is built and tested against, install
> [`@effected/pnpm-plugin-effected`](https://www.npmjs.com/package/@effected/pnpm-plugin-effected).
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version — even a
> package marked *stable* before `1.0.0` can introduce a breaking change by
> accident, and an exact pin turns that into a type-check error rather than a
> runtime surprise. Full policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/markdown

Markdown is where documentation, changelogs, knowledge bases and AI-agent context files actually live — files people edit by hand and expect to survive a tool touching them. The remark ecosystem is the JavaScript default, but its serializer reformats by design: read a document and write it back and you get remark's idea of markdown, not yours. Nobody in the ecosystem ships a lossless markdown CST, and the remark maintainers themselves point at positional splicing instead.

This package takes that advice as the architecture. Every node carries byte offsets alongside unist line/column positions, so an edit is a splice against the original source rather than a re-serialization of a tree: change a heading and the blank lines, HTML comments and hand-tuned spacing everywhere else come through byte-identical. `MarkdownEdit` is field-identical to `JsoncEdit.JsoncEdit`, `YamlEdit.YamlEdit` and `TomlEdit.TomlEdit`, so the same editing vocabulary spans every format in the kit.

The engine is a vendored, hardened port of commonmark.js — the reference parser maintained by the spec author — restructured as one module per construct behind dialect-keyed registries. That means no runtime parser dependency and no plugin surface to reason about: `commonmark` and `gfm` are the two dialects, `gfm` is the default, and both are pinned by the upstream conformance corpora. Parse is near-total, because CommonMark has no syntax errors: the typed error channel carries hardening-guard trips only, never "malformed markdown".

Nodes are shaped to mdast's exact type names and field shapes, so the tree is already the shape the remark ecosystem speaks, and `Mdast.toMdast` strips this package's fidelity fields to hand you plain spec-valid mdast JSON. Frontmatter — which mdast has no parsing story for at all — is captured behind a parse toggle and decoded through free-standing per-format codecs, giving typed gray-matter parity without dragging three format engines into a bundle that needs one.

Markdown to HTML is deliberately out of scope. This package parses, edits and transforms markdown; rendering belongs to whatever renderer you already have, reached through the mdast projection.

## Install

```bash
npm install @effected/markdown effect
```

```bash
pnpm add @effected/markdown effect
```

Requires Node.js >=24.11.0. `effect` v4 is a peer dependency; the package's runtime dependencies are the dependency-free `@effected/source`, whose `LineIndex` positions every node and diagnostic, and `@effected/telemetry`, which itself depends only on `effect`.

`@effected/yaml`, `@effected/toml` and `@effected/jsonc` are **optional** peers, required only by the frontmatter codec module you import (`@effected/markdown/YamlFrontmatter`, `/TomlFrontmatter` or `/JsonFrontmatter`) and by the markdownlint config reader (`/MarkdownlintConfigFile`, which needs jsonc and yaml); the root never loads one. A consumer decoding yaml frontmatter installs `@effected/yaml` and nothing else; a consumer who touches neither frontmatter nor markdownlint config files installs none of them.

```bash
npm install @effected/yaml
```

All `@effected/*` packages are ESM-only: the exports maps publish only `import` conditions, so `require()` — including tools that resolve in CJS mode — fails with Node's `ERR_PACKAGE_PATH_NOT_EXPORTED` rather than loading a CJS build that does not exist. Import from an ES module.

## Quick start

`MarkdownDocument.parse` gives you the source, the tree, the definition index and the navigation accessors in one value:

```ts
import { MarkdownDocument } from "@effected/markdown";
import { Effect } from "effect";

const source = `# Release notes

## Fixed

- Tables no longer ~~drop~~ trailing cells.
`;

const program = Effect.gen(function* () {
  const doc = yield* MarkdownDocument.parse(source);
  return doc.headings.map((heading) => `${"#".repeat(heading.depth)} ${heading.text}`);
});

Effect.runPromise(program).then(console.log);
// [ "# Release notes", "## Fixed" ]
```

The dialect defaults to `gfm`, so the strikethrough above parses as a `delete` node with no configuration. Pass `Markdown.ParseOptions.make({ dialect: "commonmark" })` for strict CommonMark.

Every parse has a synchronous twin — `MarkdownDocument.parseResult` and `Markdown.parseResult` return a `Result` — so a build script, a Vite plugin or a language-server tick can call in without an Effect runtime.

## Editing without reformatting the document

`MarkdownFormat.modify` computes a `MarkdownEdit` array against the parsed document; `modifyToString` applies it in one step. The target is a node from the document's own tree, matched by identity, and everything the edit does not cover survives byte-for-byte:

```ts
import { MarkdownDocument, MarkdownFormat } from "@effected/markdown";
import { Effect, Option } from "effect";

const source = `# Release notes

See the [changelog](./CHANGELOG.md).
`;

const program = Effect.gen(function* () {
  const doc = yield* MarkdownDocument.parse(source);
  const label = Option.getOrThrow(doc.find("text"));
  return yield* MarkdownFormat.modifyToString(doc, label, "Release notes (2026)");
});

Effect.runPromise(program).then(console.log);
// # Release notes (2026)
//
// See the [changelog](./CHANGELOG.md).
```

`find` walks the tree in document pre-order and returns the document's own node inside an `Option` — `Option.none()` when nothing matches — so the match feeds `modify` by identity. Replacements are literal strings or node fragments, and both render through the canonical stringifier, so you cannot splice in raw markdown that reopens a fence or breaks a table.

Every other block of the document stays the block it was. Where the replacement would run into a neighbour, the edit sets it apart: a paragraph written directly above another one gets a blank line, a list below a list gets another bullet. Where no text does that (without the heading between them, two lists with the same bullet are one list), `modify` fails with a `MarkdownModificationError` whose `code` is `UnsupportedTarget` and whose `detail` names the block that would change. The TSDoc of `modify` has the whole rule. Each edit is judged alone, so parse again between two of them.

`MarkdownFormat.format` handles the other half: conservative marker normalization, never content rewriting. It converts heading style, bullet character, emphasis marker, fence character, thematic-break character and code-block style. The formatted text parses to the same blocks with the same content, so a marker whose other spelling would change the document stays as it is:

```ts
import { MarkdownFormat } from "@effected/markdown";

const source = `Setext heading
==============

* one
* two
`;

const options = MarkdownFormat.FormatOptions.make({ headingStyle: "atx", bulletChar: "-" });

console.log(MarkdownFormat.formatToString(source, undefined, options));
// # Setext heading
//
// - one
// - two

console.log(MarkdownFormat.format(source, undefined, options));
// [
//   { offset: 0, length: 29, content: "# Setext heading" },
//   { offset: 31, length: 1, content: "-" },
//   { offset: 37, length: 1, content: "-" }
// ]
```

`format` is pure and total, and the edits are non-mutating data — hand them to `MarkdownEdit.applyAll` with the same text (it throws on an edit that reaches outside it, and on overlapping edits), or send them to an editor as a text-edit payload.

`codeBlockStyle` is the option to know about before you hit its default: absent it, a language-less code block keeps whichever spelling it already has, and a language-less `Code` node with no `fenceChar` serializes as an *indented* block. `"fenced"` rewrites indented blocks to fences, `"indented"` goes the other way where the result provably re-parses the same, and both directions apply to root-level flush-left blocks only. A block with a language has no indented spelling and is never touched.

## Frontmatter

Frontmatter capture is opt-in, because enabling it changes how a document opening with `---` parses: CommonMark reads `---\ntitle: x\n---` as a thematic break and a setext heading, and that spec-conformant reading holds unless you ask for something else. Turn it on and compose your schema with a codec for typed gray-matter parity. Each codec is a module of its own, imported by its subpath, and needs its format package installed beside this one (`npm install @effected/yaml` for the example):

```ts
import { Markdown, MarkdownDocument, MarkdownFrontmatter } from "@effected/markdown";
import * as YamlFrontmatter from "@effected/markdown/YamlFrontmatter";
import { Effect, Schema } from "effect";

const source = `---
title: Release notes
draft: false
---

# Release notes
`;

const Post = Schema.Struct({ title: Schema.String, draft: Schema.Boolean });
const decodePost = MarkdownFrontmatter.decodeWith(Post, YamlFrontmatter.YamlFrontmatter);

const program = Effect.gen(function* () {
  const doc = yield* MarkdownDocument.parse(source, Markdown.ParseOptions.make({ frontmatter: true }));
  return yield* decodePost(doc);
});

Effect.runPromise(program).then(console.log);
// { title: "Release notes", draft: false }
```

Each stage fails typed and separately: no capture is a `FrontmatterMissingError` (catch the tag for optional semantics), a codec handed the wrong fence is a `FrontmatterFormatMismatchError`, unparseable content is a `FrontmatterDecodeError` carrying the format package's own positioned failure structurally, and schema-invalid data is a `FrontmatterValidationError` carrying the structured issue tree rather than a stringified rendering.

"There is no frontmatter" has three meanings, and `FrontmatterMissingError.reason` tells them apart: `"absent"` when the source genuinely has no block, `"captureDisabled"` when it opens with one but was parsed with the toggle off — where the fix is a parse option, not a document edit — and `"unclosed"` when it opens with a fence that no closing fence follows. An unclosed fence is not frontmatter (the grammar's rule, and remark-frontmatter's), so nothing is captured, but the author almost certainly meant a block. `MarkdownDocument.MarkdownDocument.hasFrontmatterBlock` and `MarkdownDocument.MarkdownDocument.frontmatterFence` (`"absent"`, `"unclosed"` or `"closed"`) answer the same questions directly from the source, so the accessors and the error can never disagree.

`FrontmatterDecodeError.diagnostics` lists where the content failed to parse, in one shape for all three formats, so no import of the format package is needed to read it. To report a YAML, TOML or JSON diagnostic against the whole file, add the parsed `Frontmatter` node's `valueStart` — the offset where its value begins, after the opening fence line and its terminator, whatever they were — to the offset the format parser reports inside the value. No fence arithmetic of your own:

```ts
import { Markdown, MarkdownDocument } from "@effected/markdown";
import { Yaml } from "@effected/yaml";
import { Option, Result } from "effect";

const source = "---\r\ntitle: [unclosed\r\n---\r\n# Body\r\n";
const doc = Result.getOrThrow(MarkdownDocument.parseResult(source, Markdown.ParseOptions.make({ frontmatter: true })));
const node = Option.getOrThrow(doc.frontmatter);
const yaml = Yaml.parseResult(node.value);
if (Result.isFailure(yaml)) {
  const inFile = (node.valueStart ?? 0) + (yaml.failure.diagnostics[0]?.offset ?? 0);
  console.log(doc.lineIndex.positionAt(inFile)); // the diagnostic's line and character in the file
}
```

The three codecs — `YamlFrontmatter` (`---`), `TomlFrontmatter` (`+++`) and `JsonFrontmatter` (`---json`) — are free-standing exports, one module each, imported from `@effected/markdown/YamlFrontmatter` and its siblings and deliberately never listed on the root. Each format package (`@effected/yaml`, `@effected/toml`, `@effected/jsonc`) is an optional peer that only its codec's module loads, and the root never reaches one: parsing markdown installs no frontmatter engine, and a JSON-frontmatter consumer never pays for the yaml parser.

Frontmatter blocks can also describe their own schema. `SchemaResolver.classifyResult` sorts a `$schema` value into a tagged union — `ByUrl`, `ByPath`, `Inline` and `ByName` — and `SchemaResolver.fromRegistry` resolves `ByName` declarations like `skill@2.1.0` against schemas you register. URLs, paths and inline documents are carried as data and never fetched: this is a pure package and it performs no IO.

When the body should not go through the CommonMark engine at all — an MDX page, a template, a snapshot-hash contract that needs byte-exact boundaries — `FrontmatterSource.split` runs the same closed fence grammar over the raw string and nothing else. It is total: it returns the block's format, the exact bytes between the fence lines with their offsets in the source (`valueStart`, `valueEnd`), and the body remainder (`body` is always exactly `source.slice(bodyOffset)`), with absence a representable result rather than an error. `fence` reports `"absent"`, `"unclosed"` or `"closed"`, and `fenceFormat` the format the opening fence declared, so an unclosed `---` is distinguishable from no fence at all. `FrontmatterSource.join` serializes the parts back, reproducing the original bytes for an unmodified round-trip. Two edges normalize instead of reproducing: a closing fence that ends the document without a line terminator gains one, and fence lines with mismatched terminators (say `---\r\n … ---\n`) re-emit both with the opening fence's. The value and body bytes survive verbatim in every case, and neither is ever parsed at this level — decoding stays the codec modules' business.

## Working with the tree

`MarkdownDocument` derives its navigation accessors from the tree, so they can never disagree with it. `links` collects every URL-bearing node and passes `url` through exactly as written — bundle-relative hrefs are never normalized:

```ts
import { MarkdownDocument } from "@effected/markdown";
import { Effect } from "effect";

const source = `# Release notes

See the [changelog](./CHANGELOG.md) and the [docs](https://example.com/docs).
`;

const program = Effect.gen(function* () {
  const doc = yield* MarkdownDocument.parse(source);
  return doc.links.map((link) => link.url);
});

Effect.runPromise(program).then(console.log);
// [ "./CHANGELOG.md", "https://example.com/docs" ]
```

`headings` lists every heading wherever it sits, including inside blockquotes and list items. `headingSlugs` is parallel to it: GitHub-style anchors, deduplicated the way `github-slugger` does (`dup, dup, dup-1, dup` gives `dup, dup-1, dup-1-1, dup-2`), and `MarkdownDocument.slug(text)` is the undeduplicated primitive. Each space becomes one hyphen and runs are kept, so `a & b` is `a--b`. A no-break space is dropped, not turned into a hyphen. Parity is with `github-slugger`, not with GitHub itself. `sections` are delimited by root-level headings only, and each section's range spans its subsections, so the edit layer can splice a whole section out in one edit. `firstSection` and `sectionByHeading` find one `MarkdownDocument.Section` without scanning `sections` yourself — the second matches on an exact trimmed heading string, a `RegExp`, or a predicate, and both accept `{ depth }` to restrict to one heading level. Both return an `Option`, as every lookup in the kit does (the `frontmatter` accessor and `find` too):

```ts
import { MarkdownDocument } from "@effected/markdown";
import { Effect, Option } from "effect";

const source = `# Changelog

## 1.2.3

Fixed a bug.

## 1.2.2

Initial release.
`;

const program = Effect.gen(function* () {
  const doc = yield* MarkdownDocument.parse(source);
  return Option.match(doc.sectionByHeading("1.2.3", { depth: 2 }), {
    onNone: () => "no such release",
    onSome: (section) => section.body.trim(),
  });
});

Effect.runPromise(program).then(console.log);
// Fixed a bug.
```

`MarkdownDocument.Section.body` is the section without its heading, and it is deliberately untrimmed — exactly the bytes `bodyRange` describes — so callers write `.body.trim()` when they want the tidy form.

### Outline

`MarkdownOutline.fromDocument(doc)` describes a document's structure: the tree of sections, what each one's own content holds, and where a missing section would go.

```ts
import { MarkdownDocument, MarkdownEdit, MarkdownOutline } from "@effected/markdown";
import { Equal, Result } from "effect";

const outlineOf = (text: string) => MarkdownOutline.fromDocument(Result.getOrThrow(MarkdownDocument.parseResult(text)));

const source = "# Deploy\n\n## Steps\n\n1. Build\n";
const outline = outlineOf(source);
console.log(outline.sections[0]?.children[0]?.content.orderedList);
// true

// Prose changed, structure did not.
console.log(Equal.equals(outline.shape, outlineOf(source.replace("Build", "Build the image")).shape));
// true

const edit = outline.insertSectionResult({ heading: "Trigger", depth: 2, at: { before: "steps" } });
console.log(Result.getOrThrow(edit).content);
// "## Trigger\n\n"
console.log(MarkdownEdit.applyAll(source, [Result.getOrThrow(edit)]));
// "# Deploy\n\n## Trigger\n\n## Steps\n\n1. Build\n"
```

Like `sections`, the outline follows root-level headings only. `sections` carries source ranges and counts (`counts.links`), for reporting. `shape` carries neither, so two shapes are equal unless the structure changed. A rule about a count must read `sections`.

`insertSectionResult` never takes over a section that is already there: a heading shallower than its target moves past the sections that would become its children. When there is no place, it fails with an `OutlineInsertionError` whose `reason` is `section-not-found`, `takes-over-section`, `unclosed-html-block` or `continues-definition`. Call it on the outline of the current text: an outline kept because its shape compared equal points into the old text.

### Prose

`MarkdownProse.fromDocument(doc)` reads a document as running text: each paragraph, heading, list item and table cell as plain text, split into English sentences, with the way back to the source.

```ts
import { MarkdownDocument, MarkdownProse } from "@effected/markdown";
import { Result } from "effect";

const source = "Run `npm ci` first. See [the *setup* guide](./setup.md).\n";
const doc = Result.getOrThrow(MarkdownDocument.parseResult(source));
const prose = MarkdownProse.fromDocument(doc, { skip: ["inlineCode"] });

const paragraph = prose.paragraphs[0];
console.log(paragraph?.sentences.map((sentence) => sentence.text));
// ["Run first.", "See the setup guide."]

const offset = paragraph?.text.indexOf("setup") ?? 0;
const range = paragraph?.sourceRange({ offset, length: 5 });
console.log(range?.offset, range?.length);
// 30 5
```

Code blocks, HTML, frontmatter and link definitions hold no prose. `skip` also leaves out `blockquote`, `footnoteDefinition`, `heading`, `image`, `inlineCode`, `list` or `table`. Each paragraph carries its `kind`, `within` (the containers it sits in) and `codeSpans`, the places in its text that are code, so one view can serve a rule that counts code and a rule that ignores it.

`paragraph.words()` gives each word's `offset`, `length` and `code` flag. `don't`, `well-known`, `3.5`, `npm/cli` and a URL are one word each. A code span is one word with whatever is joined to it, as in `` `Foo`s ``.

Before you offer a fix that replaces a match, ask `paragraph.isVerbatim({ offset, length })`. It is `true` when the source spells the match exactly as the text does, so the edit removes no markup. It is `false` across markup, an escape, a line ending or skipped content, and in an autolink or a `[label]` that its link depends on:

```ts
import { MarkdownDocument, MarkdownEdit, MarkdownProse } from "@effected/markdown";
import { Result } from "effect";

const source = "Utilize the [utilize] guide, and `utilize`.\n\n[utilize]: ./u.md\n";
const doc = Result.getOrThrow(MarkdownDocument.parseResult(source));
const edits = MarkdownProse.fromDocument(doc).paragraphs.flatMap((paragraph) =>
  paragraph
    .words()
    .filter((word) => !word.code && paragraph.isVerbatim(word))
    .filter(({ offset, length }) => /^utilize$/i.test(paragraph.text.slice(offset, offset + length)))
    .map((word) => MarkdownEdit.MarkdownEdit.make({ ...paragraph.sourceRange(word), content: "Use" })),
);
console.log(MarkdownEdit.applyAll(source, edits));
// Use the [utilize] guide, and `utilize`.
//
// [utilize]: ./u.md
```

A sentence that opens in lower case joins the one before it, unless it opens with code. Pass names that are written that way, as in `{ names: ["npm"] }`, or a function that tells which words may open one. The TSDoc on `MarkdownProse` lists every splitting rule. Only English is handled.

### Footnote markers and tree queries

`unresolvedFootnoteReferences` lists every GFM footnote marker — `[^label]` — that has no matching definition, with its raw `label`, its case-folded `identifier` and its `position`. A reference only forms when its definition exists, so an undefined marker stays literal text, merged with its neighbours, and `findAll("footnoteReference")` cannot see it; the parse records each one at the moment it rejects it. Markers the parser never reads — in code spans and code blocks, autolinks, HTML, behind a backslash, or inside a bracket pair that formed a link — are not reported, and the node tree is unchanged:

```ts
import { MarkdownDocument } from "@effected/markdown";
import { Result } from "effect";

const doc = Result.getOrThrow(MarkdownDocument.parseResult("See [^a] and [^b], not `[^c]`.\n\n[^a]: Defined.\n"));
console.log(doc.unresolvedFootnoteReferences.map((marker) => [marker.label, marker.position.start.offset]));
// [ [ "b", 13 ] ]
```

For anything the accessors do not cover, `find` and `findAll` walk the whole tree in document pre-order. A string selector matches the node's `type` and narrows the result — `doc.findAll("heading")` is `ReadonlyArray<Heading>`, `doc.find("table")` is `Option<Table>` — and a type-guard predicate narrows the same way. The nodes come back by identity, so `doc.findAll("heading")[1]` addresses the second heading for `MarkdownFormat.modify` without raw child indexing.

`MarkdownVisitor.visit` streams the same walk as `Enter`/`Exit` events carrying the node, its child-index path and its depth:

```ts
import { MarkdownDocument, MarkdownVisitor } from "@effected/markdown";
import { Effect, Stream } from "effect";

const program = Effect.gen(function* () {
  const doc = yield* MarkdownDocument.parse("# Title\n\nA *b* c\n");
  const events = yield* Stream.runCollect(MarkdownVisitor.visit(doc.root));
  return Array.from(events).map((event) => `${event._tag}:${"node" in event ? event.node.type : "?"}`);
});

Effect.runPromise(program).then(console.log);
// [ "Enter:root", "Enter:heading", "Enter:text", "Exit:text", "Exit:heading",
//   "Enter:paragraph", "Enter:text", "Exit:text", "Enter:emphasis", "Enter:text",
//   "Exit:text", "Exit:emphasis", "Enter:text", "Exit:text", "Exit:paragraph", "Exit:root" ]
```

`MarkdownVisitor.walk` is the same walk as a synchronous, lazy `Iterable` — the primitive `visit` is defined in terms of — for code that cannot suspend, such as a lint rule a host calls synchronously. Each iteration walks afresh from the root, and a `for…of` that `break`s stops the walk:

```ts
import { Markdown, MarkdownVisitor } from "@effected/markdown";
import { Result } from "effect";

const root = Result.getOrThrow(Markdown.parseResult("# Title\n\nA *b* c\n"));
const headings: Array<number> = [];
for (const event of MarkdownVisitor.walk(root)) {
  if (event._tag === "Enter" && event.node.type === "heading") headings.push(event.node.depth);
}
console.log(headings);
// [ 1 ]
```

`MarkdownVisitor.traverse` drives the same walk through `enter`/`exit` callbacks that steer it: return `MarkdownVisitor.SKIP` from `enter` to keep the walk out of a node's children (its `exit` still runs), or `MarkdownVisitor.EXIT` to stop. Each callback also gets the node's `path`, `depth` and `ancestors`. Give it a node type, or an array of them, and only matching nodes reach the callbacks, typed as that node class — the walk still descends through everything else:

```ts
import { Markdown, MarkdownVisitor } from "@effected/markdown";
import { Result } from "effect";

const root = Result.getOrThrow(Markdown.parseResult("# A\n\n> # B\n\n## C\n"));
const depths: Array<number> = [];
MarkdownVisitor.traverse(root, ["heading", "blockquote"], {
  enter: (node) => {
    if (node.type === "blockquote") return MarkdownVisitor.SKIP; // headings quoted inside are not visited
    depths.push(node.depth);
    return undefined;
  },
});
console.log(depths);
// [ 1, 2 ]
```

`traverse` returns `Option.none()`, or the `NestingDepthExceeded` diagnostic when a hand-built tree nested past the depth cap ended the walk; a parsed tree never does.

## mdast interop

The node classes already use mdast's type names and field shapes; `Mdast.toMdast` strips the fidelity fields this package adds — bullet characters, fence style, ATX-versus-setext spelling — (keeping only a `Text` node's `escapeStyle` when set, see [Literal text](#literal-text)) and emits plain spec-valid mdast JSON that the remark ecosystem consumes directly, including `mdast-util-to-hast` if you want hast:

```ts
import { Markdown, Mdast } from "@effected/markdown";
import { Result } from "effect";

const parsed = Markdown.parseResult("A *b* c\n");
if (Result.isSuccess(parsed)) {
  console.log(JSON.stringify(Mdast.toMdast(parsed.success)).slice(0, 62));
  // {"type":"root","children":[{"type":"paragraph","children":[{"t
}
```

`Mdast.decode` goes the other way as a checked admission boundary: it validates a foreign tree and synthesizes zero-width sentinel positions where one is absent or incomplete. Trees admitted that way serve tree-level workflows and canonical `stringify`; offset-splice editing needs the real positions only a parse produces.

## MDX trees

The MDX node vocabulary — `MdxJsxFlowElement` and `MdxJsxTextElement` (with `MdxJsxAttribute`, `MdxJsxExpressionAttribute` and `MdxJsxAttributeValueExpression` as their attribute carriers), `MdxFlowExpression`, `MdxTextExpression` and `MdxjsEsm` — is shaped exactly to the `mdast-util-mdx` contracts and constructs like every other node class. The parser does not read MDX syntax; these nodes exist so a **synthesized** tree can carry JSX and serialize to valid MDX instead of joining strings:

```ts
import { Markdown, MarkdownNode } from "@effected/markdown";
import { Result } from "effect";

const page = MarkdownNode.Root.make({
  children: [
    MarkdownNode.MdxJsxFlowElement.make({
      name: "ApiSignature",
      attributes: [
        MarkdownNode.MdxJsxAttribute.make({
          name: "code",
          value: MarkdownNode.MdxJsxAttributeValueExpression.make({ value: JSON.stringify({ lang: "ts" }) }),
        }),
      ],
      children: [],
    }),
  ],
});

const mdx = Markdown.stringifyResult(page);
if (Result.isSuccess(mdx)) {
  console.log(mdx.success); // <ApiSignature code={{"lang":"ts"}} />
}
```

Serialization matches `mdxJsxToMarkdown`'s defaults — `"` quotes, spaced self-closing `<a />`, `<></>` fragments, flow children indented two spaces per JSX ancestor, `{expr}` expressions, ESM values verbatim — and a tree containing any MDX node escapes `{` in text the way MDX requires, while a tree with none serializes byte-identically to the table below. The shapes that have no MDX spelling are unconstructible rather than serialization errors: a fragment cannot carry attributes and an attribute requires a non-empty name, refused at `make` and at decode.

## The canonical form is stable

`Markdown.stringify` emits one canonical form, that form is pinned by byte-level tests, the engine behind it is cross-checked against commonmark.js over the full CommonMark 0.31.2 corpus, and **changing any of it is a breaking change to this package rather than a patch**. So a test may assert on these bytes, and a pipeline that needs stable rendered markdown should serialize through here instead of a third-party stringifier whose defaults are free to move between releases.

By default a node's fidelity fields (`bulletChar`, `headingStyle`, `markerChar`, `fenceChar`, `delimiter`) win, so a parsed `* a` list or setext heading re-emits as written. To drop them, pass `{ canonical: true }` to `stringify` or `stringifyResult`, or call the pure `MarkdownTransform.canonicalize(tree)` to get a cleared copy of the tree (the input is never mutated). Both give identical output and replace the `Mdast.toMdast` / `Mdast.decodeResult` round trip.

For a node carrying no fidelity field:

| Construct | Canonical form |
| --- | --- |
| Heading | ATX (`## x`), at every depth |
| Thematic break | `***` |
| Bullet list marker | `-` |
| Ordered list delimiter | `.`, flipping to `)` to separate an immediately adjacent sibling list |
| Emphasis / strong | `*` / `**` |
| Code block | fenced when the node carries a `lang` or a `fenceChar`, with the fence grown past any interior backtick run; otherwise indented — except where indenting would not re-parse as a code block, which forces a fence |
| Block separation | exactly one blank line |
| Document | a single trailing newline |

MDX nodes are part of the same commitment: the serialization choices listed under [MDX trees](#mdx-trees) are pinned the same way, and only trees that actually carry an MDX node pay the extra `{` escape.

**Representability wins over the table.** The canonical form never emits text that would re-parse as something else, so a row yields where the two conflict. The case that reaches a consumer is the indented code block: an indented block directly after a list is absorbed as list content, so a `Code` node with neither `lang` nor `fenceChar` emits fenced in that position and indented everywhere else. A byte-level assertion over synthesized code blocks therefore depends on the preceding sibling.

The posture that makes this a non-issue — and the one to adopt if you build trees and assert on their bytes — is to set `fenceChar` on every `Code` node carrying neither a `lang` nor one already, in a post-decode walk that reaches nested nodes. The choice then leaves the emitter entirely and no output depends on a node's neighbours.

Fidelity fields must be set on the **decoded** tree: `Mdast.decode` admits spec mdast and strips everything outside it, so a `fenceChar` placed on a plain mdast tree before admission is silently dropped. The one exception is `escapeStyle` on a `text` node, described next.

A node that carries a fidelity field overrides the matching row — `headingStyle`, `markerChar`, `fenceChar`, `delimiter` — which is how a parsed document re-serializes in its author's spelling. The table describes a synthesized node, which is what a test asserting on generated markdown actually holds.

### Literal text

Text escaping is canonical by default: `~0.2.1` in a table cell emits as `\~0.2.1`. A `Text` node carrying `escapeStyle: "literal"` opts out — the caller vouches that the value is already safe markdown, and the emitter writes it verbatim with none of the escaping aimed at inline syntax. That suits generated content such as a dependency table, where `~0.2.1`, `^1.0.0` and `@scope/pkg` should read as written:

```ts
import { Markdown, Mdast } from "@effected/markdown";
import { Result } from "effect";

const cell = (value: string) => ({ type: "tableCell", children: [{ type: "text", value, escapeStyle: "literal" }] });
const tree = Mdast.decodeResult({
  type: "root",
  children: [{ type: "table", children: [{ type: "tableRow", children: [cell("Range"), cell("~0.2.1 | ^1.0.0")] }] }],
});
if (Result.isSuccess(tree)) {
  console.log(Result.getOrThrow(Markdown.stringifyResult(tree.success)));
  // | Range | ~0.2.1 \| ^1.0.0 |
  // | --- | --- |
}
```

Escapes that protect the surrounding **block** still apply, because dropping them would corrupt the document rather than add formatting:

- in a table cell, every `|` not already backslash-escaped becomes `\|`;
- in any container, a value-final `\` is doubled when more content follows it, so it cannot escape that content's first character;
- in every container, a carriage return becomes `&#13;`;
- in a table cell or heading, a newline becomes a space;
- in a heading, a trailing `#` run that would read as the closing sequence is escaped;
- elsewhere, a newline that would form a blank line, or end the block, becomes `&#10;`, leading whitespace at a line start becomes a character reference, and a line start that can open a block is escaped — a `-`, `+` or `*` bullet or an ordered-list marker followed by a space, tab or line end, one to six `#` followed by the same, `>`, a run of three backticks or tildes, a thematic-break or setext run, a `---` or `+++` frontmatter fence, a line of only `-`, `:`, `|` and whitespace, and conservatively any `<`, `[`, `|` or `:` — while text that cannot, such as `~0.2.1`, `1.0.0`, `-x` or `#x`, is written as is;
- in a tree carrying MDX nodes, `{` and `<` stay escaped.

**A literal value that parses as markdown does not round-trip**: `*a*` emits verbatim and re-parses as emphasis. Keeping the value free of inline syntax is the caller's promise; the emitter does not check it. The parser never sets `escapeStyle`, and `Mdast.decode` admits it on a `text` node — the one fidelity field that crosses that boundary, because it is an instruction to the emitter rather than a record of source spelling — so a plain mdast tree can carry it straight in. The opt-out is additive: a tree that never sets it serializes byte-identically to the canonical form above.

To *normalize* an existing document to different choices, use `MarkdownFormat` with `MarkdownFormat.FormatOptions`. That is the configurable surface; this one deliberately is not.

## Emitting markdown without the parser

A bundle that only builds trees and serializes them — a Worker rendering content to markdown, say — imports two modules by their subpaths: `MarkdownStringify`, with `stringify`, `stringifyResult` and `MarkdownStringifyError`, and `MarkdownNode`, with the node classes. Nothing they reach loads the block pass, the inline pass or the HTML entity table, so a bundler leaves all three out:

```ts
import * as MarkdownNode from "@effected/markdown/MarkdownNode";
import * as MarkdownStringify from "@effected/markdown/MarkdownStringify";
import { Result } from "effect";

const tree = MarkdownNode.Root.make({
  children: [MarkdownNode.Heading.make({ depth: 2, children: [MarkdownNode.Text.make({ value: "Usage" })] })],
});
console.log(Result.getOrThrow(MarkdownStringify.stringifyResult(tree)));
// ## Usage
```

The bytes are exactly `Markdown.stringify`'s, which calls these functions, and the classes are the root's by identity. A consumer of the root's `Markdown.stringify` gets the same small bundle where the bundler drops the unused members of a namespace: rolldown does, and esbuild does so only from a module subpath.

## Linting

A markdownlint custom rule reads markdownlint's tokens. A linter of your own reads a markdown tree. A team that wants both ends up writing every rule twice, against two parsers, and the two copies drift: a setext heading one parser counts and the other misses, a backslash escape one resolves and the other does not. This package gives a rule one reading of the document — the kit's parsed tree — and adapts the result to whichever host runs it.

It imports no markdownlint. The adapter produces an object that satisfies markdownlint's custom-rule contract structurally, so you bring your own markdownlint and this package never pins it.

### Define a rule

A rule is markdownlint-style metadata plus a `check`. The check reads a `LintContext.LintContext` — the parsed document, the source, its lines and any frontmatter — and reports through `context.diagnostic`, naming a node (or an offset span) rather than counting lines:

```ts
import * as LintRule from "@effected/markdown/LintRule";

export const NoH1 = LintRule.LintRule.make({
  names: ["no-h1", "X001"],
  description: "No level-1 headings",
  tags: ["headings"],
  information: "https://example.com/rules/no-h1",
  check: (context, report) => {
    for (const heading of context.document.findAll("heading")) {
      if (heading.depth !== 1) continue;
      const start = heading.position.start.offset;
      report(
        context.diagnostic({
          at: heading,
          detail: "Use ## for top-level sections",
          range: true,
          fix: { offset: start, length: 1, content: "##" },
        }),
      );
    }
  },
});
```

`LintRule.LintRule.make` checks the metadata against markdownlint's own custom-rule validation — non-empty names and tags, no name used twice ignoring case, no tag equal to a name, a URL for `information` — and throws on a violation, so markdownlint never refuses an adapted rule at lint time. `MarkdownVisitor.traverse` is the synchronous, skip-aware walk a check usually wants.

### Run it programmatically

```ts
import * as MarkdownLint from "@effected/markdown/MarkdownLint";
import { Option } from "effect";

const findings = MarkdownLint.lint("---\ntitle: Notes\n---\n\n# Notes\n", [NoH1], { name: "notes.md" });
for (const finding of findings) {
  console.log(finding.ruleNames[0], finding.lineNumber, finding.column, Option.getOrNull(finding.detail));
}
// no-h1 5 1 Use ## for top-level sections
```

`lint` is pure, synchronous and total. Line numbers count the whole file, frontmatter included. Findings come in rule order, then in the order each rule reported them. A document the kit refuses to parse — only one nested past its hardening cap — is reported as one finding per rule rather than thrown. `lintDocument` runs rules over an already-parsed `MarkdownDocument`, and `lintEffect` is `lint` as an `Effect` under a `MarkdownLint.lint` span.

Each finding is a `LintDiagnostic.LintDiagnostic`: `ruleNames`, `lineNumber`, `column`, and `Option`s of `detail`, `context`, `range` (`[column, length]`), `fixInfo` (markdownlint's one-line fix) and `edit` (the fix as a kit `MarkdownEdit`), and its rule's `severity`. Apply findings' fixes with `MarkdownLint.applyFixes`, which chooses among fixes that meet as markdownlint's `--fix` does.

### Run it inside markdownlint

```js
// .markdownlint-cli2.mjs
import * as MarkdownlintAdapter from "@effected/markdown/MarkdownlintAdapter";
import { NoH1 } from "./rules/no-h1.js";

export default {
  customRules: MarkdownlintAdapter.fromRules([NoH1]),
};
```

The adapted rule asks markdownlint for no parser. It rebuilds the file from markdownlint's `frontMatterLines` and `lines`, parses it with the kit once per file however many adapted rules run, runs the check exactly as `MarkdownLint.lint` does, and forwards each finding with `onError`, renumbered the way markdownlint expects: lines after the front matter count from the first content line, and a line inside the front matter sets `frontMatter: true`. markdownlint adds the front matter back when it reports, so its line numbers equal the programmatic host's. Inline `<!-- markdownlint-disable -->` comments, `--fix` and every markdownlint output format work as they do for markdownlint's own rules.

Two things a rule sees differently under markdownlint, because markdownlint hides them from every rule: line endings are `\n`, and the text inside HTML comments is replaced by `.` characters of the same length. Positions are unaffected. Both hosts drop a leading byte order mark before the parse, as markdownlint does, so a BOM-prefixed file's first line is markdown in both.

The adapter is checked against markdownlint-cli2 0.24 (markdownlint 0.42).

### Configure it

Both hosts take markdownlint's own configuration object as `config` (default `{ default: true }`): rule names, aliases and tags as keys, `default`, a rule's settings in its object, and `enabled` and `severity` (`"error"` or `"warning"`) inside it. `MarkdownLint` resolves it as markdownlint does, through `LintConfig`, and honours inline `<!-- markdownlint-disable -->`-style comments through `InlineDirectives` unless `noInlineConfig` is set. A rule reads its own settings from `context.config`, and each finding carries its rule's `severity`:

```ts
const findings = MarkdownLint.lint(source, [NoH1], {
  config: { default: false, "no-h1": { severity: "warning" } },
});
```

Under markdownlint the adapter leaves all of this to markdownlint, which hands the rule its settings itself.

### Built-in rules

`@effected/markdown/LintRules` ports markdownlint's built-in rules over kit trees, one named export per rule, each held finding for finding to markdownlint 0.42 by a differential test over markdownlint's own fixture corpus. Import only the rules you run, from this subpath: esbuild keeps every rule when one is named through the root. The module also exports `all`, every port in markdownlint's order, and `uncovered`, the names of the built-in rules not ported (currently none):

```ts
import { all, MD022, MD041, uncovered } from "@effected/markdown/LintRules";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";

MarkdownLint.lint(source, [MD022, MD041]);
const everything = MarkdownLint.lint(source, all);
if (uncovered.length > 0) console.log(`not checked: ${uncovered.join(", ")}`);
```

`MarkdownLint.applyFixes(source, findings)` applies the findings' fixes the way `markdownlint-cli2 --fix` does, including its line-ending normalization. Like markdownlint, it does not check what a fix does to the document, and a few of markdownlint's own fixes lose content: `MD010` turns the tab of a tab-indented code block into one space, which makes the code a paragraph.

`MarkdownLint.fixReport(source, findings)` applies the same fixes, parses the result again and withholds each fix that would lose content:

```ts
import { MD010 } from "@effected/markdown/LintRules";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";

const source = "a\tb\n\n\tcode();\n";
const { text, withheld } = MarkdownLint.fixReport(source, MarkdownLint.lint(source, [MD010]));
// text: "a b\n\n\tcode();\n"
console.log(withheld.map(({ diagnostic, reason }) => [diagnostic.ruleNames[0], diagnostic.lineNumber, reason]));
// [ [ "MD010", 3, "content-change" ] ]
```

It keeps the front matter, every word in order and the kind of text it is in (prose, inline code, code block, HTML), and every link and image destination. Structure, punctuation, white space and letter case are not compared, because rules change them on purpose. A custom rule whose fix changes words is therefore withheld: apply it with `applyFixes`. Pass `dialect` and `frontmatter` as you passed them to `lint`.

A custom rule's fix that reaches outside the source is never applied: `applyFixes` ignores it, and `fixReport` lists it in `withheld` as `"content-change"`.

### Read config files

`@effected/markdown/MarkdownlintConfigFile` reads markdownlint's own config files (`.markdownlint.jsonc`, `.json`, `.yaml`, `.yml`) and their `extends` chains. `MarkdownlintConfigFile.load` finds the config that applies to a markdown file the way markdownlint-cli2 does: the nearest directory with one decides, up to `root`. It needs `FileSystem` and `Path` from your platform layer, and fails with a `MarkdownlintConfigError` carrying a `reason` and the offending `path`. It parses with `@effected/jsonc` and `@effected/yaml`, so install both beside this package:

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { all } from "@effected/markdown/LintRules";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";
import * as MarkdownlintConfigFile from "@effected/markdown/MarkdownlintConfigFile";
import { Effect, FileSystem } from "effect";

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const resolved = yield* MarkdownlintConfigFile.load("docs/guide.md", { root: process.cwd() });
  // resolved.config: the configuration object; resolved.files: where it came from;
  // resolved.skipped: config files found but not read (JavaScript configs, .markdownlint-cli2.*)
  const source = yield* fs.readFileString("docs/guide.md");
  return MarkdownLint.lint(source, all, { config: resolved.config });
});

Effect.runPromise(program.pipe(Effect.provide(NodeServices.layer)));
```

markdownlint-cli2's own options files (`.markdownlint-cli2.*`) and JavaScript configs are not read: move a cli2 file's `config` block into a `.markdownlint.jsonc`. Its globs, `overrides`, `customRules` and formatters belong to the tool running the lint.

### Positions

`PositionMapping` is the one place an offset becomes a markdownlint coordinate:

- A finding's line is its anchor's start line: a setext heading reports on its text line, a multi-line node on its first line.
- A `range` lies on the finding's own line, as markdownlint requires: a span is cut to that line, and the range is absent when nothing of the span is on it, because markdownlint rejects a range of length 0 or one measured on another line (and then fails the lint of the whole file).
- A fix maps to `fixInfo` when it stays within one line, or deletes exactly one whole line (`deleteCount: -1`). Any other fix has no `fixInfo` but keeps its kit `edit`.
- Columns count UTF-16 code units, as markdownlint's string indexes do. `\n`, `\r\n` and a bare `\r` end a line, as they do for markdownlint.

### Lint modules

Each name below is a module of its own subpath, `@effected/markdown/<Module>`, and each but `MarkdownlintConfigFile` is a namespace of the package root. The names in it are written through it, `LintDiagnostic.FixInfo`:

- `LintRule` — `LintRule`, a rule: `names`, `description`, `tags`, optional `information`, and `check`. `name` is its first name. `Check` is the type of its `check`.
- `LintContext` — types alone: `LintContext`, what a check reads; `Report`, what it reports through `context.diagnostic`; and `Frontmatter`.
- `LintDiagnostic` — `LintDiagnostic`, one finding in markdownlint's `onError` fields, with `FixInfo` and `Range`.
- `PositionMapping` — `fromSource(source)` and `fromDocument(document)` build a `PositionMapping`, which maps offsets to `lineNumber`, `column`, `range` and `fixInfo`, and lines to offsets with `lineStart(lineNumber)`. `makeEdit(edit)` gives an `EditLike` as a `MarkdownEdit`: the instance itself, or one built from a plain literal.
- `MarkdownLint` — `lint`, `lintDocument`, `lintEffect`, `applyFixes` and `fixReport`, the programmatic host, with `Options` (`name`, `dialect`, `frontmatter`, `config`, `noInlineConfig`), `LintDocumentOptions` and `FixReportOptions`.
- `LintConfig` — `LintConfig`, markdownlint's configuration object; `resolve(config, rules)` to its `Effective` state per rule, with each rule's `Severity`; `merge`; and `ruleKey(rule)`, the key of a rule's entries in it.
- `InlineDirectives` — `resolve`, markdownlint's inline comments to the rules on for each line.
- `MarkdownlintAdapter` — `fromRule` and `fromRules`, to markdownlint custom rules, with `Options` and the structural markdownlint types (`Rule`, `RuleParams`, `OnError`, `ErrorInfo`, `FixInfo`).
- `LintRules` — the ported built-in rules, `MD001` … `MD060`, with `all` and `uncovered`. It is the one lint module that reaches a rule.
- `MarkdownlintConfigFile` — `read` and `load`, with `MarkdownlintConfigError` and `Resolved`. The root does not list it.

## Features

- `Markdown` — `parse`/`stringify` as `Effect`s with typed `MarkdownParseError`/`MarkdownStringifyError` channels, the pure `parseResult`/`stringifyResult` twins for synchronous callers, and the `Markdown.FromString` two-way codec.
- `MarkdownStringify` — the same serializer with nothing of the parser behind it, for a bundle that only emits markdown.
- `Markdown.parsePhrasing`/`parsePhrasingResult` — parse a prose fragment as a single paragraph's inline content, without a full document parse and a paragraph splice: blank lines stay inline, references never form (no reference context), and positions are correct relative to the input string.
- `MarkdownOutline` — the heading tree with a summary of each section's own content, a `shape` comparable with `Equal.equals` across prose edits, and `insertSectionResult` for a missing section.
- `MarkdownProse` — the document as plain-text paragraphs and English sentences, each with its source range, `words()`, and `sourceRange` / `toSource` / `isVerbatim` for a match inside one.
- `MarkdownDocument` — source, tree, diagnostics and the link-definition index, plus the derived `headings`, `headingSlugs`, `sections` and `links` accessors, the `firstSection`/`sectionByHeading` finders over a `MarkdownDocument.Section` (heading, depth, range, body), the `find`/`findAll` tree queries over type-narrowed selectors, `unresolvedFootnoteReferences` for `[^label]` markers with no definition, and the `frontmatter` capture with `hasFrontmatterBlock` and `frontmatterFence` to tell an absent block from an uncaptured or unclosed one.
- The mdast-shaped node classes — the CommonMark types plus GFM's `delete`, `table`, `tableRow`, `tableCell`, `footnoteDefinition`, `footnoteReference` and task-list `checked`, each carrying unist positions with byte offsets and this package's fidelity fields. `position` defaults to the zero-width synthetic sentinel, so a replacement fragment constructs in one line — `Text.make({ value: "shipped" })`.
- The MDX node vocabulary — `MdxJsxFlowElement`/`MdxJsxTextElement` with their attribute carriers, `MdxFlowExpression`/`MdxTextExpression` and `MdxjsEsm`, shaped to the `mdast-util-mdx` contracts for construction and serialization (the parser reads no MDX syntax).
- `FrontmatterSource` — string-level frontmatter `split`/`join` over the same closed fence grammar, byte-exact boundaries and value offsets, a `FrontmatterSource.FenceState` that tells an unclosed fence from none, no parsing of value or body; for bodies the CommonMark engine should not touch.
- `MarkdownEdit` / `MarkdownEdit.Range` (with `applyAll`) — the non-mutating text-edit vocabulary, field-identical to `@effected/jsonc`'s, `@effected/yaml`'s and `@effected/toml`'s.
- `MarkdownFormat` — `format`/`formatToString` compute conservative marker-normalization edits; `modify`/`modifyToString` replace a node by identity through the canonical stringifier.
- `MarkdownVisitor` — walk a parsed tree as `Enter`/`Exit` events with child-index paths and depth: synchronously as a lazy `Iterable` (`walk`), as a `Stream` (`visit`), or through `enter`/`exit` callbacks with `SKIP`/`EXIT` signals, ancestors and type-narrowed selectors (`traverse`).
- `Mdast` — `toMdast` projects to plain mdast JSON; `decode`/`decodeResult` admit a foreign mdast tree with validation.
- `MarkdownFrontmatter.decodeWith` plus the `YamlFrontmatter`, `TomlFrontmatter` and `JsonFrontmatter` codecs, each from its own subpath — typed frontmatter decoding over optional per-format peers, with four separately catchable failure modes and a `MarkdownFrontmatter.MissingReason` on the absent one.
- `SchemaResolver` — classify a frontmatter `$schema` declaration into `ByUrl`/`ByPath`/`Inline`/`ByName` and resolve names against a registry, with no IO and no dependencies.
- `LintRule`, `LintRules`, `MarkdownLint`, `MarkdownlintAdapter` and `MarkdownlintConfigFile` — markdownlint-compatible rules, all 53 built-ins, and the two hosts that run them; see [Linting](#linting).
- `MarkdownDiagnostic` — the structured diagnostic (`code`, `message`, `offset`, `length`, `line`, `character`) every typed error carries, shaped identically to the sibling packages'.

## Conformance

All 652 CommonMark 0.31.2 spec examples run with an empty skip map, and the whole corpus runs again under both dialects with an explicitly asserted divergence list. The GFM extension corpora from cmark-gfm — the spec extension sections and `extensions.txt`, the only official footnote corpus — run complete, as does the 27-fixture `mdast-util-from-markdown` corpus, which asserts AST **and** position equality through the `Mdast` projection rather than just matching rendered output.

Two independent checks back that up. A differential property suite cross-checks the parser against the `commonmark` npm package across the corpus plus tens of thousands of generated documents, and cmark's pathological suite pins the linear-time guarantee with calibrated budgets — markdown's DoS vector is quadratic emphasis and link blowup, and the delimiter-stack algorithm is what defeats it. Recursive surfaces carry a 256-deep nesting cap, so a nesting bomb fails through the typed error channel instead of overflowing the stack. Every oracle and corpus is devDependency-only; none reaches your runtime.

## License

[MIT](LICENSE)
