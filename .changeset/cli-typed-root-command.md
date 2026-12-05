---
"@effected/cli": minor
---

## Features

* `makeRootCommand` now has its real published type, `Command.Command<"effected", AudienceFlagInput, AudienceFlagInput, CommandError, CommandServices>`, where it was `any`
* The entry exports the error and service types a front end needs: `CommandError`, `CommandServices`, `ActionCommandError`, `PackageCommandError`, `SchemaCommandError`, `SchemaExecuteError` and `SchemaValidateError`, with the `ConflictingLevelError` and `WatchUnderCiError` classes
* Ten commands carry the kit's command annotations, so they describe themselves to a front end
