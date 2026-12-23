---
id: "0001"
title: "effect: 4.2.2 changes to types in the AI, markdown, match and diagnostics modules"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.2"
detect: ["AiErrorReason", "parseMarkdown(WithFrontmatter)?\\(", "Match\\.exhaustive", "FiberDiagnostics\\.settle"]
exclude: ["*.md"]
---

The compiler finds each of these. All issue numbers are Effect-TS/effect.

- `AiErrorReason` has a new member, `RequestRejectedError`, for a request refused before it is sent (#11845). Add its tag to every exhaustive match on the reason.
- `MarkdownParser.parseMarkdown` and `MarkdownParser.parseMarkdownWithFrontmatter` return a `Result` instead of throwing (#11635). Handle the failure with `Result.match` or `Effect.fromResult`, or keep throwing with `Result.getOrThrow`. The frontmatter they return is already decoded by its schema: remove a second decode.
- `Match.exhaustive` no longer accepts object patterns that miss an absent optional key (#12209). Code that now fails to compile threw at runtime for that key on earlier versions too. Handle it with `Match.not` or `Match.orElse`.
- `FiberDiagnostics.settle` answers a boolean, whether the fibers settled, instead of `void` (#12221).
