---
"@effected/files": minor
---

## Breaking Changes

The `Refused` answer of `AtomicFile.checkConfined` gains a required `root` field: the root's real path, which every inside-the-root judgement is made against. Code that builds a `Refused` value by hand (a test double, for example) must now supply `root`. Reading an answer is unaffected.

## Features

### Where a refusal leads

`Refused` also gains an optional `resolved`: the real path of the whole target, every link followed, so a caller can word a refusal without resolving the target itself. It is absent when the target does not resolve. The documentation of `target` now states that for a linked directory it is only the first link on the way, never the whole target.

### Check a read as data

New `AtomicFile.checkReadable(target, { confineTo, links? })` answers, without reading, whether `AtomicFile.readText` would pass its confinement check. It runs the same code as the read, so a refusal there is a refusal here with the same `description`. Under `links: "resolve"` it adds the reason `"resolves-outside"`. New exported types `AtomicFileReadRefusalReason` and `AtomicFileReadableOptions` describe it, and `AtomicFileConfinement` is now generic over its refusal reason.
