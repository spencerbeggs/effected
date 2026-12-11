---
"@effected/workspaces": patch
---

## Bug Fixes

* The `ChangeDetector` and `WorkspaceSnapshots` spans over a git read no longer end holding what git printed. They end with a stand-in (`Git.standIn`) for each `Git` failure and an empty token for the result. The caller still receives the same value and error.
* A `CatalogAssemblyError` raised by a config dependency's resolution ladder keeps its own diagnosis (what was declared, what is installed, which stores were searched and what to run) on the new `detail` field, so it shows in `message` again now that a `hooks` cause is withheld from it. Where the diagnosis used to be the `cause`'s message, the `cause` is now what it was drawn from, such as a failed fetch's command or IO failure, or absent when there is none.
* A failed config dependency fetch's diagnosis names the failing command with the command error's message and no longer quotes what pnpm printed. That output stays on the `cause`, and `messageWithOutput()` renders it.
* A `CatalogAssemblyError` for a lockfile that cannot be read says so without quoting the read failure.
