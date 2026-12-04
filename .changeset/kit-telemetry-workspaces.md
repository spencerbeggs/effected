---
"@effected/workspaces": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.workspaces` prefix

Every span this package emits is renamed from `Module.operation` to `effected.workspaces.Module.operation`: `ChangeDetector.changedFiles` is now `effected.workspaces.ChangeDetector.changedFiles`. Span attributes and log annotations move to `effected.workspaces.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

| Old key | New key |
| :--- | :--- |
| `workspace.root` (root lookup) | `effected.workspaces.root_marker`: the matched marker file name, not the absolute path |
| `workspace.root` (discovery, catalogs) | dropped |
| `workspace.files.count` | `effected.workspaces.file_count` |
| `workspace.packages.count` | `effected.workspaces.package_count` |
| `workspace.catalogs` (a list of names) | `effected.workspaces.catalog_count` |
| `workspace.releaseAgeMinutes` | `effected.workspaces.release_age_minutes` |

The internal source-walk span `effected.workspaces.sourceWalk.walkSources` now declares the `Debug` level.

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.
