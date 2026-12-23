---
id: "0148"
title: "cli-kit: GlyphSet requires count and unchanged, and DocView links in a live frame"
kind: breaking
shows: typed
applies:
  "@effected/cli-kit": ">=0.44.0"
detect: ["GlyphSet", "DocView"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["cli-kit-glyph-set-count-unchanged", "cli-kit-docview-hyperlinks"]
---

- **Where you write a `GlyphSet` out in full**, add `count` (the times sign) and `unchanged` (the mark of a row that did not change). A set spread from `Glyphs.unicode` or `Glyphs.ascii` needs no change.
- **Where a test compares the raw output of a `DocView`** on a terminal that supports hyperlinks, expect OSC 8 links when `CliEnv.layer` is in the environment. A `ctx` you pass still replaces the whole context, links included.
- **Where you print file paths as links only in the final report**, let the live frame's `DocView` draw the same `Doc.link` or `Doc.file`.

Check each shape against the installed `.d.ts`.
