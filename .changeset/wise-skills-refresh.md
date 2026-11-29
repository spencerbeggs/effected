---
"@effected/ai-plugins": patch
---

## Documentation

* Schema skill records that a refined `Schema.Record` key drops failing keys, and that an annotation lands on the last check so it is lost after a custom `makeFilter`.
* Testing skill adds the `assert.notDeepStrictEqual` run-time trap and the zero-tests build abort a type-only failing test produces, and reconciles `assert` versus `expect`.
* Planning skill adds a pure threading carve-out to the buy-in step and an inline simplifier fallback for subagents.
* The yaml reference points at `Yaml.parseResult`, and a copied directory is documented as keeping its basename.
* Package references and the construct index are refreshed for the new walker, files, cli-kit, memfs, git and changesets APIs.
* The upgrade ledger gains six entries: the walker and files breaks, and adoptions for `GitRemote.identity`, the memfs recorder, changeset rendering and the cli-kit additions.
