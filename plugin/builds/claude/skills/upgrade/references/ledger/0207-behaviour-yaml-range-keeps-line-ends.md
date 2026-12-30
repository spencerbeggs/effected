---
id: "0207"
title: "yaml: formatting a range keeps CRLF line ends, where the range came back with LF"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(format|formatToString)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format` and `YamlFormat.formatToString` with a range, as the argument or as the `range` option, leave the line ends of the text as they are. In a CRLF file the lines of the range came back with LF, and the file had both kinds.
- A line the formatter writes anew ends with CRLF where most lines of the source do, and with LF otherwise. A range that only holds canonical text gives no edits, in a CRLF file too.
- A range in a text whose lines end with a bare carriage return formats. It could throw an "overlapping edits" defect.
- Without a range the whole text is still written with LF. Pass a range over the whole text, `{ offset: 0, length: text.length }`, to keep CRLF.
- Remove a workaround that turns the file into LF before it formats a selection, or that repairs the line ends after it.
- The search finds each call. Look at the ones that pass a range.
