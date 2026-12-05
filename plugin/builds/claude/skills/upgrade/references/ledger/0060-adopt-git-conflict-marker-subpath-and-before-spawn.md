---
id: "0060"
title: "A dependency-free conflict-marker scan, and a GitFixture step that runs before each git process"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.43.0"
detect:
  - "<<<<<<<|ConflictMarker\\.scan"
  - "GitFixture\\.layer"
exclude:
  - "*.md"
closes: [1581]
changesets: ["git-unknown-ref-conflict-marker"]
---

Consider these where the search finds a hook or a script matching conflict-marker lines with its own pattern, or a git test that needs the repository to change between two git calls of the code under test. Check each against the installed package's `.d.ts`.

- `@effected/git/conflict-marker` exports `scanConflictMarkers(text)`, which answers each marker line's number and kind, and `conflictMarkerKind(line)` for one line, by git's own rule for what a marker line is. The subpath imports nothing, so a script that cannot load `effect` can use it. The rule is one of `<`, `=`, `>` or `|` exactly seven times at the start of a line, then white space or the line end; a hand-written pattern that differs from it (eight characters, no label, a tab) answers differently, so compare on the project's fixtures before swapping. A line of seven `=` is also a heading underline in prose, so count the `"ours"` and `"theirs"` kinds there.
- Code that already runs on Effect keeps `ConflictMarker.scan`, which builds on the same rule.
- `GitFixture.layerWith({ beforeSpawn })` runs an effect of the test's own just before each git process, handed that process's arguments. It runs outside the transcript's clock, so durations and timeouts still measure git alone. Use it to move a ref, write a file or take a lock between two calls, where a test used to race a second fiber or split the code under test.
- The step is called for every git process in the layer's reach, so match on the arguments, count the calls that matched and assert the count, so a test whose step never ran fails.
