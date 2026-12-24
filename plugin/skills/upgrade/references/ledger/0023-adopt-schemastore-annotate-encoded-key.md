---
id: "0023"
title: "schemastore: describe a key in the published document with `annotateEncodedKey`"
kind: adopt
shows: none
applies:
  "@effected/schemastore": ">=0.39.0"
detect: ["\\.annotateKey\\(", "annotateEncoded\\("]
exclude: ["*.md"]
closes: ["#1673"]
changesets: ["schemastore-annotate-encoded-key"]
---

A `description` given with `annotateKey` is absent from the generated document when the key's schema has an encoding (a `Schema.Class`, `NumberFromString`): it annotates the type side's key, and the document describes the encoded side. For each such key that should carry its description, use `X.pipe(annotateEncodedKey({ description }))` from `@effected/schemastore`, inside `Schema.optionalKey` or outside it. Replace a workaround that widened the key with `Schema.optional`, or that put the description on the value with `Schema.annotateEncoded`. Keep `messageMissingKey` on `annotateKey`. Rebuild the documents and read the diff.
