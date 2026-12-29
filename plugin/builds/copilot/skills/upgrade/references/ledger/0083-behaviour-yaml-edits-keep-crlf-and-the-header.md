---
id: "0083"
title: "yaml: an edit that writes the document again keeps CRLF line ends and the header comment, where it wrote LF and could lose the header"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.modify` replaces one single-line scalar with another in place. Every other edit writes the document again: adding or removing a key, appending to a list, writing a list, a mapping or `null`, and any edit with `sortKeys`, `finalNewline`, `defaultScalarStyle` or `forceDefaultStyles`. Such an edit wrote LF line ends into a CRLF file. It keeps CRLF now.
- A file with both kinds takes the one most of its lines end with, and LF on a tie. An LF file gains no carriage return.
- The comment at the top of a file stays when the first item of a root list is replaced, and when the whole document is replaced or removed with the path `[]`. It was lost in those edits. A document removed under a header is written as the header and `null`.
- Spacing is normalized as before. `YamlFormat.format` still writes LF.
- Remove a workaround that puts CRLF back after the edit, or that adds the header again: the header would stand there twice. A replacement that turned `\n` into `\r\n` without looking for a `\r` before it writes `\r\r\n` now.
- `PnpmWorkspaceFile.write` of `@effected/pnpm` kept both already. `effected action build` keeps CRLF in an `action.yml` it persists with a `runs` path that is a block or a multi-line scalar.
- The search finds each edit. It does not find an edit called through another name of `YamlFormat`.
