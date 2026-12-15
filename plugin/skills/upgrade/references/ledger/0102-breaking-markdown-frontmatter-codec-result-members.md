---
id: "0102"
title: "markdown: FrontmatterCodec gains required decodeResult and encodeResult, so a codec written outside the kit must implement them"
kind: breaking
shows: typed
applies:
  "@effected/markdown": ">=0.41.0"
  "@effected/changesets": ">=0.21.0"
detect: ["FrontmatterCodec"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["calm-codecs-decode-sync", "breaking-floor-effected-changesets"]
closes: [1590, 1697]
---

The `FrontmatterCodec` interface in `@effected/markdown` gains two required members: `decodeResult(node)`, answering a `Result` of the data or a `FrontmatterDecodeError` / `FrontmatterFormatMismatchError`, and `encodeResult(data)`, answering a `Result` of the body text or a `FrontmatterEncodeError`. `decode` and `encode` remain, and the shipped codecs derive them from the `Result` forms. `JsonFrontmatter`, `YamlFrontmatter` and `TomlFrontmatter` already carry all four; a caller of those only gains members (see the adopt entry for the `Result` forms).

Check each match:

- **A codec you wrote yourself** (an object typed `FrontmatterCodec`, or one passed where a codec is expected) stops compiling until it adds both members. Write the logic once as the `Result` functions and derive the `Effect` forms with `Effect.fromResult(decodeResult(node))` and `Effect.fromResult(encodeResult(data))`, so the two forms cannot disagree.
- **A reference to the type alone**, such as a parameter typed `FrontmatterCodec` that only calls `decode`, is unaffected.

`@effected/changesets` peers on `@effected/markdown`, so its release beside this one requires markdown 0.41.0: move both in the same install.

Check each shape against the installed `.d.ts`.
