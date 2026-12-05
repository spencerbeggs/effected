---
id: "0032"
title: "GitShape gained eight required members, and LocalRemote gained advance"
kind: breaking
shows: typed
applies:
  "@effected/git": ">=0.42.0"
detect:
  - "GitShape"
  - "LocalRemote"
closes: [1558, 1561]
changesets: ["git-objects-apply-untrusted"]
---

`GitShape` now requires `objectInfo`, `readObject`, `hashObject`, `hashFile`, `workTreePatchEntries`, `conflictMarkers`, `applyReport` and `raw`, and `LocalRemote` from `@effected/git/testing` requires `advance`. The compiler finds both.

- A hand-written object typed as a complete `GitShape` no longer type-checks. Build the double with `Git.makeTest` or `Git.layerTest` and stub only the members the test calls; neither changed.
- A hand-written `LocalRemote` needs `advance`. A value taken from `GitFixture.makeRemote`, or a type derived from `LocalRemote` with `Omit` or `Parameters`, needs nothing.
- Check the member names against the installed `.d.ts` before writing a stub by hand.
