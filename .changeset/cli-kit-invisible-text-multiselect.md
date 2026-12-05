---
"@effected/cli-kit": minor
---

## Breaking Changes

### `GlyphSet` gains `checked` and `unchecked`

`GlyphSet` now requires `checked` and `unchecked` glyphs, which `MultiSelect` draws for a ticked and an unticked row. A hand-written `GlyphSet` no longer type-checks.

**Migration:** add the two glyphs to your set, or start from a built-in set and override the rest.

### `Fmt.sanitize` removes invisible characters and takes options

`Fmt.sanitize` now removes invisible, bidirectional-control and TAG characters by default, and turns a lone carriage return and the odd line and paragraph separators into a space. It takes an options parameter (`invisible`, `escapes`, `spaces`), so `.map(Fmt.sanitize)` no longer type-checks: the array index would be passed as the options.

**Migration:** write `.map((text) => Fmt.sanitize(text))`. For one line handed to an agent or a JSON consumer, use `UntrustedText.line` from `@effected/kit`.

### `Doc.diff` and `Doc.diffText` reveal what they used to hide

Both now write an invisible, bidirectional-control or TAG character as a `<U+XXXX>` marker by default, and a non-ASCII space the same way, so a diff shows a change a reader could not see. The new `invisible`, `escapes` and `spaces` options choose another treatment.

## Features

### `CliPath`

A new `CliPath` turns a path into the text a command prints: `relative` against a base, `shown` for a path that may be long or outside the base (with `strict` and `limit`), and `resolve`.

### File links with a base

A file `LinkTarget` takes a `base`, so a report links the paths it shows relative to a directory. A file outside the base gets no link, and `CliLinks.fileOf` gives a custom `target` the same confinement.

### `MultiSelect`

* `footer` and `aside` content around the list, with `onFooterDrawn` and `MultiSelect.footerFit`
* section `group` and `id`, so rows fall under a named heading
* `height: "fill"` takes the room the terminal has

### `Confirm`

`Confirm` takes a `detail` under the question, with `onDetailDrawn` and `Confirm.detailFit`.

* `requireDetail: true` scrolls a detail that does not fit and refuses yes until every line has been drawn
* `PinnedFit` gains an optional `first`, the first line of a scrolled detail

### Rendering one block

`Render.plain`, `ansi`, `markdown`, `githubLog` and `Doc.print` take one block as well as a document, so `Render.plain(Doc.diffText(patch), context)` needs no array.

### A diff's last carriage return

`Doc.diff` and `Doc.diffText` drop one carriage return at the very end of their text, as what is left of a CR LF line end. Any other lone carriage return is still marked `<U+000D>`.

### Treating untrusted text in documents

* `Doc.invisible` marks the characters a document reveals
* `codeBlock`, `diff`, `diffText` and `verbatim` take `invisible`, `escapes` and `spaces` options, and the render context and `Doc.print` take the same three

### `Viewport`

`Viewport.window` answers how many lines a view draws, and a header `depth` nests headers, so a scrolled-off header is drawn again on top, under each header that encloses it.

## Bug Fixes

* `MultiSelect` and `Select` page by drawn lines, so a row that wraps no longer pushes the list past the terminal
* A section header with no items is now drawn
