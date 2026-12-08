---
"@effected/files": minor
---

## Features

### `AtomicFile.readFileStringOption`

Reads a file that may not exist: its text, or `Option.none()` when nothing is there. Only a `PlatformError` whose reason is `NotFound` becomes `none`, whatever path component was missing. Every other failure, `PermissionDenied` or reading a directory included, fails unchanged, so an unreadable file is never mistaken for an absent one. A dangling symbolic link reads as absent, as `readFileString` reports it.

The read is core `FileSystem.readFileString`, unchanged: a leading byte order mark is dropped and invalid bytes decode as `U+FFFD`. Read with `AtomicFile.readText` instead when the text will be written back.

```ts
import { AtomicFile } from "@effected/files";
import { Effect, Option } from "effect";

const local = Effect.map(AtomicFile.readFileStringOption("app.local.toml"), Option.getOrElse(() => ""));
```

The read opens one span, `effected.files.AtomicFile.readFileStringOption`, at `Debug` with no attributes: it is a single call a config loader may make on every run. An application that sets core's `Tracer.MinimumTraceLevel` to `Info` or above leaves it unsampled.
