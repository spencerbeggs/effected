---
"@effected/templates": minor
---

## Breaking Changes

### `ManagedSection` spans no longer record the file path

The `ManagedSection` spans no longer carry `effected.templates.path`, the path of the file being edited. A filesystem location names the user and the project, and an exporter ships every attribute off the machine. The section key and section count attributes stay.

**Migration:** a dashboard, alert or trace query that filters or groups on `effected.templates.path` must use another dimension, such as the span name or the section key. Nothing in your code changes.
