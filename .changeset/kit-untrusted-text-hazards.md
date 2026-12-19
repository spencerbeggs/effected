---
"@effected/kit": minor
---

## Features

### Locate hidden characters with `UntrustedText.hazards`

`UntrustedText.hazards(text)` lists every code point that `UntrustedText.line` would remove or replace, for a check that refuses such text instead of cleaning it. Each entry has the UTF-16 `offset` and `length` in the original text, the `codePoint`, its `kind`, and whether `UntrustedText.verbatim` removes it too.

The kinds separate bidi overrides, TAG characters and the marks honest prose holds, so a check can allow the last:

```ts
const ORTHOGRAPHIC = new Set(["bidi-mark", "joiner", "variation-selector"]);
const refused = UntrustedText.hazards(title).filter((hazard) => !ORTHOGRAPHIC.has(hazard.kind));
```

A joiner inside a Persian word or an emoji sequence is never reported. Leave out `private-use` too where icon-font glyphs are welcome. White space that `line` only folds, and text its `limit` cuts off, are not reported either.

### Quote a refused value with `UntrustedText.marked`

`UntrustedText.marked(text, select?)` writes hazards as `<U+202E>` markers and keeps everything else as given. `marked(key, (hazard) => hazard.verbatim)` marks exactly what `verbatim` removes.

### Cut without breaking a marker with `UntrustedText.cutAt`

`UntrustedText.cutAt(text, limit)` is the offset to slice at so that neither a surrogate pair nor a marker is split.
