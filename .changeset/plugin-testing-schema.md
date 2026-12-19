---
"@effected/plugin": minor
---

## Features

* `@effected/plugin/testing/schema` validates a value against a JSON Schema document inside a test, with the engine `effected schema validate` runs. Provide `AjvInstanceValidator.layer` and call `InstanceValidator.validate`, in place of starting the `effected` command in a child process
