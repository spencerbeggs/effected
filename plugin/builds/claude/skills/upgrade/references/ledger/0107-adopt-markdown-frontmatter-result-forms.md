---
id: "0107"
title: "markdown: decode and encode frontmatter synchronously with the codecs' decodeResult and encodeResult, with no Effect runtime"
kind: adopt
shows: none
applies:
  "@effected/markdown": ">=0.41.0"
detect: ["(Json|Yaml|Toml)Frontmatter\\.(decode|encode)\\(", "(Yaml|Toml|Jsonc?)\\.parseResult\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["calm-codecs-decode-sync"]
closes: [1590, 1697]
---

`JsonFrontmatter`, `YamlFrontmatter` and `TomlFrontmatter` in `@effected/markdown` now carry `decodeResult(node)` and `encodeResult(data)`, synchronous forms answering a `Result`, beside `decode` and `encode`. The `Effect` forms are derived from them and add only a tracing span, so the two forms always agree. Nothing breaks if you keep the `Effect` forms.

- **Where synchronous code runs `decode` or `encode` through `Effect.runSync`**, or calls a format engine's own `parseResult` to stay synchronous while duplicating what the codec does, call `decodeResult` or `encodeResult` instead.
- **Inside an `Effect.gen`**, keep `yield* codec.decode(node)`: it carries the span. A `Result` is not yieldable there; lift one with `Effect.fromResult`.

Check each shape against the installed `.d.ts`.
