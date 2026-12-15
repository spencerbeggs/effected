---
id: "0105"
title: "github-actions: a symbolic link at a provisionBuild entry is removed and built over, never answered as a hit"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.46.0"
detect: ["provisionBuild"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-builds-verify-clean"]
closes: []
---

`ToolInstaller.provisionBuild` in `@effected/github-actions` never writes a symbolic link at `<tool>/<version>/<arch>`, so a link found there is not a tree it built. Such a link is now removed as a link (its target is left alone), and the call builds as on a miss, answering `hit: false`; `verify` never runs on the link's target. Before, a link whose target held an integrity record answered as a hit.

Check each match: only code or a test that puts a link at a build entry by hand (to point the cache at a prebuilt tree, or to seed a test) is affected. Such a call now rebuilds; copy the tree into the entry instead, or let `provisionBuild` build it. Other calls see no change.
