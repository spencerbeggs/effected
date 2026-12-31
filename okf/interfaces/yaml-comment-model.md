---
type: Interface
title: "@effected/yaml comment model"
description: The per-node comment fields, their attribution rules, one-string storage with its spaces-only escape, and the recorded divergences from the reference implementation.
status: stable
x-okfit-kind: api
resource: ../../packages/yaml/src/internal/composer/comments.ts
tags: [architecture]
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T18:59:27Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:12:07.272Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-30T16:14:33Z
  - by: human:spencer
    at: 2026-12-31T01:26:32Z
x-okfit-integrity:
  generated:
    body: 804ae0be35067fbd
  verified:
    by: human:spencer
    at: 2026-12-31T01:26:32Z
    content: bb0fbeefe79b0396
---

# @effected/yaml comment model

[`@effected/yaml`](../modules/yaml.md) round-trips comments per node: where a
comment is captured, which node owns it, how a run of comment lines is
encoded in one string field, and how the stringifier puts it back. Capture
lives in `src/internal/composer/comments.ts`; emission is spread across the
stringifier's block, flow, explicit-key and compact branches.

Two constraints shape the model. Leading is split from trailing: a single
undiscriminated `comment` field makes a composer attribute own-line comments
*backward*, so `# section` above `b:` re-emits as `a: 1 # section` —
relocating a comment onto the wrong line and construct, a worse fidelity bug
than dropping it. And the fields live on the key and value nodes, not on
`YamlPair`, but for the one line that is neither node's.

## The fields

`YamlScalar`, `YamlMap`, `YamlSeq` and `YamlAlias` each carry
`commentBefore` (own-line comment text directly above), `comment` (strictly
**trailing**) and `spaceBefore` (a blank line preceded the node and its
`commentBefore` block) — `src/internal/node.ts`. `YamlDocument.YamlDocument`
uses the same two names as the node classes: `commentBefore` is the leading header block, and
`comment` the trailing one.

Each field of a collection and of a pair has one meaning:

| Field | Where the comment stands |
| --- | --- |
| `comment` of a scalar or an alias | on the line the node ends on; for a block scalar, in its header; for the value of an entry with a `?`, ahead of the `:` too |
| `comment` of a flow collection | behind the closing bracket, on one line or several |
| `comment` of a block collection | on the lines below the last entry |
| `commentInside` of a `YamlMap` or a `YamlSeq` | on the lines before the closing bracket of a flow collection |
| `comment` of a `YamlPair` | on the line of the `:` of an entry with a `?`, the value on the lines below or absent |

One field for the first two places of a flow collection loses which of them a
comment stood at, and a field whose meaning depends on how many lines the
collection takes makes every reader ask that first. So `commentInside` is its
own field. An empty collection is written `{}` or `[]`, with no line inside,
so its `commentInside` is written behind it, ahead of its `comment`. A
collection in block style has no bracket, and only a caller gives it a
`commentInside`; it is written below the last entry, above the `comment`.

The pair has a slot for the one line that belongs to no node: that of the `:`
below a `?`. The kind of the key does not matter: `? a` and `? [a]` above
`: # c` and a list both give the pair the comment. A key that cannot be
written without a `?`, such as `[a]` in `[a]: # c`, gives it to the pair too.
In `a: # c` the line is the key's, and so is the comment. The writer spells
`? a` as `a:`, so that comment is the key's when the text is read again; the
text does not change.

A comment ahead of the `:` of an entry with a `?` is the `comment` of the key
where the key cannot be an implicit one and has a line with room for it. Behind
the bracket of a flow collection each such comment is the key's. A plain or a
quoted scalar with a line break in its text owns the one on the line it ends on
and hands on those on the lines below it. The writer may spell such a scalar as
a block scalar, which has room for a comment in its header and nowhere else: a
second one, written below the text, would be read as the pair's or the value's.
The writer puts the comment of the key with the key again, with a value or
without one, and never behind the `:`, where it would be read as the pair's.

Any other key hands the comment on. A value that takes one line and has no
comment holds it as its `comment`, so `? a # k` above `: v` is written
`a: v # k`, and with a comment behind the value the two are joined, `? a # k`
above `: 1 # c`. Where the value has no such line, or there is no value, the
comment goes to a simple key, or else to the pair. A key on one line that the
writer gives a `?` for its length alone counts as a simple one here: `? LONG # k`
above `: v` gives the comment to the value, and above a `:` with no value the
key has it, with those on the lines between the two.

An encoded node with the former name for the comment behind a bracket fails to
decode, with a typed error at that key (`refusedFields` in
`src/internal/node.ts`). A decode ignores a key it does not know, so without
that the comment would be dropped in silence. The declared type leaves the
field out, so a reader of it fails to compile.

**Two node slots per entry rather than one pair slot is the whole point.** A
key-line comment and a value's trailing comment become different fields on
different nodes, so neither has to relocate onto the other's line — which a
single pair-level slot forces. Pair-level storage is also what produces a
whole cluster of reference divergences at once (pair-level placement, an
alias drop, a trailing-comment drop on multi-line complex keys), and they
dissolve with the move rather than being patched one at a time. The
generalizable lesson: when a divergence list clusters, suspect where the
data is stored, not the emitter reading it.

## Attribution

Attribution runs forward, and a trailing comment belongs to the last node on
its line. An own-line comment leads the following entry's KEY node
(`commentBefore`, plus `spaceBefore` when a blank line preceded it). A
same-line comment attaches to the entry's VALUE when the value ends on that
line (`a: 1 # t`) and to the KEY when it does not (`push: # only main`, with
the value written below) — so a comment stays on the line its author put it
on. Consecutive own-line comments join with newlines into one run, and blank
lines inside a run embed as extra `\n`s. Own-line comments after a
collection's last entry become the collection's `comment` when at or beyond
its content column and escape to the enclosing scope — through multiple
levels — when shallower, which is what makes a terminal comment land on the
construct a reader would say it belongs to. From the first shallower one on
every comment of the run escapes, whatever its column, and one behind a
comma stays below those above the comma: the comments of a text keep their
order.

The document header is marker-aware. A header block *ahead* of a `---`
marker is the document's `commentBefore`; a header *after* the marker leads
the ROOT NODE; a header with no marker at all forward-attributes to the
first entry's key exactly like any other own-line comment. With `sortKeys`
the header of a marker-less document is only its first comment block, and
only where a blank line divides that from the first entry; it stays at the
top, and a comment directly above the first key moves with the key. A root **block**
collection's terminal comment run escapes to the document — the document is
that collection's enclosing scope, so the escape rule above keeps applying
at the top — while a root **flow** collection's does not, because it sits
inside the brackets with nowhere to escape to.

Two root cases follow from where the writer puts the document's own
`comment`, which is below a `...`. A run above a `...` stays on the root
collection, or it would cross the marker on the next format. And a root that
holds nothing (`{}`, `[]`, `""`, or no content behind a `---`) has no room
for a run, so its comment is the document's `comment`.

## Storage and the spaces-only escape

Storage is the raw post-`#` slice. Alignment spaces, no-space-after-`#` and
bare `#` are all preserved byte-faithfully, because normalizing them at
capture would make the field lossy for the one job it exists to do.

One string, one reserved value — so spaces-only comments carry an escape. A
comment field holds a whole run of comment lines joined into a single
string, and the empty segment `""` is *reserved* as the blank-line-within-a-run
encoding. That is a pigeonhole: with `""` spent, no in-string sentinel can
distinguish a bare `#` (raw slice `""`) from a `#` followed by one space
(raw slice `" "`) from an embedded blank line. The resolution is a
reversible escape rather than a second field or a structured type — a
spaces-only raw slice is stored with one extra trailing space at capture
(`rawCommentText`) and the renderers strip it back off at emission
(`commentBlockLines` / `appendBehind` in the stringifier). The
escape is injective, so a bare `#`, a `#` with a trailing space and an
embedded blank line all round-trip byte-intact. Its **public** consequence
is real and deliberate: the comment-string value a consumer reads off a
node for a spaces-only comment carries that extra trailing space, so the
escaped form is what the field exposes — documented on `rawCommentText`'s
TSDoc and in `packages/yaml/CLAUDE.md`.

## Divergences from the reference

Three divergences from the reference `yaml` package are recorded in one
place — the header comment of `src/internal/composer/comments.ts`. Absent-
value placement: a trailing comment on a valueless `a:` lands on the KEY,
where the reference materializes a null `Scalar` and uses that — identical
bytes, visible only to a consumer reading the field, and matching it would
mean making `pair.value` always-a-node, which breaks every `value === null`
check at runtime rather than at compile time. Plus pre-`#` spacing
normalization and multi-document `...` trailer attribution. Every one keeps
the emitted bytes reparse-stable. Read that header before changing
attribution; do not re-derive the divergences from scratch.

## Emission and the visitor

The stringifier emits comments for every node kind in both block and flow
styles, including the explicit-key and compact branches, and a block scalar
at the document root splices its captured header comment onto its first
rendered line across the bare, `---` and tag/anchor branches.
`preserveComments` delivers what its name promises instead of reaching only
the document comment. Canonical mode (`forceDefaultStyles`) is comment-free
— that is what keeps the e2e harness's byte-equality assertions comparing
structure rather than trivia. The visitor's `Comment` event carries a
`placement`: `"leading"` and `"trailing"` for `commentBefore` and `comment` of
a node, both ahead of its own event; `"inside"` for a `commentInside`, ahead of
the end event of the collection; and `"entry"` for the `comment` of a pair,
between the events of its key and those of its value, at the path and the
depth of the `Pair` event. `YamlFormat.modify`
replaces a value node outright, so the replacement starts comment-free while
the entry's key keeps its own. What is written about the place stays: the
comment and the blank line above a list item, the comment of an empty
value, and a comment between a key and its value. The composer holds the last
one on the key, on the pair, above the value or, behind an explicit key, as the first part
of the value's own comment; the text between the two nodes tells it apart.

Capture and emission are paired code, and a schema change leaves one half
behind. Giving `YamlAlias` the comment triple makes capture work while the
stringifier's `instanceof YamlAlias` guards still skip those fields, so an
alias comment is attached on parse and dropped on emit — a divergence half
closed that reads as closed. That is why the oracle's alias cases assert
byte-intact re-emission, not capture: for a round-tripping format, a test
that reads a field back off the AST proves the parser and nothing else.

A closing bracket is not content. The spec puts no indentation floor on a
flow collection's closer (`x: {\n  a: 1\n}`) and the reference accepts the
shape, so the continuation-indent check in `internal/composer/flow.ts`
exempts a line holding only closing punctuation. Do not re-tighten it — a
check that rejects it also blocks flow-comment parity.

## Verification

Verification is a committed-literal oracle plus a fixed point.
`__test__/comment-model-oracle.test.ts` pins the node-level model against
the reference `yaml` package (`yaml@2.9.0`) on the same convention as [the
explicit-key fixtures](yaml-stringify-options.md): authored once offline
with provenance recorded, the committed literals are the contract
thereafter, and the reference package is never a dependency of the test
run. A real-world workflow fixture stays byte-identical under
`YamlFormat.formatToString` — including `push: # only main`, the case that
separates a key-line attribution from a re-basing one. The compliance
harness described in [the yaml Module](../modules/yaml.md#fixture-corpus-and-compliance-harness)
must hold at 100% through any attribution change, since the composer sits
in the path every fixture exercises.

Formatting is a fixed point for every input of the corpus, and
`__test__/e2e/format-properties.e2e.test.ts` lists no exception. A fixture
that "converges on the second pass" is almost always a comment-**loss**
defect on a single pass — an emitter branch that never emits a node's own
`commentBefore`, or a terminal own-line comment swallowed while hunting for a
value that is not there. Fix the loss; add no list of exceptions.
`__test__/written-form.test.ts` holds one group per defect that broke this.
