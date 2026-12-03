---
id: "0018"
title: "Kit surfaces that can replace hand-rolled code"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.40.0"
  "@effected/github": ">=0.36.0"
  "@effected/kit": ">=0.17.0"
  "@effected/memfs": ">=0.31.0"
  "@effected/shell": ">=0.4.0"
closes: [1509, 1515, 1522, 1530, 1531]
---

Consider these where the project hand-rolls the same thing. Check each against the installed package's `.d.ts`.

- `Git.wouldOverwrite(cwd, ref)` lists what a checkout or reset to `ref` would clobber (modified, untracked, ignored, kind changes, case or Unicode fold collisions), instead of composing status reads and `lstat` by hand.
- `Git.workTreePatch` takes `include`/`exclude` roots, and the change reads and `Git.log` take `renames`.
- `GitFixture.makeRemote(dir, files, { network: true })` with `GitFixture.layerWith` from `@effected/git/testing` serves a fixture remote that strict untrusted mode accepts, instead of a hand-written `insteadOf` config.
- `GitHubRepository.visibility` reads public, private or internal, failing closed.
- `StdoutDivert` from `@effected/kit/node` keeps stray stdout writes off a protocol stream (a hook's JSON, a stdio server) for the life of the process.
- `normalizationSensitive: false` on a memfs volume models APFS Unicode folding, instead of faking it with a fault.
- `ShellWord.literalWith`, `ShellAssignment.valueWith`, `ShellCommand.commandString`, `ShellRedirection.writes` and `ShellScript.groups` answer what guards used to work out from raw text.
