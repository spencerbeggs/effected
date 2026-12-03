---
id: "0009"
title: "effect: core's Yaml.parse returns a Result under YAML 1.2 core rules, and Toml.parse reads TOML 1.1"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["[{ ,](Yaml|Toml)[ ,}].*from \"effect/encoding\""]
---

These are core's `effect/encoding` parsers. `@effected/yaml` and `@effected/toml` keep their own engines and are unchanged.

- `Yaml.parse` from `effect/encoding` returns a `Result` failing with an `EncodingError` instead of throwing. A caller that wrapped it in `try` or `Effect.try` stops compiling or catches nothing: handle the `Result`, or lift it with `Effect.fromResult`.
- It resolves scalars, tags and keys by YAML 1.2 core rules, fails on unsupported tags, ambiguous collections, `%YAML` versions other than 1.2, `%TAG` and plain scalars starting with `%`, and enforces nesting and merge-expansion limits. Quote values that must stay text. A stream of documents needs the new `Yaml.parseAll`; `Yaml.stringify` and `Yaml.stringifyAll` write block-style YAML.
- `Toml.parse` from `effect/encoding` reads TOML 1.1: multiline inline tables with comments and trailing commas, the `\e` and `\xHH` escapes, and times without seconds, which gain zero seconds (`13:37` parses as `"13:37:00"`).

Check against the installed `effect/encoding` `.d.ts`.
