---
id: "0004"
title: "effect: CLI orElse reports invalid primary input, and completions list built-in flags"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.1"
detect: ["(Flag|Argument|Param)\\.orElse(Result)?", "orElseResult", "Completions\\."]
exclude: ["*.md"]
---

Three `effect/cli` changes can flip a test that pinned the old output:

- `orElse` and `orElseResult` now report invalid input to the primary parameter instead of falling back to the alternate's default when the alternate is absent (Effect-TS/effect#11527). A command line that used to run with the default now fails validation.
- When `filter`, `filterMap`, `mapTryCatch` or `withSchema` rejects the value selected through `orElse`, the command fails with a `CliError.ValidationError` carrying the validation message, not a defect (Effect-TS/effect#11530).
- Generated shell completions now include the enabled built-in flags (`--help`, `--version` and the rest, as `CliConfig.builtIns` allows) and declared global flags, for the root command and every subcommand (Effect-TS/effect#11548). A snapshot of a completion script changes.

Re-run the CLI tests and read each new failure against these before changing code. Check the installed `effect/cli` `.d.ts`.
