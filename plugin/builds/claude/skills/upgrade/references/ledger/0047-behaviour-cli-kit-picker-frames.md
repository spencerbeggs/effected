---
id: "0047"
title: "MultiSelect and Select page by drawn lines, and a section with no items draws its header"
kind: behaviour
shows: behavioural
applies:
  "@effected/cli-kit": ">=0.39.0"
detect:
  - "MultiSelect"
  - "cli-kit/ui"
exclude:
  - "*.md"
changesets: ["cli-kit-invisible-text-multiselect"]
---

The frames `MultiSelect` and `Select` draw can differ, so a test that snapshots a frame or counts its lines may move. Nothing here is a type change.

- The list is paged by the lines it draws, bounded by the terminal's rows, so a row that wraps no longer pushes the list past the terminal. Check any frame captured at a small terminal height.
- A section with no items now draws its header, the trailing one included when the cursor is on the last item. Check any list that can hold an empty section.
- The ticked and unticked marks come from the glyph set's `checked` and `unchecked`. The built-in sets draw what the widget drew before.
- Item keys must be unique across sections as before; sections that share an `id` are the one exception, and it is new.

These are stated from the release notes and the source, not from a rendered comparison of the two versions: run the project's screen tests and read each changed frame before accepting it.
