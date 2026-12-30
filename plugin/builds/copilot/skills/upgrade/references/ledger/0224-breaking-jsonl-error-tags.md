---
id: "0224"
title: "jsonl: the error classes and their tags end in Error, so JournalNotFound is JournalNotFoundError"
kind: breaking
shows: behavioural
applies:
  "@effected/jsonl": ">=0.24.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/engine": ">=0.31.0"
detect: ["(^|[^A-Za-z0-9_]|[\\\\]b)(MalformedLine|UnknownEvent|UnserializableData|TerminalViolation|JournalClosed|JournalNotFound|JournalResync)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])InvalidData[[:space:]]*:", "(catchTag\\(|[.]_tag[[:space:]]*[!=]==?)[^)]*[\\\"']InvalidData[\\\"']"]
exclude: ["*.md"]
---

- The `_tag` of eight `@effected/jsonl` errors gained the suffix `Error`, and each class is named as its tag:

| Old `_tag` | New `_tag` |
| --- | --- |
| `MalformedLine` | `MalformedLineError` |
| `UnknownEvent` | `UnknownEventError` |
| `InvalidData` | `InvalidDataError` |
| `UnserializableData` | `UnserializableDataError` |
| `TerminalViolation` | `TerminalViolationError` |
| `JournalClosed` | `JournalClosedError` |
| `JournalNotFound` | `JournalNotFoundError` |
| `JournalResync` | `JournalResyncError` |

- Error messages are unchanged.
- The tags reach you through every error channel that carries `Journal.AppendError`, `QueryError` or `ChangesError`, `BuildJournal` and `IssueJournal` of `@effected/bundler` and `BuildRun.run` of `@effected/engine` included.
- A stale tag is not always a compile error. A `catchTags` key in an object that is spread into the handlers, a `_tag` comparison on a value typed `unknown`, a tag inside a regular expression, or a tag matched in a test's expected text compiles and never matches again.
- Read every hit and replace the old name, in strings, object keys and regular expressions as well as in code. Leave a name of your own that only happens to be spelled this way.
- `InvalidData` is also a reason tag of Effect's `PlatformError`, which keeps its name. The last two patterns find only an `InvalidData:` key and a `catchTag` or `_tag` comparison: change one only where the error comes from `@effected/jsonl`. No pattern finds the jsonl tag written another way, such as in a list of tags or an expected string.
