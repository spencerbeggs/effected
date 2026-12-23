---
"@effected/cli-kit": minor
---

## Breaking Changes

### `GlyphSet` has two new required fields

`GlyphSet` now requires `count` (the times sign, as in `9 × rule`) and `unchanged` (the mark of a row that did not change). `Glyphs.unicode` uses `×` and `·`; `Glyphs.ascii` uses `x` and `-`.

**Migration:** a custom glyph set written out in full must add both fields. One spread from a built-in set needs no change.

```ts
import { type GlyphSet, Glyphs } from "@effected/cli-kit";

const glyphs: GlyphSet = { ...Glyphs.unicode, count: "*", unchanged: "=" };
```
