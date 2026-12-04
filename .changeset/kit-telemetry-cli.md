---
"@effected/cli": minor
---

## Breaking Changes

### Span names carry the `effected.cli` prefix

The `effected` tool's command spans are renamed to the kit-wide `effected.<package>.<Module>.<operation>` form:

| Old name | New name |
| :--- | :--- |
| `effected.action.init` | `effected.cli.ActionExecuteInit.executeInit` |
| `effected.action.execute` | `effected.cli.ActionExecute.execute` |
| `effected.action.runOnce` | `effected.cli.ActionExecute.runOnce` |
| `effected.package.execute` | `effected.cli.PackageExecute.execute` |
| `effected.package.runOnce` | `effected.cli.PackageExecute.runOnce` |
| `effected.schema.execute` | `effected.cli.SchemaExecute.execute` |
| `effected.schema.validate` | `effected.cli.SchemaValidate.runValidate` |

The two `runOnce` spans now declare the `Debug` level, so a trace level of `Info` or above leaves them unsampled.

**Migration:** update any dashboard, alert or test that matches the old names.
