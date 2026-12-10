---
type: Gotcha
title: An annotateKey description never reaches a generated schema for a key whose schema has an encoding
description: "Effect core writes annotateKey onto the top AST node only, and the JSON Schema generator reads the encoded side, so a key whose schema has an encoding chain (a Schema.Class, NumberFromString) loses its description with no error; an identified Struct or Schema.optional keeps it."
status: draft
stale_after: "2027-03-10T00:00:00Z"
tags:
  - dx
  - docs
sources:
  - id: issue-1673
    resource: https://github.com/spencerbeggs/effected/issues/1673
generated:
  by: "okfit/claude-code"
  at: 2026-12-10T06:41:09Z
x-okfit-integrity:
  generated:
    body: c89eb50a95bd724a
---

# An annotateKey description never reaches a generated schema for a key whose schema has an encoding

## What a reader sees

A struct key carries `.annotateKey({ description })`, and `effected schema
build` writes the document. Some keys keep their description and some do not:
the key whose schema is a `Schema.Class` or `Schema.NumberFromString` is emitted
bare (`{ "$ref": ".../InnerEncoded" }`, or `{ "type": "string" }`) next to
neighbours that carry theirs. The build is green and the drift check passes.

## What they will wrongly conclude

That the kit's writer drops a description beside a `$ref`, or that draft-07
cannot carry a sibling of a `$ref`. Neither is the cause: where core keeps the
annotation it already emits the draft-07 `allOf` form.

## What is actually true

The loss is in Effect core, before the kit sees the document.[^issue-1673]
`annotateKey` writes the key annotations into the context of the schema's top
AST node. The generator reads the encoded side, and for a key whose schema has
an encoding chain flipping the encoding replaces that node with the last
link's target, which carries no such context. The `optionalKey` flag survives
because it is applied to the last link too; the annotations are not. So it
hits any key with an encoding, `$ref` or not.

What keeps the description today: an identified `Struct` rather than a `Class`
for the key's schema, or `Schema.optional(X).annotateKey(...)`, which widens the
key's type to accept `undefined`. The kit cannot recover it without reaching
into core internals or walking the source AST beside the generated document,
which the package removed on purpose. Until core carries the annotation, read
the generated document for a described key after adding one, never the source.
The ticket holds the reproduction and the four cases a test will pin once core
is fixed.

[^issue-1673]: `issue 1673`, a trace on the branch that raised it; the schemastore documents are produced by `packages/schemastore`.
