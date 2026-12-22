---
"@effected/commands": minor
---

## Features

### `ExecutableLookup.find`

Finds which file `PATH` names for an executable without running anything, leaving out files inside directories you exclude. It lists each file it refused and why.

### `ModuleImport.versioned`

Imports a module file again when its digest changes, once per digest, and fails with `ModuleImportBudgetError` when the process already holds the allowed number of versions or modules. Imported versions are never unloaded, so reaching a cap needs a restart.
