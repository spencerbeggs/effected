---
"@effected/workspaces": patch
---

## Bug Fixes

* A span that encloses a subprocess no longer ends holding the child's output. The `WorkspaceCatalogs` and `WorkspaceSnapshots` spans over a config-dependency fetch or a hook replay, and `PackedInstall.run`, now end with a stand-in. The caller still receives the same value and error, with the same message and fields.
