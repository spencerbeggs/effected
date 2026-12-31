---
type: Module
title: "@effected/markdown"
description: "CommonMark 0.31.2 + GFM as pure Effect Schema classes; parse, edit, format, modify, transform and project markdown documents, and lint them with markdownlint's rules in a pure host or as markdownlint custom rules."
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
  - id: markdownlint-types
    resource: https://github.com/DavidAnson/markdownlint/blob/v0.42.0/lib/markdownlint.d.mts
    title: "markdownlint 0.42 Rule, RuleParams, RuleOnError, RuleOnErrorInfo, RuleOnErrorFixInfo"
  - id: golden-readme
    resource: ../../packages/markdown/__test__/lint/fixtures/changesets/README.md
  - id: host-tests
    resource: ../../packages/markdown/__test__/lint/markdownlint-host.test.ts
  - id: host-config-tests
    resource: ../../packages/markdown/__test__/lint/host-config.test.ts
  - id: config-file-tests
    resource: ../../packages/markdown/__test__/lint/config-file.test.ts
  - id: choose-sample
    resource: ../../packages/markdown/__test__/lint/helpers/choose-sample.ts
  - id: corpus-sample-test
    resource: ../../packages/markdown/__test__/lint/corpus-sample.parity.test.ts
  - id: hostile-inputs-test
    resource: ../../packages/markdown/__test__/lint/inputs.hostile.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T22:31:43Z
x-okfit-integrity:
  generated:
    body: adc50b69c4d202a5
  verified:
    by: human:spencer
    at: 2026-12-31T23:03:44Z
    content: 218e1fa4b6b46acc
verified:
  - by: human:spencer
    at: 2026-12-31T23:03:44Z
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
(`MarkdownStringify`) for bundles that only emit markdown. It lints with
markdownlint's rules and configuration ([Lint](#lint)). It carries the full-parity
ambition of its format siblings — parse, edit, format and a shared surface
contract, not a read-only projection — and is second in size only to
`@effected/yaml` at roughly 30,000 lines of `src` across 28 public modules
plus the `src/internal/` engine.

Markdown→HTML and HTML→markdown conversion are permanently out of scope as
product features; HTML exists only as test-harness machinery for the
CommonMark conformance corpus (`packages/markdown/__test__/e2e/support/htmlWriter.ts`).

## Dependency posture

No IO but in `MarkdownlintConfigFile`, which reads files through core `FileSystem`
and `Path`, required in `R`; the engine is owned entirely in `src/internal/`. The
runtime dependencies are [`@effected/source`](source.md) and
[`@effected/telemetry`](telemetry.md), which itself depends only on `effect`,
both regular `workspace:^` dependencies: pure and carrying no
shared-instance contract, so the [peer
discipline](../conventions/peer-dependency-discipline.md) asks for no peer.
`peerDependencies` is `effect` plus
**optional** kit peers on `@effected/yaml`, `@effected/toml` and
`@effected/jsonc` (via `peerDependenciesMeta`), consumed only by the
respective frontmatter codec modules — `YamlFrontmatter`, `TomlFrontmatter` and
`JsonFrontmatter` — and by `MarkdownlintConfigFile`, which needs `jsonc` and
`yaml`. Each is imported by its own subpath and never listed in
`src/index.ts`. That is the shape of
[`@effected/config-file`'s codecs](../decisions/codecs-are-free-standing-named-exports.md),
for the same reason: a root re-export of a codec made `import
"@effected/markdown"` die with `ERR_MODULE_NOT_FOUND` wherever its optional
peer was not installed. `__test__/subpaths.test.ts` walks the built module
graph, so the package is in the pre-test build's `READS_OWN_BUILD` list. The
codecs take the `MarkdownFrontmatter.Codec` interface as a type, and the
same test pins that their declarations name that one declaration.
`__test__/integration/built-package.int.test.ts` imports every built module in a
consumer with no peer, each codec with its own peer alone, and
`MarkdownlintConfigFile` with its two. `"sideEffects": false`.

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
reads one level at a time. The lint rules read it so each level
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
`src/index.ts` is one `export * as X` line for each of twenty-four modules, and the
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
- The ten lint modules, listed under [Lint modules](#lint-modules).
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
implements the Result pair too. The engine in `src/internal/` imports no public module but
the parser-free `MarkdownStringify`, which `internal/replacement.ts` renders
through — the raw-carrier cycle firewall. The lint's two folders there are not
the engine and do import public modules.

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
reserves `*Sync` for blocking-IO facades. The lint rules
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
only, with one exception, `lintEffect`, whose span times a total function. No per-construct instrumentation inside the block or inline passes. No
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
option for the string-level fence. [Lint known divergences](#lint-known-divergences) records what this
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
defined once over kit trees, is [the lint](#lint)[^issue-1030].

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

## Lint

A markdown lint rule is written once, against this package's nodes, and runs in
two hosts: a pure programmatic linter, and markdownlint (so markdownlint-cli2 and
the VS Code extension) through an adapter. It exists because savvy-web/systems
implemented each of its five changeset rules twice, once over kit nodes for its
own linter and once over markdownlint's micromark tokens, and that duplication
was what kept systems#804 on two stacks[^issue-1030]. Why it lives in this
package is [the merge decision](../decisions/markdown-lint-in-markdown.md).

**No markdownlint import, at any tier**: the adapter matches markdownlint's
custom-rule contract structurally with local types, so a consumer brings their
own markdownlint and the package cannot pin it.

### Lint modules

| Module | Holds | Reaches |
| --- | --- | --- |
| `LintRule`, `LintContext`, `LintDiagnostic`, `PositionMapping`, `LintConfig`, `InlineDirectives` | the rule shape, what a rule reads and reports, and markdownlint's coordinates and configuration | the document modules and `effect`; never a rule, the config reader, `node:` or a format engine |
| `MarkdownLint`, `MarkdownlintAdapter` | the two hosts | the same |
| `LintRules` | the 53 ported built-in rules, one free-standing named export each (`MD001` … `MD060`), `all`, every port in markdownlint's order, and `uncovered`, the built-in rule names with no port, which is empty | every rule file |
| `MarkdownlintConfigFile` | the reader and `MarkdownlintConfigError` | `@effected/jsonc`, `@effected/yaml`, `FileSystem` and `Path` |

Each module is one namespace: its functions are its own exports, and a class or
type of the module's own name is written twice, `LintRule.LintRule.make`.

The rule files sit in `src/internal/rules/` and `LintRules` re-exports each by
name, because only a module file may re-export and only from `src/internal/`
([the module shape](../conventions/module-shape.md)). The rule files make their
`LintRule` and `internal/lint/host.ts` makes every `LintDiagnostic` and
`FixInfo`, so those classes are declared in `src/internal/lint/rule.ts` and
`diagnostic.ts` and their modules re-export them by name. What the modules share is
in `src/internal/lint/`: `lines.ts` and `references.ts` would collide with the
engine's own files of those names. Both folders import public modules, which the
engine's internals do not, and nothing outside the lint imports either folder.

The rules are separate exports so a bundler keeps only the ones a consumer names.
The bundle budgets hold it: `MD001` from the `LintRules` subpath is about 6 KB
minified with `effect` external under rolldown and esbuild and holds no string of
MD013. Named through the root it is the same under rolldown and about 224 KB
under esbuild, which keeps every member of the namespace. A consumer of
`Markdown.parse` holds no rule and no linter under either.
The index lists `LintRules`, so an importer of the root that keeps every module
keeps every rule; the eight other lint modules on the index reach none, which
`rules-metadata.test.ts` holds by walking the source import graph.
The same file holds the other direction: no module outside the lint imports a lint
module, public or internal, nor the index, which lists them.
`MarkdownlintConfigFile` is subpath-only: it needs two optional peers, `jsonc` and
`yaml`, and is the package's one module that does IO. `lint/subpaths.test.ts`
reads the built declarations of these two and pins that they name the lint
modules' own types and no type a consumer cannot import.

### Lint surface

One file per concept under `src/`, plus `src/internal/lint/host.ts` — the parse,
context construction and rule run both hosts share, which is what makes
"the hosts agree" a property of one module rather than of two copies.

- `LintRule` — the class `LintRule`, a `Schema.Class` of `names`, `description`, `tags`, optional
  `information` (a URL string) and `check: (context, report) => void`.
  `make` validates the metadata to markdownlint's own custom-rule validation
  (non-empty names and tags, no name twice ignoring case, no tag equal to a
  name, an absolute URL), so an adapted rule is never refused by markdownlint
  at lint time. The first name is the rule's identity (`name` getter).
- `LintContext` — types alone. `LintContext`: `name`, `document` (`MarkdownDocument`),
  `root`, `source` (the whole text, frontmatter included), `lines`,
  `frontmatter: Option<Frontmatter>` (the kit capture node, its line
  count and lines), `mapping`, `config` (the rule's own settings, without
  `enabled` and `severity`), and `diagnostic(report)`, the builder a rule
  reports through. A `Report` names its anchor as a node or an offset
  span, plus optional `detail`, `context`, `range` (`true` for the anchor's
  span, or another span) and `fix` (a kit offset edit).
- `LintDiagnostic` — the class `LintDiagnostic`: `ruleNames`, `lineNumber`, `column`, `severity`
  (`LintConfig.Severity`, `"error"` or `"warning"`), and `Option`s of
  `detail`, `context`, `range` (`[column, length]`), `fixInfo`
  (`FixInfo`, whose schema identifier is `LintFixInfo`: markdownlint's one-line fix with its own optional field
  names) and `edit` (the kit `MarkdownEdit`). Absence is `Option.none()`
  everywhere; an empty `detail`/`context` reads as absent, as markdownlint
  reads it.
- `PositionMapping` — `fromSource` and `fromDocument` build the class of the
  same name, the one place a position is translated: offsets to
  1-based lines and UTF-16 columns over `LineIndex`'s "lsp" line breaks
  (markdownlint's own `\r\n?|\n` split), `range` cut to one line (the
  diagnostic's own line, which `LintContext.diagnostic` passes, else the
  span's first) and `Option.none()` when nothing of the span is on it —
  markdownlint rejects a range measured on another line and fails the whole
  file's lint — and `fixInfo` for an edit
  inside one line or a whole-line delete (`deleteCount: -1`). An edit that
  crosses a line break otherwise has no `fixInfo` and keeps the kit `edit`.
  A line break in `fixInfo.insertText` is written `\n`, as markdownlint
  writes it and its `applyFix` expects it; the kit `edit` keeps the source's
  own ending.
  `lineStart(lineNumber)` is a line's start offset: the one line table the
  rules read, so no rule keeps a second one. `makeEdit` builds a
  `MarkdownEdit` from a plain edit and returns an instance as it is.
- `LintConfig` — pure functions: `resolve(config, rules)` resolves
  markdownlint's configuration object (`default`, rule and tag keys,
  `enabled` and `severity` inside a rule's object) to per-rule
  `enabled`, `severity` and settings maps (a key naming a tag or a
  name, case-insensitive, reaches every rule it names), `merge(base, over)`
  is markdownlint's shallow `extends` merge, and `ruleKey(rule)` is the key a rule's
  entries live under.
- `InlineDirectives` — pure: `resolve(lines, config, rules,
  options)` reads the `<!-- markdownlint-… -->` comments (`disable`,
  `enable`, `capture`, `restore`, the `-file`, `-line` and `-next-line`
  forms, `configure-file`) and returns the effective configuration and each
  line's enabled map; `noInlineConfig: true` ignores them.
- `MarkdownLint` — `lint(source, rules, options)` (total and synchronous),
  `lintDocument(document, rules, options)` for an already-parsed document
  (the same reading and findings as `lint` over `document.source`: one
  leading byte order mark is dropped, the parse is reused when it already is
  markdownlint's reading, otherwise the source is re-read with
  `options.dialect`, default gfm), and
  `applyFixes(source, findings)`, which applies findings' kit edits under
  markdownlint's `applyFixes` policy (the fix `markdownlint-cli2 --fix`
  makes: the findings first put in markdownlint's result order, rule name
  then line, so neither the rules' order nor the array's decides a tie;
  identical fixes once, one insert per line and column, the longest,
  an insert and a delete at one column made one replace, a fix running into
  the one to its right skipped, a whole-line delete taking its line's other
  fixes; then, as markdownlint does, every line break in the result is
  rewritten to the source's most common ending, so a mixed-ending file comes
  back with one ending),
  `fixReport(source, findings, options)`, `applyFixes` with each fix that
  would lose content withheld and named (see
  [Fixes and a document's content](#fixes-and-a-documents-content)), and
  `lintEffect`, the `Effect` under a `MarkdownLint.lint` span defined in
  terms of `lint`. Options (`Options`): `name`, `dialect`,
  `frontmatter`, `config` and `noInlineConfig`. Defaults: gfm, frontmatter
  capture on (markdownlint always strips front matter), `{ default: true }`,
  inline comments honoured. Findings come in rule order, then report
  order. Two rules sharing a name throws, as a wiring error.
- `MarkdownlintAdapter` — `fromRule(rule, options)` and `fromRules(rules,
  options)` return objects satisfying markdownlint's `Rule` with
  `parser: "none"`; the local types (`Rule`,
  `RuleParams`, `OnError`, `ErrorInfo`, `FixInfo`) are a subset of markdownlint's
  `lib/markdownlint.d.mts`, mutable where markdownlint's are so the object
  is assignable to its `Rule`[^markdownlint-types].

### The mapping

Line numbers on a `LintDiagnostic` count the whole source. A setext
heading reports on its text line (where markdownlint's `setextHeading`
token starts), a multi-line node on its first line, a node after a
frontmatter block on the line an editor shows. Nothing special-cases any of
these: a position is its start offset's line.

The adapter rebuilds the file as `frontMatterLines` then `lines`, parses it
with the kit — once per file, cached on the identity of markdownlint's
frozen `params.lines`, which every rule run over one file shares — runs the
rule exactly as `MarkdownLint.lint` does, and translates at the boundary: a
line after markdownlint's front matter counts from its first content line;
a line inside it keeps its number and sets `frontMatter: true`. markdownlint
adds the front matter back when it reports, so its `lineNumber`s equal the
programmatic host's. The rebuilt text carries markdownlint's
normalizations (`\n` endings, HTML comment bodies masked as `.` runs of the
same length); positions are unaffected. markdownlint also drops a leading
byte order mark before splitting lines, so `MarkdownLint.lint` drops one
too — otherwise a BOM-prefixed `# H` is a heading in one host and text in
the other. The mark is invisible to rules but not to the result:
`MarkdownLint.lint` shifts each finding's kit `edit` past it, so edit offsets
address the source as given and `MarkdownEdit.applyAll` needs no BOM
knowledge, while `lineNumber`, `column`, `range` and `fixInfo` stay in
markdownlint's own BOM-free coordinates (a differential test applies both to a
BOM fixture and compares).

`MarkdownLint.lint` and `lintDocument` read a file as markdownlint does, so a rule sees the
same text and tree in both hosts: front matter is found by markdownlint's
own pattern, run with the RE2 semantics markdownlint runs it under (ASCII
`\s`, `^` and `$` at `\n` only), HTML comment bodies after the front matter
are masked before the parse, and `LintContext.Frontmatter.lineCount` and `lines` are
markdownlint's own front matter count (its closing `---` swallows trailing
blank lines). `LintContext.Frontmatter.node` is `Option.some` only when the kit
captured that block too; a block the kit does not capture (`{…}`, a
`...`-closed one) is parsed as spaces of equal length, so no tree node lies
inside it and no offset moves. A `---json` block is not front matter to
markdownlint, so it is not captured either: it is read as content, a
thematic break and what follows. The text before masking is not on
`LintContext`: only the reader of an HTML block that is one comment needs
it (markdownlint reads that comment before masking it), the host records it
internally, and under markdownlint it equals the masked text.

### Fixes and a document's content

`applyFixes` is markdownlint's own policy, byte for byte, and markdownlint
checks nothing about what a fix does to the document. Some of its fixes lose
content: MD010 turns the tab of a tab-indented code block into one space, so
the code becomes a paragraph. `MarkdownLint.fixReport` is the checked path: it
applies the same policy, parses the result again, and withholds each fix that
loses content, as `YamlLint.fixReportResult` does for a changed value.

The invariant is not tree equality, because rules change the tree on purpose.
The result keeps:

- the front matter, but for the blank lines markdownlint counts into it;
- every word in order, with the kind of text it is in: prose, inline code, a
  code block with its info string, or raw HTML, comments included as written.
  Prose counts image descriptions, link titles, and the destination of a link
  whose text is not that destination;
- every resolved link and image destination, in order. A fix may add one, as
  MD011 and MD034 do.

It does not compare structure (headings, lists, tables, emphasis, hard
breaks), punctuation, white space, the case of words or of a link's fragment,
or definitions nothing refers to. A custom rule whose fix changes words is
withheld; `applyFixes` is where that rule's caller goes.

A custom rule's fix that reaches outside the source is never applied by either:
`fixReport` lists it as `"content-change"` without a trial, `applyFixes` skips
it, and the finding carries its `edit` with no `fixInfo`, since it has no line
or column.

`src/internal/lint/content.ts` holds both the reading and the search, which halves
the set as the YAML guard does: at most `min(2n - 1, 128)` trial parses, one
when nothing is lost, and past the bound a fix is withheld as `"unverified"`.
So is every fix of a source the parser refuses. A definition is read once for
all its references and a text over 64 characters is compared by a short name,
or many references to one long URL would be quadratic
(`inputs.hostile.test.ts`).

Over the corpus five rules have fixes withheld, pinned per rule in
`fix-content.parity.test.ts`: MD010 (15), MD029 (2, a `0.` that cannot
interrupt a paragraph), MD054 (54: a dropped title or text, a lost `mailto:`),
MD037 (5) and MD011 (2). Six are over-cautious, MD011's two and four of
MD037's: a marker beside a word reads as a word break, which is what catches
MD037 joining `words* with asterisks*`.

Why a second entry point rather than a guard in `applyFixes`, or a flag on it:

- **A guard in `applyFixes`** would break its parity with `markdownlint --fix`,
  which the differential harness holds it to.
- **A flag** is what
  [the format convention's P1](../conventions/format-package-convention.md)
  bans, and the withheld fixes need a different return type.
- **A per-rule declaration of allowed node changes** was not needed: one
  invariant fits all the built-in rules, and a declaration would be one more
  thing for a custom rule to get wrong.

### Lint configuration

Both host options take markdownlint's configuration object (`config`,
default `{ default: true }`) and `noInlineConfig`. `MarkdownLint` resolves
them with `LintConfig` and `InlineDirectives`, as markdownlint's
`lintContent` does: inline comments are read from the whole unmasked text,
front matter included — markdownlint's per-line state is indexed by
whole-file line, so a comment inside the front matter counts and no line
translation is needed. Only rules enabled on some line run; each sees its
settings (without `enabled` and `severity`) as `LintContext.config`; a
finding on a line where its rule is disabled is dropped; each carries the
rule's configured `severity` (a parse refusal is always `error`). Under the
adapter markdownlint does all of that itself: `context.config` is
`params.config` and the kit-side severity is `error`. A rule that reads
`front_matter_title` (MD001, MD025, MD041) takes a falsy value (`false`,
`0`, `null`, `""`) to mean front matter is ignored, as markdownlint does.
Every rule reads its settings as markdownlint's rule reads them, coerced
rather than type-checked, through one reader per upstream idiom in
`src/internal/lint/settings.ts` (`Number(x ?? d)`, `!!x`, `x === undefined ||
!!x`, `String(x || d)`, `String(x === undefined ? d : x)`, a list of
strings): `"50"` is `50`, `0` is `false`, a number where a string goes is its
text. A setting never throws: where markdownlint's own reading throws or
hangs, the kit reads it as absent or bounds it (see Lint known divergences). A differential test
runs both hosts over the same inputs and configs and requires equal lines,
details and severities[^host-config-tests].

`MarkdownlintConfigFile` reads that object from disk, and is the package's only
file-system code: it needs `FileSystem` and `Path` in
`R`, parses with `@effected/jsonc` and `@effected/yaml`, and nothing reachable
from the package root imports it (the purity gate in
`rules-metadata.test.ts`). `read(path)` reads one file and its `extends`
chain. A reference is a file path, relative to the extending file or absolute;
a package specifier or a leading `~`, which markdownlint also resolves, is
read as a relative path (see Lint known divergences).
Each file is merged over the one it extends with `LintConfig.merge`. The caps
are 16 links and 1 MiB per file, the size checked before parsing.
`load(filePath, { root })` follows markdownlint-cli2, as a probe of cli2
0.24.2 established. It walks from the file's directory up to `root`. In each
directory the first of `.markdownlint.jsonc`, `.json`, `.yaml`, `.yml` is
that directory's config. The nearest directory holding one decides, with its
own `extends` chain. A farther directory's config is **replaced**, not merged:
cli2 inherits an ancestor's config only into a directory with none. The
result, `Resolved`, is the `config`, the `files` it came from (the
nearest file then its `extends` chain) and the unsupported files the walk
`skipped`; with no config found it is `{}`. Every failure is a
`MarkdownlintConfigError`, a `Schema.TaggedError` with a `reason`
(`unreadable`, `parse`, `extends-missing`, `extends-cycle`,
`extends-depth`, `too-large`, `unsupported`), the offending `path`, and an
optional `detail` and `cause`[^config-file-tests]. Why the reader models
markdownlint's configuration and not markdownlint-cli2's options files is
[the config-model decision](../decisions/markdown-lint-targets-markdownlint.md).

### The ported rules

`LintRules` ports all 53 of markdownlint 0.42's built-in rules: MD001, MD003, MD004, MD005, MD007, MD009, MD010, MD011, MD012, MD013, MD014, MD018, MD019, MD020, MD021, MD022, MD023, MD024, MD025, MD026, MD027, MD028, MD029, MD030, MD031, MD032, MD033, MD034, MD035, MD036, MD037, MD038, MD039, MD040, MD041, MD042, MD043, MD044, MD045, MD046, MD047, MD048, MD049, MD050, MD051, MD052, MD053, MD054, MD055, MD056, MD058, MD059 and MD060. Each is an
ordinary `LintRule` carrying markdownlint's own names, description, tags and
documentation link, and a rule with settings reads them from
`LintContext.config` under markdownlint's names and defaults, coerced as
markdownlint coerces them. `LintRules`' `uncovered`, which
lists any built-in rule with no port, is empty. The metadata gate in `rules-metadata.test.ts` reads
the installed markdownlint's rule list and requires every port's metadata
to equal it, both lists to be in markdownlint's order, every built-in rule
to be ported or uncovered exactly once, and `LintRules` to export by
name exactly the rules its `all` array lists.

MD034 reads micromark's GFM literal autolinks. micromark tokenizes a
literal as it reads the text, before emphasis and brackets resolve, where
the kit's parser follows cmark-gfm and links in a pass after them, so the
kit's literals are only a starting point. For a URL or `www.` literal the
rule re-reads the kit's: `ftp://` is no literal; a `www.` in another case
(`WWW.`) is one; a URL ends before a trailing `]`; and text after a `[`
inside inline math, which the kit's parser takes as an open bracket, is
re-read with the math blanked. An email address is micromark's own scan of
the source: it starts at a `+-._` or alphanumeric character not preceded by
one or by `/` (so an `_` before it is its own, an escaped character or a
scheme's `:` ends what comes before, and `mailto:a@b.co` links `a@b.co`),
its domain takes `-`, `_` and alphanumerics with a `.` only before an
alphanumeric, and it needs a dot and a final ASCII letter, so on a second
`@` micromark keeps the first address where cmark-gfm retries at the later
one. No literal is linked while a `[` or `![` before it in the block is
unbalanced, a `]` balancing the latest opener whether or not it makes a
link; a bracket inside inline math opens and closes nothing. Over the
literal-autolink grid (`__test__/lint/helpers/autolink-grid.ts`, 25 shapes in
18 placements) these readings agree finding for finding; over the address
and math-bracket grids (28 addresses in 12 placements, 5 targets in 14
math placements) one input diverges, of a class pinned by name in both
directions: micromark's address consumes the `_` run right before it, so
its emphasis pairs differently from the kit's, and with it which inline
HTML tags are siblings for markdownlint's tag pairing. markdownlint reports
an address inside an element the kit leaves out where the `_` after the
address's trailing `.` opens emphasis pairing with a later `_` across the
close tag (`<i>_a@b.co._</i> x_`); the kit reports one markdownlint leaves
out where the kit's emphasis, opened by the run micromark gave the address,
pairs with a `_` after the close tag (`<b>_a@b.co</b>_`, `__`, any tag
name). Only an address does it, never a URL or `www.` literal, which takes
no `_`, and only a `_` run, never `*`. Closing it would mean re-deriving
micromark's emphasis over the delimiters an address consumed (8 inputs
pinned, beside 8 neighbours that agree). Porting it found two
kit parser defects, fixed in `@effected/markdown`: an address after an
escape or entity was positioned inside it, and the email postprocess went
quadratic on a run of many text nodes.

MD053's fix is markdownlint's whole-line delete: it reports with
`LintContext.Report.deletesLine`, so its `fixInfo` is `deleteCount: -1` whatever the
edit's span, and `MarkdownLint.applyFixes` removes each run of deleted
lines as markdownlint does (a run reaching the source's end taking the line
break before it), alone and beside other rules' edits on those lines.

Image labels are inline content to micromark and a string `alt` to the kit,
so both label readers (`imageLabelNodes` in `src/internal/lint/inline.ts`, and
`referenceData`'s `readAlt`) re-parse each label after its own `[` as a
paragraph, one nesting level at a time on a worklist. Each level's text is
its own characters only: `labelSource` reads the label from the source and
reduces every inline image or full reference nested directly in it to an
empty label (`![](…)`), whose brackets bound every construct the kit parses
inside, so it cannot change how the holder parses. A link formed in the
label left out, at any depth, makes micromark's link starts before it
inactive, so that label is reduced to a stand-in link (`![[](x)](…)`,
`holdsLink`) instead. The nested images, their label ends and their nodes
come from `@effected/markdown`'s `MarkdownDocument.imageDescription`
(`nestedImages`, `imageLabelEnd`: a `]` in a code span in a label does not
end it), so a chain of nested images lints in linear time (#1416). Two kinds
of label are kept whole, as before #1416: a collapsed or shortcut
reference's, which is its reference too, and any holding a `$`, which can
pair with a `$` past the label and open inline math that the kit's parse
does not read (such an image's label end is counted by brackets too). A
chain of either still re-parses each level's full text, quadratic in its
depth.

MD042, MD052, MD053 and MD054 read markdownlint's reference link and image
data through one internal helper (`src/internal/lint/references.ts`): the
definitions (link and footnote, first wins, the rest duplicates) and the
references and shortcuts that use a label. Formed references come from the
kit tree. Undefined ones are markdownlint's micromark-parse shim, emulated
over each inline block's events: at a `]` closing no link, from the latest
label start still in the event list (a formed link's is resolved away), the
data-like text since (data, line endings, code spans, inline HTML,
autolinks, math and emphasis sequences; never an escape, a character
reference, a label marker, a resource or a reference), when not empty and
holding no `]`, is an undefined shortcut; a shim right after the previous
pairs with it, collapsed when nothing lies between its brackets, otherwise
full and labelled by the second. micromark's label end takes the `]` (so the
shim spans it) only for the latest start not yet failed and still active (a
formed link deactivates the link starts before it). A task list item's
checkbox is text there, `![^1]` wraps a defined footnote call in an image,
and a paragraph opening with a leaf or container directive line
(`::name[label]`, `:::name[label]`, which markdownlint's directive
extension parses) has that line read as no text. Over the corpus and the
reference grid (`__test__/lint/helpers/reference-grid.ts`, 18 forms with and
without definitions in 18 placements, and 30 label shapes) the data agrees
entry for entry, in markdownlint's map order.

MD051 builds the fragments a document defines as markdownlint does:
`#top`, each heading's GitHub fragment (its data, escapes' values, code
and math data, links' labels; never an image, a reference, a resource, a
character reference, an autolink, inline HTML, an emphasis sequence, or a
setext heading's line endings and prefixes), suffixed `-1`, `-2` on a
repeat, a heading's `{#anchor}`s, and each opening HTML tag's `id` (an
`<a>`'s `name`), HTML blocks' tags included. It checks every link's
destinations (its images' and the links in its images' labels too, as
markdownlint reads them all under the link) and every definition's, a
docfx tab heading's link left out. Over the fragment grid
(`__test__/lint/helpers/fragment-grid.ts`, 35 heading shapes in 8 link forms)
and 19 anchor shapes it agrees finding for finding.

MD055, MD056, MD058 and MD060 read tables through one internal helper
(`src/internal/lint/tables.ts`): the kit's `table` nodes give the tables and
their lines, and each row's tokens are read from its raw line as micromark
tokenizes it (its text after its containers' markers and indentation,
trailing whitespace included, split at each pipe no backslash escapes, a
code span, inline math or a link hiding none), its cells opening at each
pipe, the last pipe and the blanks after it closing the last cell. The
delimiter row holds its indentation, so it and its first cell start past
the containers' markers alone. markdownlint's directive extension ends a
table before a leaf directive (`::name`), a container directive's opening
(`:::name`) and an open container directive's closing fence (`:::`), each
with an optional `[label]` then `{attributes}` and nothing after, read past
the line's containers in any of them, where the kit's parser reads one more
row; the directive grid (`directiveGrid`, 32 lines in 4 containers, with
and without a container directive open) agrees finding for finding. Over the table grid
(`__test__/lint/helpers/table-grid.ts`, 36 shapes in 9 placements, CRLF and bare
CR among them) and the corpus, the kit's tables start and end where
micromark's do, row for row, with one parser-reading difference (below).

markdownlint parses leaf and container directives (its directive extension,
inline ones off), which the kit's parser reads as paragraph text. One
internal helper (`src/internal/lint/directives.ts`) reads them in micromark's
own grammar (micromark-extension-directive's name, label and attributes
factories): `directiveLines`, each leaf (`::name`), container opening
(`:::name`) and open container's closing fence (`:::`), past the line's
containers (a lazy line's blockquote markers too) and never inside a code,
HTML or math block or the front matter; `directiveIndentedCode`, the lines
indented four or more after one, which micromark reads as code; and
`paragraphBreaks`, those lines and a math block's, where micromark ends a
paragraph inside one of the kit's and starts another. The tables end
before a directive line; MD032 ends a list before a directive line left of
its top-level item's content, the next item at any depth opening another
list; MD027 reads the indented lines as code; the reference data scans
each paragraph segment alone and reads the definitions opening one.
`directiveGrid` is pinned by MD056 and MD058, `directiveBlockGrid`
by MD012, MD022, MD027, MD031, MD032, MD046 and MD058, the reference
shapes after a break by MD052, MD053 and MD054 (and the setext headings
holding references, by MD052 and MD053), and
`directive-readings.test.ts` pins 27 inputs through all 53 rules, the
remaining differences named below and in Lint known limitations.

### Lint failure posture

A markdown document always parses except one nested past the kit's
hardening cap. Both hosts report that as one finding per rule at the
refusal, `detail` the parse error's message, because markdownlint gives a
rule no failure channel and the two hosts must agree. A rule's own `throw`
propagates (in `lintEffect`, a defect); markdownlint reports or rethrows it
per its `handleRuleFailures`. `LintRule.LintRule.make` with bad metadata throws.

### Lint observability

Three named spans: `effected.markdown.MarkdownLint.lint` on `lintEffect`, and
`effected.markdown.MarkdownlintConfigFile.read` and `.load`. Everything else is
a plain synchronous function; no logging, no metrics.

### Lint testing

- **The golden corpus.** savvy-web/systems' five changeset rules
  (CSH001–CSH005, savvy-web's house style, which no kit package provides)
  are kept as test-only copies under `__test__/lint/rules/`, an engine-fidelity
  corpus rather than API, and
  `__test__/lint/fixtures/changesets/golden.json` holds all 113 markdown inputs
  systems' own rule tests lint, with both systems engines' diagnostics,
  captured by a committed harness that regenerates the file byte for
  byte[^golden-readme]. The programmatic host equals systems' markdownlint
  output exactly on all 113, and systems' programmatic output exactly
  (order, line, column, message) on the 102 where systems' two engines agree.
  The eleven disagreements are all CSH005; the port follows systems'
  markdownlint engine, and the count is pinned.
- **A real markdownlint.** `markdownlint-host.test.ts` imports the
  exact-pinned `markdownlint` devDependency, 0.42.2 like the vendored
  source and the copy the workspace root's `markdownlint-cli2` 0.24.2
  resolves, through a variable specifier so no `src/` type resolves
  against its declarations, and runs the adapted rules in it:
  byte-identical to the golden, `applyFixes` over the mapped `fixInfo` equal
  to `MarkdownEdit.applyAll` over the kit edits (LF, CRLF, frontmatter,
  astral characters), `frontMatter` numbering, inline disable comments, one
  parse per file, and every adapted rule accepted by markdownlint's own
  custom-rule validation[^host-tests].
- `position-mapping.test.ts` pins setext, multi-line, frontmatter, CRLF,
  bare `\r`, UTF-16 and every `fixInfo` branch.
- **The differential harness** (`__test__/lint/helpers/differential.ts`) proves
  every rule port: it runs one kit rule and the markdownlint rule of the same
  name, each alone, over the corpus (each fixture as written, as LF and as
  CRLF) plus each test's extra inputs, compares the findings as an ordered
  list field by field, then compares the text the two engines' fixes produce
  (`MarkdownLint.applyFixes` against markdownlint's `applyFixes`). Each rule's
  test asserts the exact list of divergences, normally empty, so a divergence
  that appears or disappears fails. `differential-harness.parity.test.ts` holds the
  harness to a positive control (a faithful throwaway MD047, zero
  divergences) and negative ones (a late line, a missing finding, a wrong
  fix). The oracle is the exact-pinned `markdownlint` devDependency, 0.42.2.
  `fixesDifferential` applies the fixes of several rules enabled together in
  both engines over the corpus as written, as CRLF and as bare CR, and
  compares the text: `multi-rule-fixes.parity.test.ts` runs every ported rule
  together and five pairs whose fixes meet, each at zero divergence.
  `settingsDifferential` runs the same comparison over named settings cases
  and a few probe documents without the corpus: every rule with settings is
  held to zero divergence on non-canonical values (quoted numbers, `0` and
  `1` for booleans, `null`, numbers for strings, per-level items as
  written), and the residues below are pinned by count. Every file that
  reads the harness is named `.parity.test.ts`, 59 in all: the 53 rule
  tests and six beside them.
- **The vendored corpus.** `__test__/lint/fixtures/markdownlint/` holds 437
  byte-identical copies of upstream's `test/*.md` at tag `v0.42.2`, copied
  from the `.repos/markdownlint` submodule by
  `scripts/capture-markdownlint-corpus.mjs` (no arguments, idempotent), whose
  `README.md` records the tag, the commit and the count. Never edit a fixture
  by hand; re-run the script after re-pinning the submodule.
- **The corpus runs as a sample on pull requests and in full for a
  release.** The harness builds its corpus through `Corpus.select` from
  [`@effected/testing`](testing.md). At sample depth, which is every pull
  request and every local run, it is the 11 fixtures
  `__test__/lint/helpers/corpus-sample.ts` names; at full depth
  (`EFFECTED_TEST_DEPTH=full`, which
  `pnpm test:full --project @effected/markdown` sets) it is all 437.
  Each test's extra inputs run at both depths. The sample is generated,
  never edited by hand:
  `pnpm --filter @effected/markdown run corpus:sample --write` rewrites
  it in two deterministic steps.[^choose-sample] First, every corpus fixture
  a test names by file name: those are the recorded divergences and the
  inputs markdownlint itself throws on, and a test that pins what happens on
  a fixture must find it at every depth. Second, a rule cover, chosen
  greedily by rules gained per byte with ties by name, in which every rule
  markdownlint reports anywhere in the corpus reports somewhere; a pass
  costs time in proportion to the bytes it lints, so a few small fixtures
  beat one large one. `corpus-sample.parity.test.ts` holds the sample: at
  every depth all 53 built-in rules must report somewhere in it, and at
  full depth it must still cover every rule the whole corpus
  reports.[^corpus-sample-test] A sample name the corpus lacks stops the
  harness loading, at either depth.
- **Exact corpus counts are a full-depth fact.** The corpus length, each
  rule's `ORACLE_FINDINGS_*` count and the fix counts go through
  `Corpus.pin`, which asserts at full depth and nothing at sample depth. A
  check that a setting changes the default count runs at full depth only,
  through `Depth.whenFull`. `deep-image-labels.parity.test.ts` nests 50
  levels at sample depth and 50 and 300 at full.
- **The sample is deliberately small, and its coverage is re-measured when
  it changes.** Each rule's hand-written inputs carry nearly all of the
  source coverage: the lint source is covered 99.34% by line and 93.08% by
  branch at sample depth, against 99.51% and 93.85% over the whole corpus, by
  the lint's own tests alone, on 2026-12-31. Growing the sample was measured
  when it was chosen
  ([the corpus-sample measurement](../measurements/corpus-sample-test-time.md)).
  The global coverage thresholds would not notice a drop in one package, so
  measure both depths when the sample changes, and add fixtures in
  `choose-sample.ts` if the two drift more than a point apart:

  ```sh
  VITEST_AGENT_CONSOLE=passthrough CI=true EFFECTED_TEST_TIER=fast pnpm exec vitest run --project @effected/markdown --coverage --coverage.reporter=text-summary --coverage.include='packages/markdown/src/{InlineDirectives,Lint*,MarkdownLint,Markdownlint*,PositionMapping}.ts' --coverage.include='packages/markdown/src/internal/{lint,rules}/**' packages/markdown/__test__/lint
  ```

  That is the sample side; add `EFFECTED_TEST_DEPTH=full` in front for the
  full side. The includes keep the parser out of the numbers. The vitest-agent plugin suppresses coverage report output in
  agent mode, and `VITEST_AGENT_CONSOLE=passthrough` restores it.
- **Hostile-input growth checks.** `inputs.hostile.test.ts` lints seven shapes that
  once made a lint with every rule superlinear (a 400-column table with CJK
  cells, 2,000 unclosed fences in list items, a 9,000-block mixed document,
  3,000 lines in blockquotes 40 deep with inline HTML, one paragraph of
  60,000 code-span, link and lone `$` groups, one 198 KB line holding an
  inline data-URI image, one line of 16,000 HTML comments), two shapes MD036
  reads (2,000 HTML blocks each holding an emphasis line, one paragraph of
  40,000 emphasis spans), two shapes MD030's list end reads (a blockquote of
  20,000 one-item lists, a list nested 40 deep in a blockquote before 20,000
  quoted blank lines), one line of 20,000 reversed links beside code spans
  (MD011), 2,000 images holding references beside 2,000 definitions (MD039,
  MD042, MD059), one image label naming an 80 KB definition 8,000 times
  (once a `RangeError`: a label's re-parse appended each named definition's
  source, where it now appends one stand-in per distinct label), one line of
  20,000 bracketed spans and addresses and one
  line of 24,000 unclosed inline HTML tags, and 10,000 URLs in emphasis
  after a bracket in inline math, the block's rest re-read once (MD034),
  one line of 20,000 undefined references and 20,000 uses of one label
  beside 20,000 duplicate definitions (MD052), 20,000 unused definitions
  (MD053), 5,000 repeated headings with 20,000 fragments in another case
  (MD051), a table of 20,000 rows and a row of 50,000 pipes (the table
  readers), ratio guards for MD054 over every style disallowed, MD051 over
  repeated headings, MD055 over a tall table and a run of pipes, the math
  re-read, undefined references, alternating images and links, label
  starts closed in reverse, images naming one long definition, images
  nested in one label and images nested in one another's labels (MD049
  and MD052), `applyFixes` over
  90,000 fixes, and the settings that drive a loop or a repeat, and holds
  each to linear growth through `Growth` from
  [`@effected/testing`](testing.md): four times the input must cost under
  ten times the CPU time, where linear work reads about four and a per-item
  rescan about sixteen (the single-rule ratio guards are held under
  eight).[^hostile-inputs-test] No unit bounds an elapsed time: a ceiling in
  milliseconds held on the machine that set it and failed on a loaded
  runner, where a ratio holds on both. The reading pass's own readers (the
  comment mask and the front matter count) are measured there too. A setting
  has no input to scale, so the capped ones (`spaces_per_tab`, `indent` and
  `ul_single` at `1e9`, `lines_above` at `1e8`) are held flat in the setting
  instead: a setting a million times larger must cost under four times as
  much, beside the assertion that the fix is capped. `lines_above: 1e999` is
  infinity and keeps only its answer. The file's suffix places it in the
  hostile tier, which runs one file at a time and never in the fast tier
  (see [the test tiers](../decisions/vitest-test-tiers.md)); run it with
  `pnpm test:hostile --project @effected/markdown`.

### Lint known divergences

- GFM pads a short table row to the header's width, and the kit tree
  carries the padding as zero-width cells, so a kit rule cannot count the
  cells an author wrote; the CSH005 port reports a short row's padded cells
  as empty values where systems' micromark rule reports "too few columns".
  Pinned by a test.
- A parse refusal (a document nested past the hardening cap) is reported
  per rule at severity `error` in the programmatic host, whatever the rule's
  configured `severity`; under the adapter markdownlint applies the
  configured severity to the same refusal finding. Pinned by a test
  (`host-config.test.ts`).
- `InlineDirectives` creates its comment regex per `resolve` call.
  markdownlint's is global and module-level, so an unclosed inline comment
  leaves its `lastIndex` set and the next document's first line is searched
  from that position. The kit carries the position from line to line within
  one document, as markdownlint does (pinned by a test), and never into the
  next document, so a lint does not depend on what was linted before it.
  Deliberate; no cross-document test pins it.
- MD047's fix and `MarkdownLint.applyFixes`'s line-ending rewrite use the
  source's most common line ending, and `\n` when the source has none. markdownlint takes `os.EOL` there, so on Windows it writes
  `\r\n` into a file with no line break where the kit writes `\n`. Identical
  on every other platform; not pinned, since CI runs on Linux.
- Under `MarkdownlintAdapter`, MD025 and MD041 read an HTML block's comment
  from markdownlint's masked lines, because markdownlint hands a custom rule
  no unmasked text, where the programmatic host and markdownlint's own rules
  read the comment as written. The mask keeps `<!--` and `-->` and replaces
  the body with `.` runs, so a comment that is not one to markdownlint
  because its body ends in `-` (`<!-- a --->`) reads as one under the
  adapter: before `# Title`, markdownlint's MD041 reports line 1 and the
  adapted MD041 nothing; before two h1s, markdownlint's MD041 reports line 1
  and the adapted MD025 reports the second h1 instead. A comment whose body
  starts with `>` or `->` keeps those characters through the mask, so both
  hosts agree there. Pinned by a test (`markdownlint-host.test.ts`, the two
  inputs and a control).
- MD012 under `maximum: 0`: markdownlint 0.42.2 throws on a file that is
  all front matter with no final line break (`front-matter-no-crlf.md`,
  LF and CRLF, 2 inputs). Its content is one empty line numbered one past
  its per-line enabled state. The kit reports nothing there, which the pin
  asserts. Pinned by a test as an upstream failure, not a port difference.
- **A list opening `01.` interrupts a paragraph here, not there.**
  micromark lets an ordered list interrupt a paragraph only when its
  number's first digit is `1`; CommonMark (and the kit, after its reference
  parser) reads the start number, so `- Item\n  01. One` nests a list in the
  kit and continues the paragraph in micromark. MD029 under `style: one` or
  `zero` then reports that list's items, which markdownlint never sees
  (`list-item-prefix-alignment.md`, LF and CRLF), and MD030 under an
  `ol_single` other than its default reports their spacing. Matching it needs
  the parser to read micromark's rule. Pinned by tests (MD029 2 inputs under
  each of `one` and `zero`; MD030 2 under each of two `ol_single` cases).
- **A quoted blank line closes a footnote in a blockquote here.** The kit
  ends a footnote definition nested in a blockquote at a quoted blank line
  (the parser difference [`markdown`](markdown.md) records), where micromark
  keeps it open, so in `> [^1]: x\n>     - a\n>     - b\n>\n>     - c` the
  kit reads `- c` as a new list and markdownlint as the same, now
  multi-line, list. MD030 under single and multi counts that differ reports
  it. Pinned by a test (1 input of the list-end grid).
- MD038 where a line ending is a code span's padding (`` `\n  x  \n` ``):
  markdownlint's range for the spaces beside it runs past the line's end,
  and it throws on its own `range`; the kit reports the spaces, its range
  cut to the line. Pinned by a test as an upstream failure (4 inputs of the
  code-span grid).
- MD042 for an empty link spanning lines: markdownlint's range (the link's
  end column less its start column) runs past the first line, and it throws
  on its own `range`; the kit reports the link, its range cut to the line.
  Pinned by a test as an upstream failure (2 inputs: a label across lines,
  and a label ending in a line break).
- MD039 for a label ending in non-ASCII whitespace on its first line:
  markdownlint's `trimEnd` trims any Unicode whitespace (a no-break, em,
  en, ideographic or narrow no-break space, a byte order mark, a vertical
  tab) but its re2 space pattern, whose `\s` is ASCII, matches none, so it
  reports the line before the closing bracket's, line 0, and throws on its
  own `lineNumber`; the kit reports the label's line, with no range. Pinned
  by a test as an upstream failure (9 inputs). Off the first line the kit
  reads such whitespace as markdownlint does.
- MD027 after a tab right behind a blockquote marker (`>\ttab`):
  markdownlint reports a range over the partly consumed tab and throws on
  its own `range`; the kit reports nothing. Pinned by a test as an upstream
  failure (1 input).
- MD007 under a negative `indent`: markdownlint's fix deletes past the end
  of a nested item's line, and markdownlint throws on its own `fixInfo`; the
  kit's deletion stops at the line's end. Pinned by a test as an upstream
  failure (3 inputs under `indent: -2`).
- **A fractional or NaN MD007 indent fixes whole columns.** markdownlint's
  fix counts are the raw arithmetic (`deleteCount: 1.5`, `padEnd(0.5)`,
  `NaN`), which its own `applyFixes` truncates. A kit edit is whole
  characters, so its `fixInfo` carries the truncated count, and none where
  that leaves nothing to do. The text the fixes leave is markdownlint's.
  Pinned by a test (31 inputs over `indent: 1.5`, `indent: "x"` and
  `start_indent: 2.5`).
- MD043 under any `headings` that leaves a required heading unmatched:
  markdownlint 0.42.2 throws on the same all-front-matter file
  (`front-matter-no-crlf.md`, LF and CRLF) when it reports the end of file,
  numbered one past its per-line enabled state; the kit reports it on the
  last line. Under a `%` entry, markdownlint also throws on an empty heading
  the walk reads against it, taking a level from a failed match
  (`MD030-warning-message.md`, `headings-without-content.md`, LF and CRLF,
  and one extra); the kit reads no match and reports the heading. Pinned by
  a test as upstream failures (2 inputs under each of ten settings cases, 5
  more under the `%` case).
- MD012 under `maximum: 0` on a document of nothing but blank lines:
  markdownlint deletes every line. n lines hold n - 1 line breaks, so n
  disjoint kit edits cannot each delete one: the last line's delete is an
  empty edit, which carries no `fixInfo`, since an empty edit changes
  nothing where markdownlint's delete of that line alone would remove a
  line break. The kit edits still apply to markdownlint's text. Pinned by a
  test (two and three blank lines, 2 inputs).
- Two or more leading byte order marks: markdownlint drops one before it
  reads front matter, so a second is text there and no block after it is
  front matter. micromark then drops one more before it parses, while
  markdownlint slices each token's text from the text it kept, so every
  token text it reads runs one character behind: an ATX `#` sequence reads
  as a line break and a setext underline as a line break and `--`, and
  markdownlint's `getHeadingLevel` reads both as level 1. `@effected/markdown`
  drops no mark, so any source opening with two or more marks can diverge
  wherever a rule reads a heading level, a range or a token's text. Observed
  against markdownlint 0.42.1 over 1 to 4 marks, and the pinned inputs hold
  under 0.42.2: two marks before `# Title`
  are a heading there and text here (MD041); two marks before a `---` block
  give a thematic break and a setext heading on line 2 there, a setext
  heading on line 1 here (MD022); three or four marks before a `---` block,
  with or without a title, make its setext heading markdownlint's level-1
  title (MD025 reports the later h1s, MD041 nothing) where the kit reports
  MD041 on line 1. Matching it needs the parser to drop the mark. Pinned by
  a test (MD041 2 inputs, MD022 1, MD025 1).
- **The kit bounds a setting where markdownlint hangs or throws.** Settings
  are document content (an inline `configure-file` comment), so a count or a
  width that drives a loop or a `repeat` is input. MD022 counts blank lines
  beside a heading, and every line past the document's edge reads as blank:
  markdownlint loops through them one by one, forever under `lines_above:
  1e999`, where the kit stops at the edge and counts the rest at once (the
  same count for any finite setting, pinned against markdownlint up to 500).
  A repeat is capped at 1,000: MD010's spaces per tab (markdownlint throws
  `RangeError` at `spaces_per_tab: 1e9`), the blank lines an MD022 fix
  inserts, and the spaces an MD007 or MD030 fix pads (`indent: 1e9`,
  `ul_single: 1e9`). An empty MD044 name, whose pattern matches nothing at
  every word boundary and loops markdownlint forever, is passed over. No fix differs below the cap. The capped settings are pinned in `inputs.hostile.test.ts`, the empty name in `MD044.parity.test.ts`.
- **The kit reads a setting markdownlint throws on.** An invalid
  `front_matter_title` pattern (`"("`) reads as the default pattern in
  MD001, MD025 and MD041, where markdownlint's `new RegExp` throws; a truthy
  `ignore_code_languages` that is not a list reads as no languages in MD010,
  where markdownlint calls `.map` on it and throws; a truthy MD043
  `headings` that is not a list, or a `%` entry that does not compile when
  the walk compares it with a heading of its level (markdownlint compiles it
  only then), reads as the default (no required headings), and an item that
  is not a string (`[["# A"]]`) reads through `String`, where markdownlint
  throws; an MD044 `names` list holding a value that is no string reads as
  no names, where markdownlint calls string methods on it and throws; an
  MD059 `prohibited_texts` that is truthy but no list, or a list holding a
  value that is no string, reads as the default, where markdownlint calls
  `.map` and string methods on it and throws; an MD052 `ignored_labels`
  or MD053 `ignored_definitions` that is truthy but not iterable (a number,
  `true`, a plain object) reads as the default (`["x"]`, `["//"]`), where
  markdownlint's `new Set` throws (a string is the set of its characters
  in both); a
  value whose conversion
  to a primitive throws reads as absent. Pinned by tests (MD001 42 inputs,
  MD025 32, MD041 32, MD010 33, each a markdownlint throw; MD043 by seven
  hand-written cases, the oracle throwing on each; MD052 and MD053 by a
  hand-written case each over a number, `true` and an object).
- **A fractional MD013 limit reports no range.** markdownlint reports a
  fractional limit's overflow as fractional columns (`[51.5, 69.5]`); a kit
  range is whole columns, so the kit's finding carries none, with the same
  line and detail. Before this the kit threw a schema error out of `lint`.
  Pinned by a test (29 inputs).
- **An empty insert carries no `fixInfo`.** MD022 compares a per-level
  `lines_above` / `lines_below` item as written (`["2"]`, `[null]`,
  `[true]`) and a fractional count as a number, so markdownlint can report a
  heading whose blank lines are right, with a fix inserting nothing
  (`{ insertText: "" }`). The kit reports the same finding, but an empty edit
  maps to no `fixInfo`. MD012 under a negative `maximum` reports every line,
  which is the all-blank case above: the last line's delete differs. The
  text the fixes leave is markdownlint's in both. Pinned by tests (MD022 41
  inputs, MD012 16).
- **A decoded and an escaped reference in one text node.** MD013 tells a
  decoded named reference from one the parse left as text by looking for it
  in the text node's value, so an escaped `\&amp;` later in the same node
  makes an earlier decoded `&amp;` read as text, and its link line stops
  being link-only. Pinned by a test (1 input).
- **A tab after spaces before a math fence in a container.** The math fence
  patterns read spaces only, where micromark expands a tab to its column, so
  in a blockquote `> \t$$` opens math to micromark and not to the kit, and
  `>   \t$$` the reverse. A probe across containers found 92 such readings,
  all in blockquotes, in MD033, MD045 and MD060. Pinned by a test (MD060 1
  input, MD033 1).
- **HTML inside an undefined reference is reported twice by markdownlint.**
  From 0.42.2 markdownlint's micromark-parse copies a bracket's `htmlText`
  events into the artificial `undefinedReference` token it builds for MD052,
  so its MD033 reports an element in `[<b>x</b>]`, `[<b>x</b>][]`,
  `[x][<i>y</i>]` or a label spanning a line break twice, at the same
  column. The kit reports it once, as 0.42.1 did; a defined reference is
  reported once by both. Pinned by a test (MD033 4 inputs). The same copy
  takes `autolink*`, `codeText*`, `attentionSequence` and `mathText*`
  events, but MD049 and MD050 were ported without a double count. MD054
  is not spared: markdownlint reports an autolink in an undefined
  reference's label twice, the kit once. Pinned by a test (MD054 3 inputs,
  under `autolink: false`). MD034 is spared: micromark links no literal while a label opener
  before it is unbalanced, so a bracket holds none to copy. MD038 is spared: the copy takes a code span's `codeTextData` and
  `codeTextPadding` but not its `codeText` token, which MD038 walks, so it
  reports a code span in an undefined reference once (the code-span grid
  pins `[\`  x\`][undef]`).
- **A list re-split by a directive line.** micromark ends a list before a
  directive line left of its item's content and opens new lists past it;
  MD032 reads that split, but MD005, MD007 and MD029 read the kit's one
  list (`- a\n  - b\n::leaf\n  - c\n- d`: markdownlint's MD005 on line 5
  and MD007 on line 4; `1. a\n::leaf\n2. b`: its MD029 on line 3). Pinned
  by a test (3 inputs, `directive-readings.test.ts`).
- **Other rules read a directive line as paragraph text.** MD033, MD034,
  MD036 and MD041 read the kit's paragraph, the directive line in it:
  markdownlint's MD041 on a setext heading whose text is a directive's
  neighbour, its MD036 on a lone emphasis line before a directive, its
  MD034 on a URL in a directive's label, and the kit's MD033 on a tag a
  directive line splits. Pinned by a test (4 inputs).
- **A directive line as a list item's content.** micromark ends the item's
  paragraph at it, so the next unindented line is no lazy continuation; the
  kit reads one (`- ::leaf\ntext`, `- :::note\ntext`: markdownlint's
  MD032 on line 1; `- :::note\n| a |\n| - |`: its MD032 on line 1 and
  MD058 on line 2). Pinned by a test (3 inputs,
  `recorded-divergences.test.ts`).
- **A container directive's content in a blockquote.** micromark reads the
  whitespace past the quote marker inside a container directive as its
  content's indentation; the kit reads paragraph text and reports MD027
  (`> :::note\n>  text\n> :::`: kit-only MD027 on line 2). Pinned by a test
  (1 input).
- **A definition right after a closing fence, to MD034.** The reference
  data reads it as a definition, as micromark does; MD034 reads the kit's
  tree, where it is paragraph text, and reports its URL
  (`:::note\ninside\n:::\n[r]: https://r.example`: kit-only MD034 on line
  4). Pinned by a test (1 input).
- **MD027 on a quoted math block's inner line.** micromark has no
  `linePrefix` there; the kit, reading no math in its tree, reports the
  whitespace (`> $$\n> x\n>      foo\n> $$`: kit-only MD027 on line 3).
  Pinned by a test (1 input).
- **Container readings found by fuzzing.** Four composed documents differ
  in a container's reading, unminimised: MD028 after quoted math and a lazy
  line (kit only, `> $$\n> math\n> $$\n[collapsed][]\n \n> x`); MD032
  after an unclosed fence in a list item, a whitespace line and a quote
  (kit only); MD032 on math in a list item before a table-like line
  (markdownlint only, two lines); a top-level table after a quoted table
  (kit-only MD055, MD056 and MD058). Pinned by a test (4 inputs, the
  documents as found).
- **markdownlint throws on `text\n:::\n---\n`.** Its MD026 reports a range
  its own validation refuses, and the lint fails; the kit reports MD026
  and MD041. Pinned by a test.
- **A setext heading after a definition.** micromark's heading token starts
  at the definition, so markdownlint reports no MD022 (and, with the
  definition indented, its MD023 on the definition's line); the kit's
  heading starts on its text and MD022 asks for a blank line above it
  (`[d]: /u\nTitle\n---`: kit-only MD022 on line 2; the same with the
  definition indented one space: that, and markdownlint's MD023 on line
  1). Pinned by a test (2 inputs).
- **A setext heading directly after a math block or a leaf directive.**
  micromark ends the math block or reads the directive line, and its
  heading starts on the line after, so markdownlint's MD022 asks for a
  blank line above the heading (and inserts it) and its MD041 reports the
  document's first line, which is no heading. The kit's parser reads the
  block's lines as the heading's text: its heading starts on the
  document's first line, with nothing above it, so the kit reports
  neither and leaves the text as is (`$$\nm\n$$\nTitle\n===`:
  markdownlint's MD022 on line 4 and MD041 on line 1; `::leaf\nTitle\n===`:
  its MD022 on line 2 and MD041 on line 1; with text and a blank line
  before the math, its MD022 alone). References in the heading read as
  they do in a paragraph (see the reference shapes). Pinned by a test (4
  inputs).
- **A list after nested container directives close.** In
  `:::a\n:::b\n- a\n:::\n- b\n:::\n- c\n:::\n- d` both read the same
  directive lines (lines 1 and 2 open, 4 and 6 close; line 8 is no
  directive). markdownlint reports MD032 on lines 3, 3 and 5; the kit
  reports those, MD032 on line 5 a second time, and MD032 on line 7. The
  cause is not found. Pinned by a test (1 input).
- **A table whose header row looks like a delimiter row.** micromark reads
  `a\n[x][y]\n| - | - |\n| - | - |\nb` as a table with `| - | - |` its
  header; the kit's parser reads none, so the table rules miss
  markdownlint's MD055 and MD056 on line 5 and MD058 on line 3. Pinned by
  a test (1 input).
- **MD025 with undefined references in a container.** In
  `- [javascript][]\n  # H\n  [*javascript*][used]\n  # H\n    [u6]: /u6`
  the kit reports MD025 on line 4 and markdownlint nothing; the cause is
  not found. Pinned by a test (1 input).
- **A table row that is a lone `|`.** micromark continues a table through
  it; the kit's parser, following cmark-gfm (a row must hold a cell to
  continue a table, `matches` in `extensions/table.c`), ends the table
  before it and reads the line as a paragraph. The table rules read the
  kit's table. Pinned by a test (MD055, MD056 and MD058 2 inputs each).
- **An MD051 `ignored_pattern` that does not compile.** markdownlint
  passes the setting to `new RegExp`, which throws on a pattern that does
  not compile (`(`), and the lint fails. The kit reads it as the default,
  `^$`. A pattern that compiles runs as written in both. Pinned by a test
  (4 patterns).
- **MD052 and MD053 enabled with no micromark rule beside them.**
  markdownlint parses with micromark only when an enabled rule's `parser`
  is `"micromark"`, and its MD052 and MD053 (`parser: "none"`) read their
  reference data from those tokens: enabled with none beside them (a
  config of `default: false` and MD052 alone), they read none and report
  nothing. The kit reports what they report under markdownlint's default
  config, which enables many micromark rules. The differential runs the
  oracle beside a rule that asks for micromark (`READS_MICROMARK_UNASKED`
  in `__test__/lint/helpers/differential.ts`). Pinned by a test (1 input).
- **Findings come in rule order.** `MarkdownLint.lint` returns findings in
  the order of the rules it was given, each rule's in the order it reported
  them; markdownlint sorts its results by rule name, then line. With the
  rules in name order (the order of `LintRules.all`) the two agree except where one
  rule reports lines out of order: over the corpus in LF and CRLF, 2 of 874
  inputs, `lists-in-blockquote.md`, where MD004 walks a nested list in a
  blockquote and reports lines 68 and 69 before 65. With the rule list
  reversed, 64 differ. `MarkdownLint.applyFixes` sorts its findings into
  markdownlint's order itself, so the fixed text does not depend on either.
  Pinned by a test (`multi-rule-fixes.parity.test.ts`).

- `MarkdownlintConfigFile` loads no JavaScript config (`.markdownlint.cjs`, `.mjs`) and
  none of cli2's own options files (`.markdownlint-cli2.*`). A directory
  holding only such files goes in `MarkdownlintConfigFile.Resolved.skipped` and the walk
  continues to its parent; cli2 would load the JS config and stop there.
  Named directly or by `extends`, such a file fails `unsupported`. Beside a
  supported file it is not reported: cli2 prefers the supported file.
  cli2's `.markdownlint-cli2.*` layering, its `config` merge across
  directories and its `overrides` are not modelled. Pinned by a test.
- `MarkdownlintConfigFile` parses content as JSONC (trailing commas allowed) and then as
  YAML, whatever the extension, as cli2 does, but without the TOML parser
  cli2 tries between them: TOML content in a `.markdownlint.json` (or any
  config) fails `parse`, where cli2 accepts it. No `.markdownlint.toml` is
  looked for on the walk, in either. Pinned by a test.
- `MarkdownlintConfigFile` reads `extends` as a file path only. markdownlint falls back to
  module resolution when the path is not a file, so `"extends":
  "markdownlint/style/prettier"` or a shared `@org/markdownlint-config`
  works there, and it expands a leading `~` to the home directory. The kit
  reads each as a path relative to the extending file and fails
  `extends-missing`. Deliberate: the design limits `extends` to relative or
  absolute paths. Pinned by a test.
- `MarkdownlintConfigFile` detects an `extends` cycle by resolved path, lexically, without
  following symlinks: a chain that re-enters one file through a symlink
  alias runs to the 16-link cap and fails `extends-depth` rather than
  `extends-cycle`.
- `MarkdownlintConfigFile` refuses, as `unreadable`, a config file that is not a regular
  file (a directory, a FIFO, a device), before reading it: a device or FIFO
  reports size 0, so the size cap alone would not bound the read.
- `MarkdownlintConfigFile` fails `parse` for a parsed value that is not an object (an
  array, a scalar), where markdownlint reads it as `{}`; an empty document
  (empty, whitespace or comments only, a bare `null` or `~`) reads as `{}`,
  as in cli2. It
  fails `parse` for a truthy non-string `extends`, where markdownlint throws
  a `TypeError` out of its callback. A falsy `extends` is left in place
  and not followed, as markdownlint does. Pinned by tests.

### Lint known limitations

- **Open container directives are tracked across the document.** The kit
  keeps one stack of open container directives for the whole document;
  micromark keeps one per container. An opening inside a blockquote is
  still open below it, and a later `:::` closes it in the kit; a closing
  fence closes the innermost opening whether or not its container holds
  it. It moves list ends (`> :::a\n> - x\n\n- a\n:::\n- b`: kit-only MD032
  on lines 4 and 6), table ends (`> :::a\n> x\n\n| a |\n| - |\n:::\n| b |`:
  markdownlint's MD055 on line 6, the kit's MD058 on line 5) and MD027's
  reading of a quoted line. Tracking per container would mean following
  each container's own lines through the directive pass. Pinned by tests
  (1 input in `directive-readings.test.ts`, 2 in
  `recorded-divergences.test.ts`).
- **The settings routing gate reads source text.** `settings-routing.test.ts`
  fails a rule module that reads a property of a value named `config`
  (`context.config.x`, a destructured `config.x`, `config[...]`), comments
  set aside. A config reached under another name (`const c =
  context.config; c.x`) passes it, and so does a read after a `//` inside a
  string on the same line.

- **A user-supplied pattern runs as written.** MD051's `ignored_pattern`
  is compiled and run against each fragment as markdownlint runs it, with
  no bound on its matching time: a pattern whose matching takes
  exponential time on a long fragment (`(a+)+$`: 5,064 ms on 26 `a`s and a
  `!`, doubling with each `a`) takes that time in the kit too. The setting
  is the config author's, not the document's. Telling such a pattern apart
  syntactically misreads safe ones, so the kit does not try.
- **MD054's inline fix doubles an escape already written.** Rewriting a
  reference or a disallowed form as an inline link or image, MD054 escapes
  `[` and `]` in the label and `(` and `)` in the destination, exactly as
  markdownlint's `md054.mjs` does, and escapes no backslash. So a label
  holding an escaped bracket (`[a \] b][ref]` with `[ref]: /u`, under
  `full: false` with inline allowed) is fixed to `[a \\] b](/u)`: the
  escaped backslash closes the label early and the link is lost. An image
  label (`![a \] b][ref]`) loses its image the same way, and a destination
  written with escaped parentheses (`[ref]: /u\(v\)`) is fixed to
  `(/u\\(v\\))`, which changes the URL from `/u(v)` to `/u\(v\)`. It is
  kept for parity, not a divergence: both engines apply the same text,
  pinned in `MD054.parity.test.ts`. The two CodeQL "incomplete string escaping"
  alerts on those escaping lines in `MD054.ts` are dismissed for this
  reason; moving the lines could reopen them. `MarkdownLint.fixReport`
  withholds all three.
- Fixes from several findings can meet (MD022's two headings asking for the
  blank line between them). `MarkdownEdit.applyAll` applies every edit and
  refuses an overlap; apply findings with `MarkdownLint.applyFixes`, which
  follows markdownlint's policy and is what the differential harness
  compares with markdownlint's own `applyFixes`.

- markdownlint's micromark runs the math extension; the kit tree carries no
  math. The rules read `$$` blocks from each container's own lines instead
  (the document's, a blockquote's, a list item's, a footnote's, as the tree
  places them, with the container's markers and indentation removed): an
  opening line of two or more `$` with no `$` in its meta, indented at most
  three columns, outside code and HTML blocks, to a closing line of at
  least as many `$` indented at most three columns; an unclosed block ends
  at a lazy line or where its container ends. The headings the kit reads
  inside a block are dropped, and so are lists, fences and tables starting
  past a block's opening line. A line the kit reads as lazy continuation of
  a child container is read at its parent's level when it opens a block,
  since math interrupts a paragraph in micromark. A footnote's indentation
  is taken as four columns from its marker.

- The math extension's inline `$` math is read the same way, from each
  paragraph's, heading's and table cell's source: a run of `$` closed by
  the next run of exactly as many, unless a code span, inline HTML, an
  autolink, a footnote call, or a link's or image's destination starts
  first. A link's or image's label is read inline, so math can open
  there. Inline HTML and images inside math are not reported.

- markdownlint re-parses an HTML block (other than one comment) as
  Markdown with HTML blocks and indented code turned off, and MD033 and
  MD045 report the tags it finds there. The kit's dialects cannot turn a
  construct off, so the kit parses the block's lines as written and
  neutralizes what those two constructs read, then parses again, until a
  parse finds neither. An HTML block that interrupts a paragraph is
  indented four columns, which makes it a continuation line. One right
  after a table gets a leading pipe, which makes it a body row. Any other
  HTML block or indented code block gets a stub line before it. A
  neutralized node is handled whole in one pass: every run after a blank
  line, and every line opening a deeper blockquote, gets its own stub.
  Fences, headings, lists, blockquotes, thematic breaks and tables are
  read as written. The parse runs at most eight times; no corpus block
  and no adversarial shape tried needs more than four. Past the cap, a
  terminal sweep gives every remaining node's lines a stub each and reads
  the block from one more parse, so no line is left unread as code. The
  swept lines and their stubs read as one paragraph, so a tag spanning two
  lines is still read as one tag, with a stub's `x` inside it.

- MD060 measures with a port of string-width 8.3.0 and
  get-east-asian-width 1.7.0's Wide and Fullwidth ranges, the copies
  markdownlint 0.42.2 installs. It does not strip ANSI escape sequences
  first, as string-width does.

- `lintDocument` cannot know the dialect a document was parsed with:
  `MarkdownDocument` does not record it, so it trusts `options.dialect`
  (default gfm) to match the parse on both of its paths. When the given
  parse is not already markdownlint's reading, the source is re-read with
  `options.dialect`; when it is, the parse is reused and the option is never
  checked against it. A caller who parsed as commonmark passes `dialect:
  "commonmark"`; one who omits it gets a gfm re-read on the first path and
  their own commonmark tree on the second.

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
[^markdownlint-types]: markdownlint's `lib/markdownlint.d.mts`, checked against the markdownlint 0.42 that markdownlint-cli2 0.24 runs.
[^golden-readme]: `packages/markdown/__test__/lint/fixtures/changesets/README.md` — producing commit, versions, the capture command and what each field pins.
[^host-tests]: `packages/markdown/__test__/lint/markdownlint-host.test.ts`.
[^host-config-tests]: `packages/markdown/__test__/lint/host-config.test.ts`.
[^config-file-tests]: `packages/markdown/__test__/lint/config-file.test.ts`.
[^choose-sample]: `packages/markdown/__test__/lint/helpers/choose-sample.ts` — the two steps and the coverage measured when the sample was chosen.
[^corpus-sample-test]: `packages/markdown/__test__/lint/corpus-sample.parity.test.ts` — the sample's guard at each depth.
[^hostile-inputs-test]: `packages/markdown/__test__/lint/inputs.hostile.test.ts` — `linear`, `scalingShapes` and `flatInSetting`.
