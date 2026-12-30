---
id: "0223"
title: "jsonl: one namespace per module, a watcher service is JournalWatcher.JournalWatcher and the errors are members of JsonlError"
kind: breaking
shows: typed
applies:
  "@effected/jsonl": ">=0.24.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(EnvelopeOf|EnvelopeUnion|EnvelopeWithTag|AppendError|AppendOptions|ChangesError|QueryError|JournalConfig|JournalClass|JournalShape|JournalWatcherShape|DataSchema|LinePosition|DecodeError|JournalCursor|JournalRead|JournalReset|JournalFileError|MalformedLine|UnknownEvent|InvalidData|UnserializableData|TerminalViolation|JournalClosed|JournalNotFound|JournalResync)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/jsonl(/node)?[\"']", "^[[:space:]]*(type[[:space:]]+)?(EnvelopeOf|EnvelopeUnion|EnvelopeWithTag|JournalConfig|JournalClass|JournalShape|JournalWatcherShape|LinePosition|JournalCursor|JournalRead|JournalReset|JournalFileError),?[[:space:]]*$", "(yield\\*|provide\\(|service\\(|succeed\\(|provideService\\([^,()]*,)[[:space:]]*JournalWatcher([^A-Za-z0-9_.]|$)", "(<|[|])[[:space:]]*JournalWatcher[[:space:]]*[>|,]|,[[:space:]]*JournalWatcher[[:space:]]*[>|]", "(^|[^A-Za-z0-9_.])JsonlEvent<"]
exclude: ["*.md"]
---

- `@effected/jsonl` exports eight namespaces, `Envelope`, `Journal`, `JournalWatcher`, `JsonlError`, `JsonlEvent`, `Line`, `LineSlice` and `Slice`, from the root and from the subpaths of the same names. `@effected/jsonl/node` exports two, `JournalFile` and `NodeJournalWatcher`. Check the names against the installed `.d.ts`.
- What a journal reads and writes is unchanged: offsets, torn-tail handling, watch arming, error messages, span names and the service key `@effected/jsonl/JournalWatcher`.
- The names `Envelope`, `Journal`, `JournalWatcher`, `JsonlError`, `JsonlEvent`, `Line`, `LineSlice` and `Slice` are now the modules. Where one was a type or a service, it is inside: `Envelope.Envelope`, `JournalWatcher.JournalWatcher`, `JsonlError.JsonlError`, `JsonlEvent.JsonlEvent`, `LineSlice.LineSlice`, `Slice.Slice`.
- The names and `_tag`s of the error classes change too: entry 0224 covers them.
- Old name to new name:

| Old | New |
| --- | --- |
| `Envelope` (the type) | `Envelope.Envelope` |
| `Envelope.decodeResult`, `.decodeAllResult`, `.lastValid`, `.encodeResult` | unchanged, as exports of `Envelope` |
| `EnvelopeOf` | `Envelope.Of` |
| `EnvelopeUnion` | `Envelope.Union` |
| `EnvelopeWithTag` | `Envelope.WithTag` |
| `Journal.Service` | unchanged, as an export of `Journal` |
| `JournalClass` | `Journal.Class` |
| `JournalShape` | `Journal.Shape` |
| `JournalConfig` | `Journal.Config` |
| `AppendOptions` | `Journal.AppendOptions` |
| `AppendError` | `Journal.AppendError` |
| `QueryError` | `Journal.QueryError` |
| `ChangesError` | `Journal.ChangesError` |
| `JournalWatcher` (the service class) | `JournalWatcher.JournalWatcher` |
| `JournalWatcherShape` | `JournalWatcher.Shape` |
| `DecodeError` | `JsonlError.DecodeError` |
| `JsonlError` (the union) | `JsonlError.JsonlError` |
| `MalformedLine` | `JsonlError.MalformedLineError` |
| `UnknownEvent` | `JsonlError.UnknownEventError` |
| `InvalidData` | `JsonlError.InvalidDataError` |
| `UnserializableData` | `JsonlError.UnserializableDataError` |
| `TerminalViolation` | `JsonlError.TerminalViolationError` |
| `JournalClosed` | `JsonlError.JournalClosedError` |
| `JournalNotFound` | `JsonlError.JournalNotFoundError` |
| `JournalResync` | `JsonlError.JournalResyncError` |
| `JsonlEvent` (the type) | `JsonlEvent.JsonlEvent` |
| `JsonlEvent.make`, and the types `JsonlEvent.Any`, `.Registry`, `.Events`, `.Tag`, `.WithTag`, `.Data` | unchanged |
| `DataSchema` | `JsonlEvent.DataSchema` |
| `Line.split`, `.parseResult`, `.byteLength` | unchanged, as exports of `Line` |
| `LineSlice` (the schema and type) | `LineSlice.LineSlice` |
| `LinePosition` | `LineSlice.LinePosition` |
| `Slice` (the type) | `Slice.Slice` |
| `JournalFile.readFromResult`, `.lastValidResult` | unchanged, as exports of `JournalFile` |
| `JournalCursor` | `JournalFile.JournalCursor` |
| `JournalRead` | `JournalFile.JournalRead` |
| `JournalReset` | `JournalFile.JournalReset` |
| `JournalFileError` | `JournalFile.JournalFileError` |
| `NodeJournalWatcher.layer` | unchanged, as an export of `NodeJournalWatcher` |

- No pattern finds: `Envelope`, `LineSlice`, `Slice` or `JsonlError` used as a type or a schema; `LineSlice` passed as a schema, such as a `Schema.Struct` field; `JournalWatcher` alone on a line of a call or a type written over several lines; `AppendError`, `AppendOptions`, `ChangesError`, `QueryError`, `DecodeError` or `DataSchema` alone on a line of an import of several lines; several names on one line of an import of several lines; a dynamic `import()` or an `import()` type of the package; or a name read through a namespace import of the root (`Jsonl.JournalShape`, now `Jsonl.Journal.Shape`). The typecheck reports each one.
- The third and fourth patterns also match correct code that imports the service by name from its subpath, `import { JournalWatcher } from "@effected/jsonl/JournalWatcher"`, where a bare `JournalWatcher` is the service. The last pattern matches any generic type of your own named `JsonlEvent`. Leave such a hit.
- A test that replaces a member of `Line`, `Envelope` or `JournalFile` with `vi.spyOn` no longer works on a module. Use `vi.mock` of the module subpath with `{ spy: true }`; a `./node` module has no subpath, so mock `@effected/jsonl/node`.
- Under esbuild, import the module subpath to drop the members you do not use. A module behind `./node` has no subpath.
