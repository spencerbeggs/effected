---
id: "0015"
title: "cli-kit: CliRuntime.main runs the program under a root span that records error.type"
kind: behaviour
shows: behavioural
applies:
  "@effected/cli-kit": ">=0.40.0"
detect: ["CliRuntime\\.main"]
exclude: ["*.md"]
changesets: ["cli-kit-redacted-failure-report"]
closes: [1613]
---

`CliRuntime.main` now runs the program under one span, `effected.cli_kit.CliRuntime.main`, and that span is the parent of every span the program opens. A failure ends it failed, with `error.type` set to the failure's `_tag`, else its class name, else `_OTHER` (a plain object included). It never records the message. A bare `--help` and an exit through `CliExit.set` end it as a success. An interrupt sets no `error.type`.

After the upgrade, look at the program's traces. A root span your CLI opens itself is now a child of the kit's span. If you opened it only to have a root or to record `error.type`, delete it, along with any hand-written `error.type` code and its tests. A test that asserts which span is the trace root, or how many roots a run exports, must expect the kit's span. Its level follows `env.trace`.

The `telemetry` option of `MainOptions` also takes an effect that yields the layer or `undefined`. It runs only when the layer builds, so a dynamic `import()` of the exporter inside it loads the exporter only for a run that asked for telemetry. Check the option's type against the installed `.d.ts`.
