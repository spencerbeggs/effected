---
id: "0001"
title: "effect: withDecodingDefaultKey keeps a present undefined instead of defaulting it"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.1"
detect: ["withDecodingDefault(Type)?Key"]
exclude: ["*.md"]
---

`Schema.withDecodingDefaultKey` and `Schema.withDecodingDefaultTypeKey` now apply the default only when the key is absent (Effect-TS/effect#11356). A key that is present with the value `undefined` follows the field's own decoding instead.

This matters only where the field's encoded schema accepts `undefined` (`Schema.UndefinedOr(...)`, or a union with `Schema.Undefined`). Probed on both versions with a `UndefinedOr(String)` field and a `"dflt"` default: an input of `{ k: undefined }` decoded to `{ k: "dflt" }` before and decodes to `{ k: undefined }` now. An absent key still gets the default, and a field whose schema rejects `undefined` still fails on it, as before.

For each hit, check whether the field's schema accepts `undefined` and whether any input (a parsed config, a spread object, an optional option passed through) can carry the key with `undefined`. Where the default must still win, drop the `undefined` from the field's schema, or strip `undefined`-valued keys before decoding. Check the installed `effect` `.d.ts` and the field's schema before changing anything.
