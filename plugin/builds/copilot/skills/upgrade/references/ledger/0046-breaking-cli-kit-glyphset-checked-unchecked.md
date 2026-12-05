---
id: "0046"
title: "GlyphSet requires checked and unchecked glyphs"
kind: breaking
shows: typed
applies:
  "@effected/cli-kit": ">=0.39.0"
detect:
  - "GlyphSet"
  - "spinnerIntervalMs"
changesets: ["cli-kit-invisible-text-multiselect"]
---

`GlyphSet` has two new required members, `checked` and `unchecked`: the marks `MultiSelect` draws for a ticked and an unticked row. They were fixed characters inside the widget before.

- A `GlyphSet` literal written out by hand no longer type-checks. Add both glyphs, each the same display width as the other so rows align, or spread a built-in set (`Glyphs.unicode`, `Glyphs.ascii`) and override the rest.
- A set built by spreading a built-in one needs no change.
- A custom set that is cast or built as a partial compiles but draws `undefined` in a `MultiSelect` row; the search finds those too.

Check `GlyphSet` in the installed package's `.d.ts`.
