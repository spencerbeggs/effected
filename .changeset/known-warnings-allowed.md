---
"@effected/bundler": minor
---

## Features

### `[action.validation.allow]` ships a known warning without turning strict mode off

A strict action build, whether `validation.strict` is set or the build runs under CI, fails on any validation warning. An action that ships one warning knowingly, such as a bundled dependency's template literal that holds a control byte, had to turn strict mode off for every warning. `[action.validation.allow]` in `effected.toml` names the warning's code and the reason it is allowed:

```toml
[action.validation]
strict = true

[action.validation.allow]
BUNDLE_CONTROL_BYTES = "a dependency's template literal, fixed upstream in its next release"
```

An allowed warning no longer fails the build. It is still reported, and it carries its reason as `ValidationIssue.allowed`. Every other warning still fails a strict build.

The config decode is strict about the table:

- A key must be the code of a validation warning. A misspelt code, a code that does not exist and the code of an error (`MAIN_ENTRY_MISSING`, `ACTION_YML_SYNTAX_ERROR` and the rest) all fail the decode, and the message says that only a warning can be allowed.
- A reason is required and must hold at least one character that is not whitespace.

The published JSON Schema for `effected.toml` lists every warning code under `allow`, each with its description, so an editor completes the keys. [#1766][#1766]

### The `allow` option and `resultOf`'s fourth parameter

`ActionValidationOptions.allow` decodes to `{}` when the table is absent, so an existing `effected.toml` reads as before. `ActionValidation.resultOf` takes an optional fourth `allow` parameter and marks each warning it names. Code that builds `ActionValidationOptions` or `ActionConfig` directly, without decoding, must now supply `allow`.

[#1766]: https://github.com/spencerbeggs/effected/issues/1766
