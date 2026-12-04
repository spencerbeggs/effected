---
"@effected/commands": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.commands` prefix

Every span this package emits is renamed from `Module.operation` to `effected.commands.Module.operation`: `Run.collect` is now `effected.commands.Run.collect`. Span attributes and log annotations move to `effected.commands.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

| Old key | New key |
| :--- | :--- |
| `command` | `effected.commands.command` |
| `argc` | `effected.commands.argument_count` |
| `tool` | `effected.commands.tool_name` |
| `source` | `effected.commands.tool_source` |
| `runOnce.key` | `effected.commands.run_once_key` |
| `runOnce.outcome` | `effected.commands.run_once_outcome` |

For a command run through a shell (`shell: true` or a shell path), `effected.commands.command` is the fixed marker `(shell)` instead of the command line, which could carry secrets.

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

## Features

* New metrics `effected.commands.spawn.count` (child processes that ended, tagged `exit_class`: `zero`, `nonzero`, `signal` or `cancelled`) and `effected.commands.spawn.duration` (seconds from spawn to end)
