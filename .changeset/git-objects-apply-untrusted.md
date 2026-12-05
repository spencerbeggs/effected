---
"@effected/git": minor
---

## Breaking Changes

### `GitShape` gained required members

`GitShape` now requires `objectInfo`, `readObject`, `hashObject`, `hashFile`, `workTreePatchEntries`, `conflictMarkers`, `applyReport`, `raw` and `checkoutExpecting`. A hand-written complete `GitShape` no longer type-checks.

**Migration:** build test doubles with `Git.makeTest` or `Git.layerTest`, which are unaffected. A hand-written `LocalRemote` must also implement the new `advance`.

### `wouldOverwrite` reports more paths by default

`Git.wouldOverwrite` now also reports an untracked or ignored directory above a path the target adds (an ignored `dist/` when the target tracks `dist/index.js`), a parent of a removed path that is no longer a directory (`kind-change`), and a modified submodule. `OverwriteEntry.reason` gains three literals: `"submodule-modified"`, `"untracked-parent"` and `"ignored-parent"`, so an exhaustive `switch` over `reason` needs the new cases.

**Migration:** pass `{ untrackedParents: false }` or `{ submodules: false }` to keep the narrower report.

### An untrusted-mode refusal no longer names the repository path

The `message` of a `GitCommandError` raised by untrusted mode no longer carries the repository path, because it is safe to show. Read `workTree` or `cwd` for the path.

## Features

### Reading and hashing objects

* `Git.objectInfo` answers an object's id, type and size
* `Git.readObject` returns an object's bytes after hashing them again, failing with `ObjectHashMismatchError` when they do not match the id
* `Git.hashObject` and `Git.hashFile` compute an object id without writing it

### Patches and conflicts

* `Git.workTreePatchEntries` answers a work-tree patch with what it holds per file; the pure `GitPatch.entries` parses any patch
* `Git.conflictMarkers` finds conflict-marker lines per file; the pure `ConflictMarker.scan` scans text
* `Git.applyReport` returns a per-path result (`clean`, `conflicted`, `kept-ours`, `rejected`, `not-applied`) for an apply
* `Git.apply` gains `check`, `reverse` and `builtinMergeDrivers`, and `ApplyConflictError` gains `keptOurs`, the paths where a binary file kept the checkout's side

### A checkout that refuses when a file changed

`Git.checkoutExpecting` switches to a ref like a forced checkout, but replaces a path only while it still holds the blob you name for it. git makes the check in the process that rewrites the files, so a write made after your own last read is refused instead of lost:

```ts
const oid = yield* git.hashFile(cwd, "notes.md");
yield* git.checkoutExpecting(cwd, "next", [{ path: "notes.md", oid }]);
```

* A named path that changed fails `CheckoutExpectationError`, which lists the paths, and nothing moves
* A path you did not name is carried or fails `CheckoutWouldOverwriteError`, as in a plain checkout
* The TSDoc states what is detected and the windows that remain

### An explicit push lease

`Git.push` accepts `expect: { ref, sha? }`, which sends `--force-with-lease=<ref>:<sha>`:

```ts
git.push(cwd, { expect: { ref: "main", sha: "0123456789abcdef0123456789abcdef01234567" } });
```

### A raw escape hatch

`Git.raw` (and `GitCommand.raw`) runs an argv and returns `GitRawResult` (`stdout`, `stderr`, `exitCode`) without classifying a non-zero exit as a failure.

### Safer untrusted mode and display text

* Untrusted mode now also pins replace objects (`GIT_NO_REPLACE_OBJECTS=1`), grafts and `core.commitGraph=false`
* `GitCommandError` gains `displayDetail`, a `display` getter and `workTree`, and `SigningFailedError` gains `display`: one-line text that names no path or credential
* Testing: `LocalRemote.advance` and `GitFixture.gitBytes`

Part of #1561. Closes #1558, #1557, #1543 and #1578.
