---
"@effected/config-file": minor
---

## Breaking Changes

### `ConfigFile.read` spans no longer record `file.path`

The `effected.config_file.ConfigFile.read` span no longer carries the `file.path` attribute. A filesystem location names the user and the project, and an exporter ships every attribute off the machine.

**Migration:** a dashboard, alert or trace query that filters or groups on `file.path` for this span must use another dimension, such as the span name. Nothing in your code changes.

### `EncryptedCodec` keeps decrypted plaintext out of an inner codec's errors

Security fix. The inner codec of an `EncryptedCodec` parses decrypted plaintext, and its failures quote it: a TOML diagnostic's message names the offending value, a YAML parse error keeps the whole input, and a migration step may fail with the document itself. Every secret in a malformed file reached the error's `cause`, the `ParseFailed` event and any log that inspects the error.

A `ConfigCodecError` or `ConfigMigrationError` from the inner codec now arrives with its `cause` replaced by `{ _tag: "RedactedCause", kind, diagnostics }`. `kind` names the original failure, and each diagnostic keeps only its `code`, `offset`, `length`, `line` and `character`. `codec`, `operation`, `path`, the migration step's fields, `ConfigCodecError.diagnostic` and the message are unchanged, so a caller still learns which step failed and where. A failure of any other type, from a codec of your own, passes through as it is: keep plaintext out of it yourself.

The redaction stops at the codec. A file that decrypts and parses but fails its schema still raises a `ConfigValidationError` from `ConfigFile.read`, whose issue can quote a decrypted value: keep that error out of telemetry and logs.

**Migration:** code that reads the parser's own error out of `cause` of a failure from an `EncryptedCodec`, to show its message or to narrow it to `TomlParseError`, `YamlParseError` or `JsoncParseError`, must read `ConfigCodecError.diagnostic` instead, which keeps the code and the position. The plaintext is no longer available there by design. Plain codecs are untouched.

## Features

### `ConfigCodecError.diagnostic`

A parse failure now says where it failed. `ConfigCodecError.diagnostic` is the first positioned diagnostic of the failure as a `SourceDiagnostic` from `@effected/source`, or `Option.none()` when it carries none. It is read from `cause` by shape: the first entry of the `diagnostics` the TOML and YAML codecs' parse errors carry, or of the `errors` the JSONC codec's carries (a JSONC detail has no message, so its `message` is its `code`). The JSON codec reports no position and a stringify failure has no source text, so both answer `none`.

`offset` and `length` are a range over the text the codec parsed: the file's text for the built-in codecs, the decrypted plaintext under an `EncryptedCodec`, never the envelope on disk.

```ts
import { TomlCodec } from "@effected/config-file/toml";
import { LineIndex } from "@effected/source";
import { Effect, Option } from "effect";

const text = "a = \n";
const program = TomlCodec.parse(text).pipe(
	Effect.catchTag("ConfigCodecError", (error) =>
		Effect.succeed(Option.map(error.diagnostic, (diagnostic) => LineIndex.make(text).spanOf(diagnostic))),
	),
);
```

* A parse failure that carries a position has the message `<codec> parse failed: <code> at <line>:<character>`, counted from 1 as an editor shows it (`toml parse failed: ExpectedValue at 1:5`). It never carries the diagnostic's own message, which can quote the input. A failure with no position keeps the bare `<codec> <operation> failed`
