---
"@effected/config-file": minor
---

## Breaking Changes

### `ConfigFile.read` spans no longer record `file.path`

The `effected.config_file.ConfigFile.read` span no longer carries the `file.path` attribute. A filesystem location names the user and the project, and an exporter ships every attribute off the machine.

**Migration:** a dashboard, alert or trace query that filters or groups on `file.path` for this span must use another dimension, such as the span name. Nothing in your code changes.
