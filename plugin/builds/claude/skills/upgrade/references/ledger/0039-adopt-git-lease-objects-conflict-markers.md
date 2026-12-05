---
id: "0039"
title: "Git surfaces for an explicit push lease, verified object reads and conflict markers"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.42.0"
detect:
  - "forceWithLease"
  - "Needed a single revision"
  - "rev-parse.{0,12}--verify"
  - "hash-object|cat-file"
  - "[<>]\\{7\\}"
exclude:
  - "*.md"
  - ".husky/**"
closes: [1558, 1561]
changesets: ["git-objects-apply-untrusted"]
---

Consider these where the search finds the project doing the same thing by hand. Check each against the installed package's `.d.ts`.

- `Git.push` takes `expect: { ref, sha? }`, which sends `--force-with-lease=<ref>:<sha>`: the remote ref must hold `sha`, or must not exist when `sha` is left out. It needs no remote-tracking ref, so it works against a URL remote, where the boolean `forceWithLease` has nothing to compare with. It replaces a fetch into a private tracking ref that exists only to make the boolean lease work.
- `Git.objectInfo` answers whether a name resolves to an object, with its id, type and size, as an `Option`. Use it where code runs `rev-parse --verify` and reads "Needed a single revision" out of stderr to learn that an object is absent.
- `Git.readObject` returns an object's bytes after hashing them again, and fails `ObjectHashMismatchError` when they do not match the id. Read a commit's parents or message from it where the repository is untrusted.
- `Git.hashObject` and `Git.hashFile` compute an object id, and write the object only when asked.
- `ConflictMarker.scan(text)` finds conflict-marker lines by git's own rule, and `Git.conflictMarkers` finds them per tracked file, in place of a hand-written `<{7}` or `>{7}` pattern. A script that cannot import the kit keeps its own pattern.
- `Git.applyReport` answers one result per path for an apply (`clean`, `conflicted`, `kept-ours`, `rejected`, `not-applied`), and `Git.apply` takes `check` and `reverse`.
- `Git.raw` runs an argv and answers `stdout`, `stderr` and `exitCode` without treating a non-zero exit as a failure, for the command no member covers.
- In tests, `LocalRemote.advance` commits on top of whatever a remote branch holds now, and `GitFixture.gitBytes` answers a fixture git run's stdout as bytes.
