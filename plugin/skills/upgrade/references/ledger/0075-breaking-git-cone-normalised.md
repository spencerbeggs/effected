---
id: "0075"
title: "@effected/git: canonicalCone and sparseCheckoutList normalise //, a leading /, . and .. in cone entries the way git does"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.37.0"
detect: ["canonicalCone", "sparseCheckoutList"]
closes: ["#1490", "#1491"]
changesets: ["git-ignore-submodules-operation"]
---

`SparseCheckoutState.canonicalCone`, and through it `Git.sparseCheckoutList` in cone mode, now normalise each directory as git's `strbuf_to_cone_pattern` does, where they used to strip only trailing `/`. Each entry has git's whitespace (space, tab, CR, LF) trimmed from both ends, empty and `.` segments dropped (`src//lib`, `/src`, `./src` read `src/lib`, `src`, `src`), and `..` removes the segment before it (`a/../b` reads `b`). An entry whose `..` climbs above the root is dropped. Duplicates, nested entries and the sort follow as before.

- Find code that compared a cone list it built with `canonicalCone`'s or `sparseCheckoutList`'s answer, and canonicalise both sides with `canonicalCone`, or the raw spelling (`/docs`, `docs/./api`) never matches again.
- Update a test or snapshot that pinned an unnormalised spelling in the answer.

Check the rule against the installed `canonicalCone` TSDoc.
