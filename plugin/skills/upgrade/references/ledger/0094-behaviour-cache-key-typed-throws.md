---
id: "0094"
title: "github-actions: CacheKey.of, forBranch and withNamespace throw CacheKeyTooLongError or CacheKeySegmentError instead of a generic Error"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.45.0"
detect: ["CacheKey\\.(of|forBranch)\\(", "\\.withNamespace\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-tools-build-inplace"]
closes: [1686]
---

`CacheKey.of`, `CacheKey.forBranch` and `withNamespace` in `@effected/github-actions` still throw on a key GitHub would refuse, but what they throw changed. A key over 512 characters throws `CacheKeyTooLongError` (with `length`), and an empty segment or one holding a comma or a line break throws `CacheKeySegmentError` (with `index` and `reason` `"empty"` or `"reservedCharacter"`). They used to throw core's schema error, a plain `Error` with schema-check text.

Check each match:

- **A `try`/`catch` or `Effect.try` around a key build that matched on the message text** no longer matches. Check `error._tag` or `instanceof` the new classes.
- **A test that asserts the old message** must change.
- **Code that measured a key against its own copy of 512 before calling `of`** can call `CacheKey.fromSegments` instead, which answers a `Result` and never throws (see the adopt entry for the other new helpers).

Probed on 0.44.0 and the new release with a 600-character segment: a plain `Error` with no `_tag` before, `CacheKeyTooLongError` now. Check each shape against the installed `.d.ts`.
