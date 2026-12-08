---
id: "0013"
title: "config-file: an EncryptedCodec's inner errors no longer carry decrypted plaintext"
kind: security
shows: behavioural
applies:
  "@effected/config-file": ">=0.40.0"
detect: ["EncryptedCodec"]
exclude: ["*.md"]
changesets: ["config-file-no-filesystem-location-spans", "breaking-floor-effected-app", "breaking-floor-effected-xdg"]
---

Before this release, the codec wrapped by an `EncryptedCodec` parsed the decrypted plaintext and quoted it when it failed. A TOML diagnostic names the offending value, a YAML parse error keeps the whole input, and a migration step may fail with the document itself. So every secret in a malformed encrypted file reached the error's `cause`, the `ParseFailed` event and any log that inspected the error.

Now a `ConfigCodecError` or `ConfigMigrationError` raised under an `EncryptedCodec` has its `cause` replaced by `{ _tag: "RedactedCause", kind, diagnostics }`:

- `kind` names the original failure.
- Each diagnostic keeps only `code`, `offset`, `length`, `line` and `character`.
- `codec`, `operation`, `path`, the migration step's fields, `ConfigCodecError.diagnostic` and the message are unchanged.

After the upgrade, find every place that reads `cause` from a failure of an `EncryptedCodec`-wrapped codec, to print the parser's message or to narrow it to `TomlParseError`, `YamlParseError` or `JsoncParseError`. Read `ConfigCodecError.diagnostic` there instead, which keeps the code and the position. Check the shape against the installed `.d.ts`. A codec of your own that fails with another error type passes through unredacted, so keep plaintext out of its errors yourself. The redaction stops at the codec: a file that decrypts and parses but fails its schema still raises a `ConfigValidationError` from `ConfigFile.read` whose issue can quote a decrypted value (`Expected number, got "…"`). Keep that error out of telemetry and logs, or log its tag alone. A test that asserted the old `cause` (a `SyntaxError`, a parser error) fails and must assert the redacted shape.
