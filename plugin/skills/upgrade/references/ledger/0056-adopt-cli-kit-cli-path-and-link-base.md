---
id: "0056"
title: "CliPath and a file link's base replace hand-written relative-path display and link code"
kind: adopt
shows: none
applies:
  "@effected/cli-kit": ">=0.39.0"
detect:
  - "[pP]ath\\.relative\\("
  - "displayPath"
  - "\\{ ?file: "
exclude:
  - "**/__test__/**"
  - "*.md"
closes: [1547]
changesets: ["cli-kit-invisible-text-multiselect"]
---

Consider these where the search finds a command computing a path relative to a root for display, then resolving it again for a link. Check each against the installed package's `.d.ts`.

- `CliPath.relative(base, path, options)` answers the path from `base` as data, every character of every name kept, in an `Option`: none when there is no such path (two roots) or it climbs further than `climb` allows, and `climb: 0` makes it the containment test. It is pure string work, reads no host, and takes the platform's `separator` when the paths came from elsewhere.
- `CliPath.shown(base, path, options)` is the text a command prints: relative where the path is `base` or under it and as given otherwise, always one line and made safe for a terminal. It is for display only; a program reads back `relative` or `resolve`. With `strict` it is one line of another party's text, and `limit` caps its length.
- `CliPath.resolve(base, path)` is the absolute form, for a link.
- A file link target takes a `base` beside `file`: the document carries the relative path it shows and the directory it is relative to, and a `CliLinks` layer links it only when the file stays inside the base. A file outside the base gets no link.
- A hand-written `CliLinks` shape receives such a target unresolved and unconfined. Call `CliLinks.fileOf(target)` in its `target` to get the confined absolute file, and write no link when it answers none.
- Keep a hand-written helper where its rule differs on purpose (following symlinks, reading the real filesystem): `CliPath` never touches the disk.
