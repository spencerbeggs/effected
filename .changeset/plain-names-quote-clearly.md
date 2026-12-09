---
"@effected/github-commands": minor
---

## Features

### `CommandNeutralizer.quote`

`CommandNeutralizer.quote(text)` shows an untrusted name exactly, on one line. The result is `JSON.stringify(text)`, with every character a reader cannot see spelled as `\uXXXX`: DEL and the C1 controls, the line and paragraph separators, format and other default-ignorable characters (bidi controls, zero-width characters), private-use and unassigned code points, the braille blank and every space other than U+0020. Every `##[` is respelled, so the line cannot become a workflow command, and `JSON.parse` returns the original text. A combining mark at the start of the text is escaped as well, so it cannot draw over the opening quote; later marks are kept. Budget at most 12 characters per input code point, plus the two quotes.

Use `text` for prose and `quote` for a name a person must read exactly, such as a key from an untrusted document. GitHub still renders Markdown and links outside a code span, so in a summary or comment wrap it: `GitHubMarkdown.code(CommandNeutralizer.quote(name))`.

```ts
import { CommandNeutralizer } from "@effected/github-commands";

CommandNeutralizer.quote("i\u200bd"); // => "\"i\\u200bd\""
CommandNeutralizer.quote("x##[error]"); // => "\"x##\\u005berror]\""
```

Closes #1644.
