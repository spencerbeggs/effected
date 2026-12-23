---
"@effected/cli-kit": minor
---

## Features

* `DocView` draws OSC 8 hyperlinks in a live frame, a screen and a `UiProvider` tree wherever `Doc.print` would write them: `CliLinks` and the terminal and audience services are in the environment (`CliEnv.layer` provides them), stdout supports hyperlinks and the audience is not an agent. It adds no requirement.
* `UiContextValue` has a new optional `link` field, which `CliUi.context` sets for the `DocView`s under it
