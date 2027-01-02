---
id: "0259"
title: "commands: ScriptedSpawner and its types come from @effected/commands/testing, no longer from the root"
kind: breaking
shows: typed
applies:
  "@effected/commands": ">=0.32.0"
detect: ["(import|export).*[^A-Za-z0-9_]ScriptedSpawner[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/commands[\"']", "^[[:space:]]*(type[[:space:]]+)?(ScriptedSpawner|ScriptChunk|ScriptResult|SpawnRecord|SpawnScript)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_.\"'])(ScriptChunk|ScriptResult|SpawnRecord|SpawnScript)([^A-Za-z0-9_]|$)", "[:<|,=][[:space:]]*ScriptedSpawner([^A-Za-z0-9_.]|$)"]
exclude: ["*.md"]
---

- Write `import { ScriptedSpawner } from "@effected/commands/testing"`. The root no longer has the name, and there is no `@effected/commands/ScriptedSpawner` subpath.
- `ScriptedSpawner` is now the namespace. `ScriptedSpawner.make(script)`, `.notFound(command)` and `.permissionDenied(command)` read as before.
- Old name to new name:

| Old | New |
| --- | --- |
| `ScriptedSpawner` as a type, or after `instanceof` | `ScriptedSpawner.ScriptedSpawner` |
| `SpawnScript`, `SpawnRecord`, `ScriptResult`, `ScriptChunk` | the same names, in `ScriptedSpawner` |

- The double behaves as before: same scripts, same records, same failures.
- If you emit declarations, an export whose inferred type holds the double or a `SpawnRecord` and that comes through another of your files fails with `TS2883` ("cannot be named without a reference"). Annotate that export with `ScriptedSpawner.ScriptedSpawner`, the namespace imported from `@effected/commands/testing`. A bare import does not fix it. A file that calls `ScriptedSpawner.make` itself needs nothing.
- No pattern finds `ScriptedSpawner` under an import alias, or one line of an import that spans several with other names on it. The typecheck reports each. A test that imports the root with `import()` and destructures `ScriptedSpawner` gets `undefined`.
- The third and fourth patterns also match correct code that imports a name of your own with the same spelling. Leave such a hit.
- No other package of the kit re-exports the double.
