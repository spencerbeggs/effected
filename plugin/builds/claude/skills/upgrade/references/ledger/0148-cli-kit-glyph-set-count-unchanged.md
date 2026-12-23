---
id: "0148"
title: "cli-kit: GlyphSet requires count and unchanged"
kind: breaking
shows: typed
applies:
  "@effected/cli-kit": ">=0.44.0"
detect: ["GlyphSet"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["cli-kit-glyph-set-count-unchanged"]
closes: [1546]
---

- **Where you write a `GlyphSet` out in full**, add `count` (the times sign) and `unchanged` (the mark of a row that did not change). A set spread from `Glyphs.unicode` or `Glyphs.ascii` needs no change.

Check each shape against the installed `.d.ts`.
