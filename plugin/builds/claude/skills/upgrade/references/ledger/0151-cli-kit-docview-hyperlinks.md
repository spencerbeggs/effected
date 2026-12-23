---
id: "0151"
title: "cli-kit: DocView draws Doc.link as a hyperlink in a live frame"
kind: behaviour
shows: behavioural
applies:
  "@effected/cli-kit": ">=0.44.0"
detect: ["DocView"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["cli-kit-docview-hyperlinks"]
closes: [1548]
---

- **Where a test compares the raw output of a `DocView`** on a terminal that supports hyperlinks, expect OSC 8 links when `CliEnv.layer` is in the environment. A `ctx` you pass still replaces the whole context, links included.
- **Where you print file paths as links only in the final report**, let the live frame's `DocView` draw the same `Doc.link` with a file target. `Doc.file` prints the path and is never a link.

Check each shape against the installed `.d.ts`.
