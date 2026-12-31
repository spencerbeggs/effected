---
type: Module
title: "@effected/markdown"
description: CommonMark 0.31.2 + GFM as pure Effect Schema classes; parse, edit, format, modify, transform and project markdown documents.
status: stable
x-okfit-kind: package
resource: ../../packages/markdown
x-okfit-layer: L1
tags:
  - architecture
sources:
  - id: transform-src
    resource: ../../packages/markdown/src/MarkdownTransform.ts
  - id: section-bounds
    resource: ../../packages/markdown/src/internal/sectionBounds.ts
  - id: stringify-functions
    resource: ../../packages/markdown/src/Markdown.ts
  - id: stringify-blocks
    resource: ../../packages/markdown/src/internal/stringify.ts
  - id: mdast-totext
    resource: ../../packages/markdown/src/Mdast.ts
  - id: transform-tests
    resource: ../../packages/markdown/__test__/transform.test.ts
  - id: totext-tests
    resource: ../../packages/markdown/__test__/mdast-to-text.test.ts
  - id: stringify-node-tests
    resource: ../../packages/markdown/__test__/stringify-node.test.ts
  - id: issue-485
    resource: https://github.com/spencerbeggs/effected/issues/485
  - id: systems-804
    resource: https://github.com/savvy-web/systems/issues/804
  - id: issue-1029
    resource: https://github.com/spencerbeggs/effected/issues/1029
  - id: issue-1030
    resource: https://github.com/spencerbeggs/effected/issues/1030
  - id: stringify-module
    resource: ../../packages/markdown/src/MarkdownStringify.ts
  - id: stringify-module-tests
    resource: ../../packages/markdown/__test__/stringify-module.test.ts
  - id: footnote-unresolved-tests
    resource: ../../packages/markdown/__test__/footnote-unresolved.test.ts
  - id: frontmatter-fence-tests
    resource: ../../packages/markdown/__test__/frontmatter-fence.test.ts
  - id: issue-1218
    resource: https://github.com/spencerbeggs/effected/issues/1218
  - id: issue-1187
    resource: https://github.com/spencerbeggs/effected/issues/1187
  - id: issue-1189
    resource: https://github.com/spencerbeggs/effected/issues/1189
  - id: visitor-traverse-tests
    resource: ../../packages/markdown/__test__/visitor-traverse.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T20:19:27Z
x-okfit-integrity:
  generated:
    body: 9c10e48b8d718448
---

# `@effected/markdown`

`@effected/markdown` is CommonMark 0.31.2 plus GFM expressed as pure Effect
Schema classes: parse into mdast-shaped nodes carrying UTF-16 code-unit offsets, compute
offset-splice edits, format, modify by node, rewrite trees with typed
transforms, project to and from plain mdast,
walk the tree synchronously, as a `Stream` or through skip-aware callbacks, and read and write frontmatter through
free-standing codecs. It also carries the MDX node vocabulary (construction
and serialization only), a phrasing-level parse entry point, and a
string-level frontmatter split/join, and a parser-free module
(`MarkdownStringify`) for bundles that only emit markdown. It carries the full-parity
ambition of its format siblings — parse, edit, format and a shared surface
contract, not a read-only projection — and is second in size only to
`@effected/yaml` at roughly 18,000 lines of `src` across 18 public modules
plus the `src/internal/` engine.

Markdown→HTML and HTML→markdown conversion are permanently out of scope as
product features; HTML exists only as test-harness machinery for the
CommonMark conformance corpus (`packages/markdown/__test__/e2e/support/htmlWriter.ts`).

## Dependency posture

No IO; the engine is owned entirely in `src/internal/`. The
runtime dependencies are [`@effected/source`](source.md) and
[`@effected/telemetry`](telemetry.md), which itself depends only on `effect`,
both regular `workspace:^` dependencies: pure and carrying no
shared-instance contract, so the [peer
discipline](../conventions/peer-dependency-discipline.md) asks for no peer.
`peerDependencies` is `effect` plus
**optional** kit peers on `@effected/yaml`, `@effected/toml` and
`@effected/jsonc` (via `peerDependenciesMeta`), consumed only by the
respective frontmatter codec modules — `YamlFrontmatter`, `TomlFrontmatter` and
`JsonFrontmatter` — each imported by its own subpath and never listed in
`src/index.ts`. That is the shape of
[`@effected/config-file`'s codecs](../decisions/codecs-are-free-standing-named-exports.md),
for the same reason: a root re-export of a codec made `import
"@effected/markdown"` die with `ERR_MODULE_NOT_FOUND` wherever its optional
peer was not installed. `__test__/subpaths.test.ts` walks the built module
graph, so the package is in the pre-test build's `READS_OWN_BUILD` list. The
codecs take the `MarkdownFrontmatter.Codec` interface as a type, and the
same test pins that their declarations name that one declaration.
`__test__/integration/built-package.int.test.ts` imports every built module in a
consumer with no peer, and each codec with its own peer alone. `"sideEffects": false`.

The HTML5 named character references ship as a committed TypeScript map
generated from the WHATWG HTML standard's entity document
(`https://html.spec.whatwg.org/entities.json`) by
`packages/markdown/__test__/tools/generate-entities.ts` — hand-run, never in
CI or the test suite, and the only thing that fetches — so nothing at runtime
carries a dependency for a table of roughly two thousand entries, which is
what keeps the zero-external-runtime-dependency claim true. Only
semicolon-terminated entity names are kept, since CommonMark's entity grammar
requires the semicolon. The generator used to flatten the `entities` npm
package's packed binary trie instead, with `entities` as an exact-pinned
devDependency; that trie is a private structure that re-encoded in the 8.1.0
minor and broke the walker, so the generator was moved to the spec document
`entities` itself builds from (2026-09-13) and the devDependency dropped. The
acceptance test for any regeneration is entry-for-entry data equality
between the old and new maps; the generated file stamps the fetch date.

## Engine: a hardened commonmark.js port, modularized like micromark

The engine is a vendored, hardened port of commonmark.js — the reference
parser maintained by the CommonMark spec author — implementing the spec
appendix's two-phase strategy: a block pass with lazy continuation, then an
inline pass with the delimiter stack. The port is restructured as
construct-per-module under `src/internal/`, with dialect-keyed registries (a
block-starts table and an inline-trigger table per dialect) — micromark's
decomposition without its continuation-passing-style machinery. Wrapping
mdast/remark as runtime dependencies was rejected as violating the kit's
external-dependency rule; porting micromark directly was rejected as several
times the effort for an extension ecosystem that would not plug into an
Effect port anyway; and parser combinators cannot express lazy continuation
or the emphasis delimiter algorithm, because CommonMark deliberately has no
formal grammar.

Two implementation choices are load-bearing rather than incidental: the
inline pass builds a mutable linked list of tokens and materializes the
immutable node Schema classes only once that list is final (an array form
would reintroduce the quadratic behavior the delimiter stack exists to
prevent), and the frontmatter block, when capture is enabled, is captured raw
at the top of the block pass and never enters the inline pass.

## mdast-shaped nodes

Node Schema classes use mdast's exact node type names and field shapes — the
CommonMark types, the GFM additions and the frontmatter node
(`packages/markdown/src/internal/node.ts`, exported by `MarkdownNode`). Positions are unist positions with
line/column and UTF-16 code-unit offsets. Fidelity fields — bullet character, fence
character and info string, ATX vs setext heading style, delimiter runs,
spacing — ride alongside the mdast shape; the `Mdast` module projects to
plain spec-valid mdast JSON by stripping them. The one exception is `Text`'s
`escapeStyle`: an instruction to the emitter rather than a record of source
spelling, it is admitted by `Mdast.decode` and projected back out by
`Mdast.toMdast` when set, so a consumer building plain mdast can carry it in.

Node discriminators use `Schema.Class` with an explicit tag field named
`type`, never `Schema.TaggedClass` — `TaggedClass` hardwires the `_tag` key,
which is unusable for a foreign contract that requires exactly `type`. This
is scoped to the foreign mdast contract: the package's own unions, such as
the `$schema` declaration union in the [frontmatter
interface](../interfaces/markdown-frontmatter.md), do use `TaggedClass`.
Optionality follows mdast's own readme rather than a summary of it: fields
the spec types as optional booleans are `optionalKey`, with absence meaning
unknown rather than false.

Three deltas from commonmark.js were decided up front, not discovered
mid-port: mdast type names replace commonmark.js's own names; UTF-16
code-unit offsets are tracked everywhere (commonmark.js has only line/column source
positions, and offsets also power the edit layer); and definition nodes are
kept in the tree with reference nodes emitted unresolved, per mdast
semantics, where commonmark.js deletes definitions and resolves references
eagerly — wrong for an editing library. The port also retains the
concrete-syntax markers mdast drops. Reference *formation* still follows the
CommonMark spec exactly: a link or image label with no matching definition
stays literal text, never a reference node — the delta is only the emitted
node shape, not the formation rule.

An image keeps mdast's shape: no children, its bracket content flattened to
the `alt` string. The inline pass still builds that content as nodes, and
keeps it off the tree as the image's *description*, which
`MarkdownDocument.imageDescription(image)` returns as positioned phrasing
nodes (`Option.none()` for a node the parse did not produce). It is a side
table keyed by node identity (`src/internal/imageDescriptions.ts`), like the
document's line index, so a node rebuilt by `make`, a transform or a decode
has none. It materializes on the first lookup and from a nesting depth of its
own: parse-time cost and the set of inputs the parse accepts are unchanged,
and a description nesting past the hardening cap reads as none. A nested
image is a leaf of its holder's description, so a chain of nested images
reads one level at a time. `@effected/markdown-lint` reads it so each level
of a nested chain re-parses only its own characters (#1416).

## Dialects: a closed set, no public extension API

See [the closed-dialect-set decision](../decisions/markdown-dialects-closed-set.md)
for the full rationale. In brief: a dialect option defaults to GFM at the
public parse functions (`Markdown.parse*`), plus a frontmatter toggle; the engine's
`parseBlocks` substrate defaults to `commonmark`, which is not an
inconsistency — the substrate default is the registry-composition base the
conformance harnesses and the differential oracle drive directly. GFM means tables, strikethrough, autolink literals,
task-list items and tagfilter, plus footnotes — a cmark-gfm/GitHub extension
rather than GFM spec text, included as table stakes. Footnote handling and
image-vs-footnote-marker disambiguation are expressed as parameterized
construct factories swapped into the GFM table, seams inside base constructs
rather than registry entries, matching how cmark-gfm itself expresses them;
the CommonMark dialect takes the no-seam defaults and stays byte-for-byte
unchanged. Autolink literals split by offset fidelity: scheme and `www`
literals are inline constructs over raw source so offsets stay true, while
email literals run as a postprocess after the delimiter stack is spent.

## Phrasing-level parse

`Markdown.parsePhrasingResult`/`Markdown.parsePhrasing`
(`packages/markdown/src/internal/phrasing.ts`) parse a text fragment as one
paragraph's inline content without running the block pass at all, for a
caller holding already-markdown prose (a link-carrying sentence, a backtick
span) who wants its phrasing nodes without a full document parse and a
paragraph splice. The fragment is prepared exactly the way the block pass
prepares one paragraph, then handed to the inline pass with full source
provenance, so node positions are correct relative to the input string. Two
consequences follow from the single-paragraph contract: blank lines do not
break blocks (a `\n\n` stays literal newlines inside text content, since
nothing at this level can open a heading, list or code block), and no
reference context exists, so a bracketed link label, image label, or
footnote label stays literal text. Failure is rare by construction: only a hardening-guard trip fails, on
`Markdown.parseResult`'s own terms. `parsePhrasingResult` is the `Result`
primitive under the kit's [sync-primitive
policy](../conventions/sync-primitive-policy.md); `parsePhrasing` is its
`Effect.fn`-spanned `Effect` twin.

## Editing: offset-splice, not a lossless CST

See [the offset-splice decision](../decisions/markdown-editing-is-offset-splice.md).
In brief: the edit model is an offset/length/content edit plus an apply-all,
structurally identical to the `jsonc`, `yaml` and `toml` edit vocabularies —
the binding cross-package parity contract, per the [format-package
convention](../conventions/format-package-convention.md). Surgical edits are
computed as offset-splices over the original source; the canonical
stringifier serves synthesized trees. Apply-all adopts `toml`'s
posture of rejecting overlapping edits and edits outside the text, and range filtering adopts `toml`'s
owning-node-intersection posture — the range-filter posture is the one place
the four format packages still document three different filters, and
`markdown` follows `toml`'s.

Canonical stringify serializes fidelity-first with a recorded canonical-form
table (on `Markdown.stringifyResult`'s TSDoc, mirrored in
`packages/markdown/README.md` and asserted row-by-row by
`packages/markdown/__test__/stringify.test.ts`'s "documented canonical form"
suite). That table is a published stability commitment — changing a row is
a breaking change, per [the canonical-form
convention](../conventions/markdown-canonical-form-is-a-published-commitment.md) — and its escaping is an always-escape set (backslash, backtick, `*`,
`[`, `]`, `<`, `~`, `|`) plus line-start and raw-source-autolink defenses,
with the corpus-wide re-parse equivalence property as the authority. Four
characters — `_`, `&`, `>` and `#` — escape only where CommonMark could
actually bind them, so `parse ∘ stringify` is the identity on ordinary prose
such as `snake_case`, `R&D` and `a > b`, which a downstream page emitter
would otherwise unescape by hand. `*` stays in the always-escape set on
purpose, because an intraword `*` can open emphasis.
Text survives a round trip at its edges and line ends because the escaper is told what a run meets there (`internal/stringify.ts`, `TextEdges`). A carriage return is always `&#13;`, in every container: the parser ends a line at a bare `\r` and normalizes every line ending to `\n`, so no raw spelling keeps the value. A newline after a space, or one that ends a run at a block's end or before a spaces hard break, is `&#10;`. The space or tab the parser strips at a block's end, at the start of an ATX heading's content and of a table cell is a numeric reference at that one edge character. The newline takes the reference rather than the space taking `&#x20;`, the form mdast-util-to-markdown uses, because a soft break strips the spaces before it and, in a commonmark.js-faithful parser, a decoded reference is stripped with them (`parseNewline`). Only trees that did not round-trip before change bytes. The edge whitespace the parser trims that is not a space or tab is [the remaining gap](../limitations/markdown-edge-whitespace-roundtrip.md). The MDX presence-keyed
`{` escape is documented separately in the [MDX
interface](../interfaces/markdown-mdx.md).

The one stringify option is `canonical: true` (on `stringify` and `stringifyResult`), which ignores fidelity fields. It is defined as `stringify(MarkdownTransform.canonicalize(tree))`, and both read the single fidelity-field table in `src/internal/fidelity.ts`, so the option and the transform cannot drift. `Text.escapeStyle` is an emitter instruction, not a fidelity field, and survives.

### Serialization without the parser: `MarkdownStringify`

Serialization lives in `packages/markdown/src/MarkdownStringify.ts`:
`stringify`, `stringifyResult`, `MarkdownStringifyError` and `Options`.
`Markdown.stringify` and `Markdown.stringifyResult` call them, and the span name
is `effected.markdown.Markdown.stringify` whichever is called[^stringify-module]. The
module exists for bundle size: silk-app's Worker only emits markdown and could not
afford the block and inline passes[^issue-1218]. It is the package's parser-free
import, beside `MarkdownNode` for the node classes a tree is built from.

The module graph of the two is load-bearing: it must never reach `Markdown.ts`,
`MarkdownDocument.ts`, the block or inline passes, or `internal/entityMap.ts`.
The stringifier needs the entity *grammar* (to escape text that would read
as a character reference) but not the entity table, so the grammar is the
`internal/grammar.ts` leaf. A structural test walks the runtime imports from both
source modules (type-only imports dropped, since they are erased) and pins the
exclusion, with a positive control on the index and a mutation control on the
walker[^stringify-module-tests]. The built-package test holds the same over the
build, and the bundle budgets hold it over a consumer: `MarkdownStringify.stringify`
costs about 14.7 KB minified with `effect` external, against about 100 KB for
`Markdown.parse`, and its bundle holds no string of the parser or of the entity
table. A consumer of `Markdown.stringifyResult` gets the same small bundle under
rolldown, and under esbuild from `@effected/markdown/Markdown` but not from the
root, where esbuild keeps every member of a namespace.

`Markdown.stringify` and `Markdown.stringifyResult` accept `Root |
FlowContent`. A lone flow node serializes as the one-block list `[node]`
through the same internal path a root's children take
(`stringifyBlocks`), so its output is byte-identical to a one-child root's:
the same canonical choices and the same trailing newline, with no wrapper
node built and so nothing that can fail a schema
constructor[^stringify-functions][^stringify-blocks]. `Frontmatter` and
`MdxjsEsm` are not admitted alone, since each means something only at a
document's root; a caller wraps them in a `Root`. The single-node suite pins
the equivalence[^stringify-node-tests].

A `Text` node carrying `escapeStyle: "literal"` opts out of that escaping:
the caller vouches the value is already safe markdown, and the emitter
drops every escape aimed at the inline phase while keeping every escape
that defends the block phase — the structure settled before inlines are
parsed. Kept: a table cell's unescaped `|` (with an escape pair treated as
atomic, as the cell splitter treats it), a value-final `\` doubled in any
container when more content follows it, newlines in single-line containers, the heading
closing-sequence `#`, blank-line and leading-whitespace defenses, line-start
block openers (only a line start that can actually open a block: a list
marker or `#` run followed by whitespace or the line end, `>`, a fence, a
thematic-break or setext run, a frontmatter fence, a delimiter-row-shaped
dash line, and conservatively any `<`, `[`, `|` or `:`; `~0.2.1` and
`1.0.0` stay as written), and MDX's `{`/`<`. A literal value that parses as markdown does not
round-trip, and that is the caller's promise to keep. The parser never sets
the field, the literal path is a separate emitter function so canonical
bytes cannot drift, and `packages/markdown/__test__/stringify-literal.test.ts`
pins both the kept set and the unchanged canonical bytes.

One default is worth naming because it surprised a real consumer: **a
language-less code node with no explicit fence character stringifies as an
indented block.** That is correct and canonical, and the TSDoc states it
outright rather than leaving it to be discovered — see
[languageless-code-node-indents](../gotchas/languageless-code-node-indents.md).

Both editing operations of `MarkdownFormat` hold one rule: the edited text
parses to the blocks the document had, the rewritten one apart, in the
document's own dialect. A block's own text does not decide that, because
markdown gives a line its meaning from the lines around it: a paragraph takes
in the setext text under it, a list takes in indented code, `- ***` is a list
and `- ---` a break.

`MarkdownFormat.format` normalizes markers only. It stays linear, so it does
not parse the document again: each marker has its hazards written out as a
check on the lines and siblings beside it, while a converted heading and a
paragraph's emphasis are read again on their own
(`internal/emphasisMarkers.ts`). A heading made setext directly under a
paragraph, list, quote, footnote or table gets a blank line in front, one made
atx under a link definition is written at its container's indentation, and
every other hazard leaves the marker as it is written. Zero edits on canonical text and
format idempotence are pinned
by tests. `codeBlockStyle` — converting between fenced and indented code — is
a separate, opt-in formatting option; the fence character itself is never
converted and never becomes a knob, because it is a fidelity field recording
what the source said, and a formatting option silently repurposing a
fidelity field is how a formatter starts lying about the document it read.
Both conversion directions skip on hazard rather than converting cleverly:
the indented direction applies only to root-level, flush-left,
language-less blocks, and skips a block that would lazily continue a
preceding paragraph, be absorbed by a preceding list or footnote definition,
merge with an adjacent code block across the blank line, or has no indented
spelling at all.

`MarkdownFormat.modify` is strict with no raw markdown: replacements are node
fragments or literal strings rendered through the canonical stringifier. It is
one edit, so it asks the parser: `internal/blockFrame.ts` tries the
replacement in the target's place, then with other indentation, with a blank
line above or below, and in its other spellings (another bullet or delimiter,
another break character, a fence for indented code). It parses the result of
each, a bounded number of times, and keeps the first in which every other
block has its place, its fields and the text the inline pass reads, and the
text of the replacement reads as it does alone. What it parses is a window: from the root
block above the target, or further up to one behind a blank line, to the first
line of a root block below that is safe: nothing above can reach into it, and it
is the same whole line in the edited text, its indentation included. Behind such
a line the parser is in the state it was in before, so the rest of the document
reads as before. The edited text has to show it, because an edit that takes a
line ending leaves the indentation in front of it on the line below, and the
column a block starts in decides what its later lines are. An inline target
that ends its line is replaced up to where the parser's segments say the next
line's own text starts, because a quote marker or indentation in the middle of a
line is text. With `frontmatter` on and none in the document the window is the whole
document, because an open fence can pair with any line. It judges in the parse
options `internal/documentDialect.ts` recorded; a document that came from no
parse is judged in both dialects, and one of them has to fit. The rule for what
it refuses is stated in one place, its TSDoc, and `detail` names the block the
plain writing would change. Removing a block may tighten the item that held it:
an item is loose only by a blank line between two of its blocks, so no text
keeps one loose with a single block. Inline code or raw HTML that holds `\|` is
refused in a table cell and directly above a table, because the table takes the
backslash; in a cell, a pipe behind an even number of them can be written.
Four things it does not judge, all in its TSDoc: whether a block replacement's
own text reads as the node that was given (a paragraph that starts with a `<div>`
is written and is an HTML block), what a removed or added definition does to
`[label]` elsewhere, markers beside a replaced phrasing node in the same paragraph, and two edits applied
together. `format.property.test.ts` holds both operations to the rule over the
corpora, every pair of its short blocks and random joins, and holds a refusal
of a block to its own search: it writes the replacement in every plausible way
and fails when one of them is right. It also compares every answer with the one
the whole document gives, through `planReplacement` of `internal/replacement.ts`,
which takes the choice between the two. Nothing else asks for the whole
document. `format.hostile.test.ts` holds their
growth. The targets refused for their kind are in the [frontmatter-refusal
limitation](../limitations/markdown-modify-refuses-frontmatter.md).

## Positions

Every position the package computes comes from ONE `@effected/source`
`LineIndex` per parse, with its default `"lsp"` line breaks: `\n`, `\r\n`
and a bare `\r` — the same three the preprocessor splits on, which a test
over every string of up to five characters pins line start for line start
(`__test__/hardening.test.ts`, "splits lines exactly where the preprocessor
does"). The index's one extra line is the phantom empty line after a trailing
terminator, where the root's end point sits. The old one-based
`internal/lineIndex.ts` is gone.

- **`MarkdownDiagnostic`** is `positionAt(offset)`: zero-based, UTF-16 code
  units, an offset at the `\n` of a `\r\n` reading as the end of its line
  (the hand-rolled loop answered `character: -1` on the next line there).
  `fromRaw(source | SourceIndex, raw)` accepts a prebuilt index, typed as the
  structural `SourceIndex` so an index from another installed copy of
  `@effected/source` is accepted; the parse
  reuses its own. It satisfies `SourceDiagnostic<MarkdownDiagnostic.ParseErrorCode>`.
- **A node's unist `Point`** (`internal/point.ts`, `pointAt`) is
  `line = lineAt(offset) + 1`, `column = offset - lineStart(line) + 1`. That
  is `positionAt` plus one everywhere except the `\n` of a `\r\n`, which
  a Point counts as one column past the `\r` (as `vfile-location` does) and
  `positionAt` reads as the end of its line. The `positionAt + 1` mapping was
  ruled first and rejected on evidence: node positions DO end there (an
  empty list item before a CRLF, `"*\r\na"`, ends at offset 2, line 1,
  column 3), and the differential showed 130 strings of up to five
  characters whose trees would have moved.
- **`MarkdownDocument.MarkdownDocument.lineIndex`** ([#1126](https://github.com/spencerbeggs/effected/issues/1126))
  returns the index over `source`, declared as `SourceIndex` rather than
  the nominal `LineIndex` class: the parse's own for a parsed document,
  built once on first access for one constructed with `make`, kept in a
  module `WeakMap` so it is no part of the schema, equality or encoding. The
  package re-exports nothing of `@effected/source`: a consumer with no
  document imports `@effected/source/LineIndex`, and `LineIndex.make(text)`
  gives the same answers.

Adoption changed output in one class: a `MarkdownDiagnostic` at the `\n` of
a `\r\n`. A differential of the pre-adoption build against the new one —
every string of up to five characters from `{a, \n, \r, U+2028, U+2029,
U+1F600}` and from a markdown-shaped alphabet, both dialects, the document
form with frontmatter capture and the phrasing parse — found every tree
byte-identical.

## Error posture: parse is near-total

CommonMark has no syntax errors — every string is a valid document. The
parse error channel carries only hardening-guard failures, such as depth caps
and expansion budgets, never "malformed markdown". Diagnostics carry
warnings; strict or failing validation lives at the schema layer rather than
the parser. This diverges from the format siblings for a spec reason, not a
design one, and the diagnostics array does the recoverable-parse work those
packages put on their error channel.

## Module layout

The package has [the module shape](../conventions/module-shape.md):
`src/index.ts` is one `export * as X` line for each of fifteen modules, and the
manifest publishes every module at its own subpath and closes `./internal/*`.

- `Markdown.ts` — text to a node tree and back: `parse`, `parsePhrasing`,
  `stringify`, their `Result` twins and the string codecs, with the parse options
  and the parse error.
- `MarkdownDocument.ts` — the parsed document with its source, its navigation
  accessors and finders, `slug` and `plainText`.
- `MarkdownNode.ts` — the node classes, their unions, the fidelity
  vocabularies, the `Type` / `OfType` selector vocabulary and
  `syntheticPosition`.
- `MarkdownStringify.ts` — the parser-free serializer.
- `MarkdownEdit.ts`, `MarkdownFormat.ts` — the edit vocabulary with `applyAll`, and
  `format` / `modify`.
- `MarkdownTransform.ts`, `MarkdownVisitor.ts`, `Mdast.ts` — tree rewrites, tree
  walks and the plain-mdast projection.
- `MarkdownOutline.ts`, `MarkdownProse.ts` — two readings of a parsed document,
  each made by its module's `fromDocument`.
- `MarkdownDiagnostic.ts` — the diagnostic, its code union and `fromRaw`.
- `MarkdownFrontmatter.ts`, `SchemaResolver.ts`, `FrontmatterSource.ts` — typed
  frontmatter over a codec, the `$schema` resolver seam, and the string-level
  split. `SchemaResolver.ts` is its own module so a consumer who never resolves
  declarations never loads the resolution machinery.
- `YamlFrontmatter.ts`, `TomlFrontmatter.ts`, `JsonFrontmatter.ts` — one codec each.
  They are subpath-only: the index leaves them out because each needs an
  optional peer.
- Three files of public declarations under `internal/`, which a module re-exports
  by name because the engine or a sibling builds them: `node.ts` (every node class
  in one file, which breaks the recursive-AST cycle through `Schema.suspend`),
  `markdownDiagnostic.ts` and `parsePass.ts` (the parse options, the parse error
  and the one place raw carriers of a parse become typed).

The node classes, `MarkdownDocument`, `MarkdownEdit`, `MarkdownDiagnostic`,
`MarkdownOutline`, `MarkdownProse` and the errors keep their names. Every other class drops
its prefix and keeps the schema identifier it had with it, such as
`MarkdownParseOptions` for `Markdown.ParseOptions` and
`MarkdownFormattingOptions` for `MarkdownFormat.FormatOptions`, which
`surface.test.ts` pins.

Each codec's `decodeResult` and
`encodeResult` are its synchronous primitives over the engine's `parseResult` and
`stringifyResult`; `decode` and `encode` are built from them and add only the
`effected.markdown.<Codec>.decode` / `.encode` spans, per the
[sync-primitive policy](../conventions/sync-primitive-policy.md) (#1590, #1697).
`MarkdownFrontmatter.Codec` requires all four, so a codec written outside the kit
implements the Result pair too. `src/internal/` imports no public module but the
parser-free `MarkdownStringify`, which `internal/replacement.ts` renders through —
the raw-carrier cycle firewall.

House schema conventions apply throughout: `make` rather than `new` in the
public surface, bare `optionalKey` fields with implementation-level
defaults, and the Effect-wrapping policy — pure sync where total, `Effect`
where the error channel is real, `Stream` for the visitor.

### Navigation and traversal

The visitor is a tagged-enum event union walking the already-parsed tree
rather than text — the one deliberate divergence from the `yaml`/`toml`
text-visitor convention, possible because parse and walk are separable
surfaces here. `MarkdownVisitor.walk` is the synchronous primitive — a lazy,
re-iterable `Iterable` that walks afresh on every iteration — and
`MarkdownVisitor.visit` is the `Stream` defined in terms of it, so the two
yield identical events; `walk` exists for callers that cannot suspend, such
as a lint rule a host calls synchronously[^issue-1030]. Either way a
foreign-tree depth trip yields exactly one terminal error event.
`MarkdownVisitor.traverse` is the third form over the same engine: `enter`
and `exit` callbacks with `SKIP` (do not descend; the node's `exit` still
runs) and `EXIT` (stop at once, no pending exits), each handed the node's
`path`, `depth` and an `ancestors` snapshot (frozen, and shared by every
callback that sees the same ancestors, so a walk copies once per distinct
ancestor stack rather than twice per node), and an optional node-type
selector (one type or an array) that narrows the callbacks'
node type through `MarkdownNode.OfType` while the walk still descends
through every node. The engine is one generator: each `Enter` receives the
consumer's reply through `next(...)` down a `yield*` delegation chain, so a
skip is the walk not descending rather than a filter over a full walk, and
`walk`'s `for…of` — which always replies `undefined` — can never skip.
`traverse` returns `Option.none()`, or `Option.some` of the depth-guard
diagnostic, the same trip `walk` reports as an `Error` event. It is not
spelled `visitSync`: the [sync-primitive policy](../conventions/sync-primitive-policy.md)
reserves `*Sync` for blocking-IO facades. `@effected/markdown-lint`'s rules
are its first consumer[^visitor-traverse-tests]. Navigation
accessors are
derived getters using a plain sync walk whose depth guard is a thrown
defect, since getters have no error channel. `headingSlugs` is computed once per
document, in a `WeakMap` as the line index is; the others recompute per access,
so a caller checking repeatedly binds the result once. `find`/`findAll` take a node-type tag (narrowing the result through
`MarkdownNode.OfType`, so `find("heading")` is `Option<Heading>`), a
type-guard, or a plain predicate; they walk in pre-order — the same order
the visitor enters nodes, starting at the root — and return matches by
identity, so a match feeds `MarkdownFormat.modify` directly. Headings list
in document order, and `headingSlugs` gives each one's GitHub-style anchor, deduplicated the way `github-slugger` does it and derived from `MarkdownDocument.Heading.text` (vendored table in `src/internal/slug.ts`, ISC; parity is with `github-slugger`, not GitHub itself); `MarkdownDocument.slug` is the undeduplicated primitive; sections are delimited by root-level headings only, with ranges
spanning their subsections so the edit layer can splice whole sections;
links pass URL strings through unmodified, with reference forms resolved
through the definition index and an unresolvable foreign reference leaving
the URL genuinely absent.

`MarkdownOutline.fromDocument(document)` (`src/MarkdownOutline.ts`) is the structure as a
value: the tree of root-level sections, each with its ranges and a summary of
its own content (the blocks before the next root-level heading). It adds no
section rule: boundaries come from `rootHeadingBounds` and slugs from
`headingSlugs`. It holds two values on purpose. `sections` carries ranges and
counts, for diagnostics. `shape` carries neither, so `Equal.equals` on two
shapes holds across an edit that changes only prose or offsets. Counts are
left out of the shape because a second link in a paragraph is a prose edit; a
rule on a count has to read `sections`. `insertSectionResult` returns the
`MarkdownEdit` for a missing section at a place where it takes over no
existing section and stays under the target's parent, or an
`OutlineInsertionError` with the reason: `section-not-found`,
`takes-over-section`, `unclosed-html-block` or `continues-definition`. A `before` whose only place is outside
that parent is refused: a fix that misfiles a section is worse than none. Appending needs one repair: an unclosed
fence at the end of the document would swallow the new heading, so the edit
closes it, while an unclosed HTML block of types 1 to 5 has no place after it.
What follows the insertion must also start the same block after a blank line.
A setext heading directly under a link definition need not: its first line
continues the definition's paragraph, so it can look like the start of another
block. The edit goes behind an indentation, which is all that indented code
needs, and is refused with `continues-definition` where the line would still
open a block. The document's own dialect decides, which
`internal/documentDialect.ts` records at the parse, with the other parse options, in a side table; a document
that did not come from a parse, built by `make` or decoded, has no record and
is judged as `gfm`. A blank line between the definition and the heading needs
no judgment. `outline.property.test.ts` inserts at every place of every corpus
example and of random joins of them, in both dialects, and asserts that every
other block is unchanged.

`MarkdownDocument.plainText` exports the derivation behind heading and section
text.

`MarkdownProse.fromDocument(document)` (`src/MarkdownProse.ts`) is the document as running
text: paragraphs, headings and table cells, each split into sentences with a
source range. Two parts carry it:

- **The way back to the source** (`internal/textSources.ts`). A text node's
  position covers its span, and its value can be shorter than that span: an
  escape, a character reference, a container prefix on a later line. Only the
  inline pass knows the exact mapping, before it merges its runs, so it records
  the nodes whose value is not their source verbatim in a side table keyed by
  node. Any pass that rewrites text nodes must keep one node per source piece;
  the email autolink pass does. `prose.property.test.ts` checks every character
  of every corpus example and of random joins under container prefixes.
- **Sentence rules** (`internal/sentences.ts`), fixed and English only.
  `Intl.Segmenter` was not used: it breaks after `e.g.` and `Dr.`, and its
  rules move with the platform's ICU version. The rules err toward joining two
  sentences, so `names` exists for a project whose own name is lower case: a
  list, or a function for a rule no list can hold (`savvy-web/systems#657`).
- **What a word is** (`internal/words.ts`), shared by `MarkdownProse.Paragraph.words`, the
  sentence rules' `names` lookup and the test that a sentence says anything. The
  TSDoc on `words` is the definition. `Intl.Segmenter` was not used here either:
  it splits `well-known` and `npm/cli`, which the sentence rules and a word count
  both read as one, its dictionaries for Chinese, Japanese and Thai move with
  ICU, and it took several times as long. The price is that an unbroken run of those
  scripts is one word. Abbreviations keep their own short look-back, since
  `and/e.g.` must still end in `e.g`.

`MarkdownProse.Paragraph.isVerbatim` says whether a fix may replace a span. Equal source
and text are not enough: the text of an autolink, `[label]` or `[label][]` is
also the link's target, so new text there breaks the link, and it answers
`false`. The property test replaces every verbatim word of the corpus and
requires that the reparsed text changes in that word only.

Both walks are iterative. Block depth and inline depth are capped separately by
the parser, and an image's description nests outside both caps, so one
recursive walk over all three could refuse a document that parses.

`unresolvedFootnoteReferences` lists the GFM `[^label]` markers with no
matching definition — label, case-folded identifier, position. Reference
formation consults the label index at formation time and leaves a miss as
literal text that coalesces with its neighbours, so the marker's span exists
only at that moment: the footnote construct reports it to a sink the block
pass collects (`BlockPassResult.unresolvedFootnotes`, sorted to source order
because a footnote definition's children materialize in tree order). The
parse hands the record to the document through a `WeakMap` side table, as
it does the line index, so the node tree, the schema and equality are
unchanged. A document built with `make` derives the record once by parsing
`source` as GFM, with frontmatter capture exactly when its root is headed by
a frontmatter node. Markers the parser never reads (code, autolinks, HTML,
escapes, a bracket pair that formed a link) are excluded by construction,
and a label that normalizes to nothing is not
reported[^issue-1189][^footnote-unresolved-tests].

Every lookup that can miss returns `Option`
([lookups return Option](../conventions/lookups-return-option.md)): `find`, `firstSection`,
`sectionByHeading` and the `frontmatter` getter, matching the sibling format
packages' tree lookups (the `find` of `JsoncNode.JsoncNode` and `YamlNode.YamlNode`). A derived getter
counts as a lookup, not a data field, because it recomputes from the tree on
each access; the optional fields of the node classes themselves keep mdast's
`T | undefined` shape, since they are data. The rule reaches inside a
`Result` too: `SchemaResolver.declarationOfResult` is a lookup over decoded
frontmatter that can miss, so it returns
`Result<Option<SchemaResolver.Declaration>, …>` — `Option.none()` for data without a
`$schema` key — rather than `SchemaResolver.Declaration | undefined`. Its
`requireDeclaration: true` overload turns the miss into a typed failure and
so returns the bare `SchemaResolver.Declaration`, with `SchemaDeclarationMissingError`
in the error union only on that path. The
seam a resolver implements, `SchemaResolver.SchemaResolver.resolve`, still receives the absent case as
`undefined`, because that is a caller-supplied callback whose parameter
shape is its own contract; a caller bridges with `Option.getOrUndefined`.

The frontmatter fence grammar is the kit's own closed set — `---` yaml, `+++`
toml, `---json` json, each fence line exact — and it does not match
markdownlint's `frontMatterRe`: markdownlint also strips a bare `{ … }` JSON
block and fences with trailing whitespace, and does not strip `---json`. A
consumer bridging kit trees to markdownlint must parse the same text
markdownlint parsed (its `frontMatterLines` plus `lines`) rather than assume
the two agree on where the body starts.

An opening fence with no closing fence is not frontmatter, but it is not
silence either. `FrontmatterSource.split` reports a `fence` of `"absent"`,
`"unclosed"` or `"closed"` with the `fenceFormat` the opening fence
declared, `MarkdownDocument.frontmatterFence` is the same fact on a parsed
document (`"closed"` exactly when `hasFrontmatterBlock`, pinned by an
exhaustive sweep over short sources), and `FrontmatterMissingError.reason`
gains `"unclosed"` beside `"absent"` and `"captureDisabled"`: an unclosed
fence that used to report `"absent"` now reports `"unclosed"`. An opening
fence that ends the file with no terminator is `"unclosed"`. Both the split's
block (`valueStart`, `valueEnd`) and the parsed `Frontmatter` node
(`valueStart`) place the value in the file, so a linter maps a YAML offset
onto the file by addition instead of by fence-plus-terminator arithmetic.
The node field is set by the parser only, never projected by `Mdast`, and
ignored by the stringifier. Both came from okfit, which kept its own fence
detection for exactly these two facts[^issue-1187][^frontmatter-fence-tests].

The synthetic zero-width position sentinel is public, and position carries
it as a make-only constructor default: decode still requires a real position
on every node, so the mdast admission boundary is untouched, while `make`
lets a replacement fragment construct in one line instead of hand-writing a
span the modify path discards anyway. `make` re-constructs a nested class
value rather than passing it by reference, so positions must be asserted by
value (`deepStrictEqual`), never by identity (`strictEqual`).

Section finders sit as a layer over the existing sectioning rather than a
second sectioning implementation, and the section type is a value class
rather than a `Schema.Class` — a navigation projection, not a serializable
domain model. A string matches the trimmed heading text exactly, never as a
substring (a version string must not match a longer version that contains
it, since in a changelog the longer one is often newer and sits earlier).
Depth is equality, not a maximum, so "the first H2 section" cannot silently
return the H1 title. The body is untrimmed, exactly the bytes the body range
describes, so the string and offsets can never disagree.

### Tree rewrites: `MarkdownTransform`

`MarkdownTransform` is the tree-rewrite surface, beside `MarkdownVisitor`
(reads) and `MarkdownEdit` (source splices). It works on a tree, never on
source text, so its output composes with `Markdown.stringify` and with
itself. Every function is total with no error channel, so each returns a plain
value with no `Result`/`Effect` twin and no span; a handler that throws
propagates its exception unchanged[^transform-src].

- **`map` has two overloads.** The first covers every node whose handler
  cannot change its type (a `Root`, any flow node, a list item, a table row
  or cell, an `html` node) and returns `N` itself, so a generic caller
  constrained to `Root | FlowContent` gets its own type back. The second
  takes any node; for a lone phrasing-only node its result widens to
  `PhrasingContent` (`MarkdownTransform.Result<N>`).
- **The walk is post-order, children left to right, as a contract.** A
  handler sees its node with its children already transformed, and handlers
  run in the document order of nodes' closing positions, so a stateful
  handler (dedupe keeping the first occurrence, remember the last paragraph)
  can rely on it. The input node is visited last.
- **Unchanged subtrees are shared.** A subtree no handler changed comes back
  as the same instance, so `map(node, {})` returns `node`.
- **A changed parent is rebuilt with only `children` swapped**, through its
  own constructor with `disableChecks`. That skips refinement checks only,
  which handler typing makes redundant; the constructor still parses the
  node's structural fields shallowly, with class instances passing by
  reference.
- **A rebuilt parent keeps its original `position`**: offsets into the
  pre-transform source, which no longer describe the transformed tree.
- **Phrasing-only handlers may change type** (`MarkdownTransform.PhrasingOnlyType`):
  a `link` handler may return a `linkReference`, because every parent of a
  phrasing node holds phrasing children. Every other handler returns its own
  type, which keeps `map` total. `html` is excluded from the type-changing
  set because it belongs to both the phrasing and the flow unions, so an
  `html` node can sit in a `Root`, `Blockquote` or `ListItem` where only
  flow content is valid. A type-level test pins that `html` is the only
  overlap between the two unions, so a new class that joins both breaks the
  suite rather than the typing's soundness[^transform-tests].
- **`shiftHeadings` clamps.** The new depth is `clamp(depth + by, min ?? 1,
  max ?? 6)`, and a heading whose new depth exceeds 2 drops `headingStyle:
  "setext"` (setext spells only depths 1 and 2), so it serializes as ATX. A
  heading whose depth and style do not change keeps its identity. A
  non-integer `by` or an invalid bound throws `RangeError` as a wiring
  error.
- **`sections` returns child-index spans** (`heading`, `headingIndex`,
  exclusive `end`) over an in-memory `Root`, so it works on a tree `map` has
  reshaped, where `MarkdownDocument.sections` needs source text. It takes an
  exact depth and an optional `[start, end)` window, which is how a caller
  nests: depth-2 blocks first, then depth-3 sections inside one block's
  `[headingIndex + 1, end)`. Both finders share one boundary helper, so
  they cannot drift: a section ends at the next root-level heading of equal
  or shallower depth[^section-bounds]. A stray shallower heading therefore
  ends a section too: querying depth 2 over `## Features`, a list, `# Top`
  and another list yields one span ending at `# Top`. That is the outline
  reading. A caller slicing a changelog by entry, where a stray H1 is
  content, takes each body's end from the next span's `headingIndex` (or
  the window's end for the last span) instead.
- **No depth guard.** `map`, `shiftHeadings` and `Mdast.toText` recurse
  once per nesting level. Every tree `Markdown.parse` or `Mdast.decode`
  produces stays within `MAX_NESTING_DEPTH`, but a hand-built tree nested
  far deeper than parse output can overflow the call stack.

### Plain text: `Mdast.toText`

`Mdast.toText` is `mdast-util-to-string` semantics applied over the
`toMdast` projection, with the same `includeImageAlt` and `includeHtml`
options. The one value the projection changes is a code node's: a parsed
`Code.value` keeps its final line ending and plain mdast does not, so
`toText` strips it, giving `"let x"` rather than `"let x\n"` for a one-line
fenced block[^mdast-totext]. This is the remark-ecosystem derivation, for
matching what remark tooling computes (search indexes). It is
distinct from the display text on `MarkdownDocument.Heading.text` and
`MarkdownDocument.Section.text`, which render a hard break as a space and drop raw
HTML.

## Hardening

`packages/markdown/src/internal/limits.ts` is the zero-dependency leaf
carrying the cross-package depth constant (`MAX_NESTING_DEPTH = 256`),
guarding the recursive surfaces that take untrusted input — container
nesting in the block pass, the delimiter and bracket stacks in the inline
pass, stringify recursion and the visitor walk. Iterative surfaces are
deliberately unguarded, and so are the tree-to-tree recursions
(`MarkdownTransform` and `Mdast.toText`), which see only trees the guarded
surfaces already admitted or that a caller built by hand. The cmark
pathological suite (`__test__/e2e/pathological.hostile.test.ts`, in the
hostile tier) pins the linear-time guarantee against Markdown's quadratic
emphasis and link-blowup DoS vector. Its vendored cases are fixed inputs
that must finish inside the test timeout, and its scaling guards measure a
growth ratio through `@effected/testing`'s `Growth`, four times the input
against the input, so neither v8 coverage nor a slow runner can mask an
algorithmic regression; no case is held to a time in milliseconds. Three of
its cases nest past the depth cap by construction and are *refused* rather
than parsed — a named `GUARD_REFUSED` set pins that they trip with the right
reason, so
a case newly falling into that branch fails the suite; they are the
hardening posture working, not failures. The bare link-destination scan is
capped at a fixed open-paren count — an inherited-not-introduced defect,
since upstream commonmark.js carries the identical uncapped loop, fixed here
via cmark's own cap and pinned by unit tests plus a growth-ratio guard immune
to instrumentation and hardware variance. A second growth-ratio guard holds
one long paragraph of inline nodes linear: an inline position maps through
the paragraph's per-line segments by binary search, and a link's emphasis
pass stops at its stack bottom when no delimiter lies above it, where the
walk inherited from commonmark.js ran on to the base of every delimiter
still open below. The reference map is keyed through
a real `Map`, since link labels are attacker-controlled. Malformed input
yields a typed error or a diagnostic, never a defect, and defect passthrough
is proven at the public functions.

Schema class construction dominates parse cost; stringify is orders of
magnitude cheaper because it builds no Schema nodes. That inward
construction cost is accepted, because it is the checked admission boundary
and checked admission is its purpose. What is not accepted is paying
construction per ancestor: array fields typed as a class deep-reconstruct
every element on `make`, but an array field typed as a real one-member union
passes through by identity — which is why the category type aliases for
table, row and list children (`TableContent`, `RowContent`, `ListContent`)
are real one-member unions rather than aliases of their single member.

## Observability

The rule for a library with no IO: named `Effect.fn` spans on the public fallible boundaries
only. No per-construct instrumentation inside the block or inline passes. No
metrics; telemetry-agnostic.

## Testing

Unit tests live in `packages/markdown/__test__/`, conformance suites in
`packages/markdown/__test__/e2e/`, using `@effect/vitest` and `assert.*`
(never `expect`). Five vendored corpora are committed as fixtures, each with
a pin file recording upstream repo, ref and license:

1. The CommonMark spec corpus (source: `commonmark-spec`,
   `.repos/config.json`) — normalized-HTML equivalence via a test-only HTML
   writer, following the `mdast-util-from-markdown` precedent; no product
   HTML.
2. The GFM spec extension sections (source: `cmark-gfm`,
   `.repos/config.json`) — the two upstream-disabled task-list examples are
   excluded, so task-list conformance is proven by the extensions corpus
   instead.
3. `cmark-gfm`'s extensions corpus — the only official footnote corpus.
4. The `cmark-gfm` pathological cases — the linear-time hardening proof.
5. `mdast-util-from-markdown` fixtures — markdown/JSON pairs with full
   positions, proving direct AST-plus-position equality through the `Mdast`
   projection, which proves interop rather than just rendering. Three
   engine-lineage divergences between this commonmark.js port and
   micromark's fixtures — all whitespace-shaped stored values, none
   reachable from mdast's field contracts — are masked symmetrically on
   both trees and each pinned by a tripwire.

A GFM footnote definition ends at its last content line, never on a blank
line it continued through, and an empty one ends past its marker; both
match micromark. There are two known differences from micromark, both for a
definition nested in a blockquote, and each is pinned by a `divergence
tripwire` test in `__test__/gfm-footnotes.test.ts`. First, micromark ends
the definition past the `>` of a trailing quoted blank line
(`> [^1]: note\n>\n> # H\n` ends at 2:2). It ends a list there the same way.
The kit ends both at the last content line. Second, a quoted blank line
closes the definition, because cmark-gfm's continuation prefix tests the raw
line for `\n`. So in `> [^1]: a\n>\n>     b\n` the kit reads `b` as indented
code in the blockquote, while micromark keeps it inside the definition.

By default the parser does not drop a leading byte order mark (U+FEFF), as
micromark's preprocessing does: the mark is text at offset 0, so the mark
followed by `# Title` parses as a paragraph, not a heading, and offset 0 is
not a frontmatter fence. `Markdown.ParseOptions.bom: "skip"` gives micromark's
reading: the preprocessor and the frontmatter pre-scan start at offset 1
past exactly one leading mark (a second one is text), so the document parses
as its markless twin, every node at offsets one higher (and column one higher
on line 1). The mark belongs to no node, the root included, so an edit
computed against the tree never covers it. `MarkdownDocument` records the
choice as `bom` (`true` when a mark was skipped, `false` when there was none,
absent without the option), and `hasFrontmatterBlock`, `frontmatterFence` and
the unresolved-footnote re-derivation read `source` past the mark exactly when
it is `true`. `FrontmatterSource.split(source, { bom: "skip" })` is the same
option for the string-level fence. `markdown-lint` records the divergence this
leaves for a source opening with two or more marks.
`__test__/document-bom.test.ts` pins both readings.

The standing goal is an empty skip map, matching the `toml` precedent: the
dialect matrix runs the whole CommonMark corpus under both dialects with an
explicitly asserted bidirectional divergence list (eleven examples: six
tagfilter, five autolink-literal), so a divergence that appears or
disappears fails the suite. The differential oracle is the `commonmark` npm
package, an exact-pinned devDependency imported only by a property test,
following the `smol-toml` pattern; it is pinned to the CommonMark dialect
because it knows no GFM, and has surfaced a genuine upstream defect handled
by a narrow oracle-side correction plus a tripwire test that fails if
upstream fixes it. Known limitations of the stringifier are pinned the same
way, so a red tripwire can mean a limitation was fixed rather than a
regression — see
[markdown-red-tripwire-may-mean-a-limitation-moved](../gotchas/markdown-red-tripwire-may-mean-a-limitation-moved.md).
Property tests assert parse never
throws, node positions span valid offsets, splice idempotence, stringify∘parse
re-parse equivalence, and frontmatter round-trip through all three real
codecs.

`Mdast.toText` fixtures must come from parsed trees, not only hand-built
nodes: parsed nodes carry engine conventions a hand-built node lacks, and a
hand-built `Code` node with no trailing newline is exactly what hid the
final-line-ending defect. Two layers pin it[^totext-tests]. A projection
oracle reproduces the upstream `mdast-util-to-string` algorithm verbatim
over plain JSON, runs it on `toMdast(root)` for every conformance-corpus
example, and compares it against `toText` on every node of the parsed tree
walked in parallel. A fixture table covers every node kind under both option
flags, building code rows by parsing and hand-building only the kinds the
parser never produces (MDX, frontmatter). The real library is not a
devDependency; `commonmark` stays the package's one exact-pinned oracle.
`MarkdownTransform`'s traversal coverage uses a constructed tree holding
every node class with a `children` array, each with a `Text` leaf, because
the corpus has no footnote definitions and no MDX[^transform-tests].

## Consumer seam

The `Mdast` projection is the remark-ecosystem interop boundary; the
frontmatter codecs are the gray-matter replacement. Nothing in this package
knows about any consumer; like its format siblings it stays a pure, unaware
format package, and any future codec-style integration points its dependency
arrow at markdown, never from it.

The first in-kit consumer is `@effected/github-actions`, whose markdown
builder synthesizes node trees and serializes canonically to get
GitHub-safe escaping — the usage the escaping guarantees were written for,
and the first outside proof they hold. Because this is one of the kit's
largest packages, that consumer confines it to one module and pins the
confinement with a bundle-reachability test; a pure format package that a
consumer must ration is a reasonable outcome of its size, not a defect to
fix here.

`MarkdownTransform`, `Mdast.toText` and single-node stringify answer
effected#485[^issue-485] and savvy-web/systems#804[^systems-804], worked
through the `markdown-transform` dogfood loop with savvy-web/systems.

Two reports against this surface are closed. `Mdast.decodeResult` fails with a
typed `MdastDecodeError` on foreign mdast nested past the depth
cap[^issue-1029], and the markdownlint-compatible lint shape, so a rule is
defined once over kit trees, is `@effected/markdown-lint`[^issue-1030].

## Parity notes

The edit and range types are field-identical to the three format siblings',
and the diagnostic core carries the shared fields — the binding cross-package
parity contract stated in the [format-package
convention](../conventions/format-package-convention.md). Two siblings emit
a trailing newline on stringify and the JSON frontmatter codec does not; this
recorded rough edge in the parity surface is normalized around at the
frontmatter write seam's one render site rather than forcing a sibling to
break byte-compatibility (see the [frontmatter
interface](../interfaces/markdown-frontmatter.md)). A `schema(target)`
factory must carry its decode and encode service generics from day one:
shipping without them silently loses a target schema's requirements through
the composition, and threading them later is a signature change on the
package's flagship surface.

## Deferred

The `obsidian` dialect must land as registry entries alone, with no public
API change. A read-side one-call composition folding parse, extract, resolve
and validate together remains unbuilt (the write half exists). Porting the
mdast-to-hast conversion for HTML output was raised and deferred behind a
decision gate — revisit after real consumer adoption shows whether keeping
that one remaining ecosystem dependency is a real cost; either way the
`Mdast` projection is the bridge a consumer renders through via the existing
ecosystem converter, and HTML string serialization stays permanently out of
scope regardless. A separate knowledge-format package is deferred until a
convention needing frontmatter schemas, heading/section navigation, link
extraction and lossless round-trip stabilizes enough to justify one.
Per-key surgical frontmatter editing over the format packages' own edit
layers is deferred; see the [frontmatter interface](../interfaces/markdown-frontmatter.md).

## Build

Standard package-scaffold mechanics and no `effected.toml`, so the bundler's
default `ae-forgotten-export`/`_base` suppression applies, building only via
`pnpm build --filter @effected/markdown`. The `commonmark` oracle package is
an exact-pinned devDependency — never in `dependencies`, and never drifting
from the ported CommonMark version.

[^transform-src]: `packages/markdown/src/MarkdownTransform.ts` — `map` overloads, walk order, structural sharing, `shiftHeadings`, `sections`.
[^section-bounds]: `packages/markdown/src/internal/sectionBounds.ts` — `rootHeadingBounds`, shared by `MarkdownDocument.sections` and `MarkdownTransform.sections`.
[^stringify-functions]: `packages/markdown/src/Markdown.ts` — `stringifyResult` / `stringify` over `Root | FlowContent`.
[^stringify-blocks]: `packages/markdown/src/internal/stringify.ts` — `stringifyBlocks`, the one path behind a root and a lone node.
[^mdast-totext]: `packages/markdown/src/Mdast.ts` — `Mdast.toText` and `Mdast.ToTextOptions`.
[^transform-tests]: `packages/markdown/__test__/transform.test.ts` — the html-only-overlap type test and the every-container traversal tree.
[^totext-tests]: `packages/markdown/__test__/mdast-to-text.test.ts` — the projection oracle and the parsed-fixture table.
[^stringify-node-tests]: `packages/markdown/__test__/stringify-node.test.ts` — "Markdown.stringify on a single flow node".
[^issue-485]: <https://github.com/spencerbeggs/effected/issues/485>
[^systems-804]: <https://github.com/savvy-web/systems/issues/804>
[^issue-1029]: <https://github.com/spencerbeggs/effected/issues/1029>
[^issue-1030]: <https://github.com/spencerbeggs/effected/issues/1030>
[^stringify-module]: `packages/markdown/src/MarkdownStringify.ts` — `stringify`, `stringifyResult`, `MarkdownStringifyError`, `Options`.
[^stringify-module-tests]: `packages/markdown/__test__/stringify-module.test.ts` — the parser-free import graph, the export sets and export identity.
[^footnote-unresolved-tests]: `packages/markdown/__test__/footnote-unresolved.test.ts` — defined versus undefined markers, the exclusions, nesting and the `make` derivation.
[^frontmatter-fence-tests]: `packages/markdown/__test__/frontmatter-fence.test.ts` — fence states, value offsets and the fence/`hasFrontmatterBlock` agreement sweep.
[^issue-1218]: <https://github.com/spencerbeggs/effected/issues/1218>
[^issue-1187]: <https://github.com/spencerbeggs/effected/issues/1187>
[^issue-1189]: <https://github.com/spencerbeggs/effected/issues/1189>
[^visitor-traverse-tests]: `packages/markdown/__test__/visitor-traverse.test.ts` — `traverse` against `walk` over the whole CommonMark spec corpus, `SKIP`/`EXIT`, selectors, ancestors and the depth trip.
