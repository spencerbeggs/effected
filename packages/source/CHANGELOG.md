# @effected/source

## 0.6.1

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.6.0

### Features

#### `LineSplitter`

- One bounded line splitter for the chunks of a stream, as a push machine with no stream library behind it. `LineSplitter.text` counts UTF-16 code units and `LineSplitter.bytes` counts bytes of UTF-8. A line over the limit is handled as you choose: `"fail"`, `"drop"` or `"truncate"`. Line breaks, characters and a byte-order mark split across two chunks read as they would whole.

```ts
import { LineSplitter } from "@effected/source";

const splitter = LineSplitter.text({ limit: 8, overflow: "truncate", continuation: "> " });
splitter.push("one\r"); // ["one"]
splitter.push("\ntwo, then"); // ["two, the"]
splitter.flush(); // ["> n"]
```

- The types `ChunkSplitter`, `LineOverflow`, `LineNotUtf8`, `LineSplitterOptions`, `LineSplitterReportOptions`, `LineSplitterStrictOptions` and `LineSplitterTruncateOptions` are exported with it.

#### `TerminalText`

- The table of code points that are unsafe to print in text from another party, usable in a Worker: `HIDDEN_CONTROLS`, `isControl`, `isLineSeparator`, `isBidiControl`, `isBlankFiller`, `isUnsafe`, `replaceUnsafe` and `jsonEscape`. [#1841][#1841]

```ts
import { TerminalText } from "@effected/source";

const safe = TerminalText.replaceUnsafe("a\u202eb", () => ""); // "ab"
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

## 0.5.1

### Documentation

- `LineIndex.spanOf` documents that each end of the range is clamped as `positionAt` clamps an offset, so a range one character at the end of the text, or on the `\r` of a `\r\n`, can come back narrower than it went in, down to zero width. The span carries no flag: `rangeOf(spanOf(range))` equals `range` exactly when neither end was clamped, which is how a caller that must not show a zero-width span detects it [#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.5.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.4.0

### Features

- `LineDiff` computes a line-level diff between two texts, for rendering changes in reports and terminals. [#1233][#1233]
- `EditDistance` provides pure Levenshtein distance and "did you mean" suggestions as plain functions with no Effect and no IO (#1190). `EditDistance.suggest(input, candidates, options?)` returns the candidates within `maxDistance` edits (`2` by default, or a function of the input). [#1237][#1237]

```ts
import { EditDistance } from "@effected/source";

EditDistance.suggest("stauts", ["status", "stack", "build"]); // => ["status"]
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

## 0.3.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.2.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.1.1

### Other

- Force release of package to validate OIDC connection

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.0

### Features

- First release. `@effected/source` holds source-text positions as plain values, with no runtime dependencies.

- `LineIndex` converts between offsets and LSP-style line and character positions, deriving line ends from the text. Its line-break rule is the LSP one: LF, CRLF and a bare CR each end a line.

- `SourceIndex`, a structural interface for index-shaped values, so packages can type a cross-package field without depending on the `LineIndex` class.

- The structural range and diagnostic shapes the kit's format packages (`jsonc`, `toml`, `yaml`, `markdown`) now share.

- `LineIndex.locationOf` validates the length it is given instead of trusting it. [#1151][#1151]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1151]: https://github.com/spencerbeggs/effected/pull/1151
