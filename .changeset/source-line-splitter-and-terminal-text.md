---
"@effected/source": minor
---

## Features

### `LineSplitter`

One bounded line splitter for the chunks of a stream, as a push machine with no stream library behind it. `LineSplitter.text` counts UTF-16 code units and `LineSplitter.bytes` counts bytes of UTF-8. A line over the limit is handled as you choose: `"fail"`, `"drop"` or `"truncate"`. Line breaks, characters and a byte-order mark split across two chunks read as they would whole.

```ts
import { LineSplitter } from "@effected/source";

const splitter = LineSplitter.text({ limit: 8, overflow: "truncate", continuation: "> " });
splitter.push("one\r"); // ["one"]
splitter.push("\ntwo, then"); // ["two, the"]
splitter.flush(); // ["> n"]
```

The types `ChunkSplitter`, `LineOverflow`, `LineNotUtf8`, `LineSplitterOptions`, `LineSplitterReportOptions`, `LineSplitterStrictOptions` and `LineSplitterTruncateOptions` are exported with it.

### `TerminalText`

The table of code points that are unsafe to print in text from another party, usable in a Worker: `HIDDEN_CONTROLS`, `isControl`, `isLineSeparator`, `isBidiControl`, `isBlankFiller`, `isUnsafe`, `replaceUnsafe` and `jsonEscape`.

```ts
import { TerminalText } from "@effected/source";

const safe = TerminalText.replaceUnsafe("a\u202eb", () => ""); // "ab"
```
