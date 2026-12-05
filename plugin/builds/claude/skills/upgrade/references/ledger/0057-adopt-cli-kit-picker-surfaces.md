---
id: "0057"
title: "MultiSelect footer, aside, grouped sections and fill height, and Confirm detail"
kind: adopt
shows: none
applies:
  "@effected/cli-kit": ">=0.39.0"
detect:
  - "MultiSelect"
  - "Confirm"
  - "cli-kit/ui"
exclude:
  - "**/__test__/**"
  - "*.md"
changesets: ["cli-kit-invisible-text-multiselect"]
---

Consider these where the search finds a screen that wraps `MultiSelect` or `Confirm` in its own layout to add lines around them, or sizes a list from the terminal by hand. Check each against the installed package's `.d.ts`.

- `MultiSelect` takes `footer`, lines drawn under the list. They are capped to a share of the terminal, with a "more" line for the rest; `onFooterDrawn` reports how many were shown, and `MultiSelect.footerFit` answers the same from a line count and a row count, for a test.
- `aside` draws a pane for the highlighted item, beside the list on a wide terminal and under it on a narrow one. It is handed the item and the pane's size.
- A section takes a `group`, so consecutive sections fall under one named heading, and an `id`, which scopes item keys: sections with different ids may repeat a key.
- `height: "fill"` gives the list the room the terminal has, in place of a fixed row count.
- `Confirm` takes `detail`, lines under the question, with `onDetailDrawn` and `Confirm.detailFit` as for the footer.
- `Confirm` takes `requireDetail`: when the detail is cut it scrolls, and yes stays unavailable until its last line has been drawn. Use it where a person confirms a list, in place of printing the cut lines afterwards.
- `Viewport.window` answers how many lines a view draws for a height, a row count and reserved lines, and a header row takes a `depth` so nested headers stay on top while their items scroll.
- A custom `GlyphSet` supplies the ticked and unticked marks; that requirement has its own entry.
