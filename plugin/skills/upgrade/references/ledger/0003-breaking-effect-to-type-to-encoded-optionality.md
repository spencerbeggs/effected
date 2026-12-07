---
id: "0003"
title: "effect: Schema.toType and Schema.toEncoded infer the selected side's optionality"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.1"
detect: ["Schema\\.(toType|toEncoded)[^A-Za-z]"]
exclude: ["*.md"]
---

A field projected with `Schema.toType` or `Schema.toEncoded` now carries the optionality and mutability of the side it selects (Effect-TS/effect#11165). Before, `toType` took the encoded side's and `toEncoded` the type side's, so a struct built from projected fields could infer a key optional or readonly where the selected side has it required or mutable, or the reverse.

Only the inferred types change. The compiler finds every affected use: build, then read each error at a `toType`/`toEncoded` site or at a struct built from one. Fix the annotation or the call site to the new, correct inference. Do not cast back to the old shape. The kit itself built clean across this change.
