---
id: "0241"
title: "shell: one namespace per module, a parsed script is ShellScript.ShellScript, and the walk's limits are constants in capitals"
kind: breaking
shows: typed
applies:
  "@effected/shell": ">=0.9.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(ShellCommandWalk|ShellNestedScript|ShellTruncation|ShellSplitWord|ShellDiagnosticCode|ShellRedirectionMode|ShellRedirectionOperator|ShellOperator|ShellSegmentRole|ShellWordContext|ShellExpansionPart|ShellSubstitutionPart|Shell(AnsiC|Arithmetic|Bare|Brace|CommandSubstitution|DoubleQuoted|Glob|Opaque|ProcessSubstitution|SingleQuoted|Tilde|Variable)Part)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/shell[\"']", "^[[:space:]]*(type[[:space:]]+)?(ShellCommandWalk|ShellNestedScript|ShellTruncation|ShellSplitWord|ShellDiagnosticCode|ShellRedirectionMode|ShellRedirectionOperator|ShellOperator|ShellSegmentRole|ShellWordContext|ShellExpansionPart|ShellSubstitutionPart|Shell(AnsiC|Arithmetic|Bare|Brace|CommandSubstitution|DoubleQuoted|Glob|Opaque|ProcessSubstitution|SingleQuoted|Tilde|Variable)Part)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_.])ShellScript\\.(defaultMaxDepth|walkRecordLimit|walkCharacterLimit)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])Shell(Assignment|AssignmentBuiltin|Command|Comment|Diagnostic|Function|Group|Heredoc|Redirection|Script|Segment|Word|WordPart)(\\[|\\.(make|makeOption|makeEffect|fields|identifier|annotate|check|extend|mapFields|Type|Encoded)([^A-Za-z0-9_]|$))", "(:|<|[|]|&|=|=>|[(])[[:space:]]*Shell(Assignment|AssignmentBuiltin|Command|Comment|Diagnostic|Function|Group|Heredoc|Redirection|Script|Segment|Word|WordPart)([^A-Za-z0-9_.]|$)", "(^|[^A-Za-z0-9_])(readonly|keyof|typeof|extends|implements|satisfies|instanceof|new)[[:space:]]+Shell(Assignment|AssignmentBuiltin|Command|Comment|Diagnostic|Function|Group|Heredoc|Redirection|Script|Segment|Word|WordPart)([^A-Za-z0-9_.]|$)", "[^A-Za-z0-9_*](as|is)[[:space:]]+Shell(Assignment|AssignmentBuiltin|Command|Comment|Diagnostic|Function|Group|Heredoc|Redirection|Script|Segment|Word|WordPart)([^A-Za-z0-9_.[:space:]]|[[:space:]]+[^f[:space:]]|$)", ",[[:space:]]*Shell(Assignment|AssignmentBuiltin|Command|Comment|Diagnostic|Function|Group|Heredoc|Redirection|Script|Segment|Word|WordPart)[[:space:]]*[>|&]", "import\\([[:space:]]*[\"']@effected/shell[\"']"]
exclude: ["*.md"]
---

- `@effected/shell` exports fourteen namespaces, one per module, from the root and from the subpaths of the same names: `ShellAssignment`, `ShellAssignmentBuiltin`, `ShellCommand`, `ShellComment`, `ShellDiagnostic`, `ShellFunction`, `ShellGroup`, `ShellHeredoc`, `ShellRedirection`, `ShellScript`, `ShellSegment`, `ShellSyntax`, `ShellWord` and `ShellWordPart`. Check the names against the installed `.d.ts`.
- What a string parses to is unchanged, and so are the instance members, the diagnostics, the limits, the span name and the schema identifiers. An encoded script or walk decodes as before, and the identifiers keep the old names, such as `ShellCommandWalk` for `ShellScript.CommandWalk`.
- The class a module is named after is inside it, so it takes both parts wherever it is a type, a schema or the right side of `instanceof`: `ShellScript.ShellScript`, `ShellCommand.ShellCommand`, `ShellWord.ShellWord`. Calls such as `ShellSyntax.parse(...)` and `ShellCommand.fromSegment(...)` need no change.
- Old name to new name:

| Old | New |
| --- | --- |
| `ShellSyntax.parse`, `.parseEffect` | unchanged, as exports of `ShellSyntax`; there is no class `ShellSyntax` |
| `ShellScript` (the class), `ShellScript.make` | `ShellScript.ShellScript`, `ShellScript.ShellScript.make` |
| `ShellScript.defaultMaxDepth` | `ShellScript.DEFAULT_MAX_DEPTH` |
| `ShellScript.walkRecordLimit` | `ShellScript.WALK_RECORD_LIMIT` |
| `ShellScript.walkCharacterLimit` | `ShellScript.WALK_CHARACTER_LIMIT` |
| `ShellCommandWalk` | `ShellScript.CommandWalk` |
| `ShellNestedScript` | `ShellScript.NestedScript` |
| `ShellTruncation` | `ShellScript.Truncation` |
| `ShellCommand` (the class) | `ShellCommand.ShellCommand` |
| `ShellCommand.fromSegment`, `.commandString`, `.splitString`, `.wrapperNames`, `.reservedWords` | unchanged, as exports of `ShellCommand` |
| `ShellSplitWord` | `ShellCommand.SplitWord` |
| `ShellSegment` (the class) | `ShellSegment.ShellSegment` |
| `ShellOperator` | `ShellSegment.Operator` |
| `ShellSegmentRole` | `ShellSegment.Role` |
| `ShellWord` (the class) | `ShellWord.ShellWord` |
| `ShellWord.literalWith` | unchanged, as an export of `ShellWord`, with the options type `ShellWord.LiteralWithOptions` |
| `ShellWordContext` | `ShellWord.Context` |
| `ShellAssignment` (the class) | `ShellAssignment.ShellAssignment` |
| `ShellAssignment.valueWith` | unchanged, as an export of `ShellAssignment` |
| `ShellRedirection` (the class) | `ShellRedirection.ShellRedirection` |
| `ShellRedirectionOperator` | `ShellRedirection.Operator` |
| `ShellRedirectionMode` | `ShellRedirection.Mode` |
| `ShellDiagnostic` (the class) | `ShellDiagnostic.ShellDiagnostic` |
| `ShellDiagnosticCode` | `ShellDiagnostic.Code` |
| `ShellAssignmentBuiltin`, `ShellComment`, `ShellFunction`, `ShellGroup`, `ShellHeredoc` (the classes) | the same name twice, such as `ShellGroup.ShellGroup` |
| `ShellWordPart` (the union) | `ShellWordPart.ShellWordPart` |
| `ShellExpansionPart` | `ShellWordPart.ExpansionPart` |
| `ShellSubstitutionPart` | `ShellWordPart.SubstitutionPart` |
| `ShellAnsiCPart`, `ShellArithmeticPart`, `ShellBarePart`, `ShellBracePart`, `ShellCommandSubstitutionPart`, `ShellDoubleQuotedPart`, `ShellGlobPart`, `ShellOpaquePart`, `ShellProcessSubstitutionPart`, `ShellSingleQuotedPart`, `ShellTildePart`, `ShellVariablePart` | the same names, in `ShellWordPart` |

- No pattern finds an import from the root that names only classes and functions whose names did not change, such as `import type { ShellCommand, ShellSegment } from "@effected/shell"`. The same line is correct after the change, and what changes is each use of the class. List the files with `git grep -nE "@effected/shell"` and read them.
- No pattern finds: one of these classes passed as a plain value after another argument, such as `isOfType(value, ShellScript)`, in an array literal such as `[ShellScript, ShellWord]`, or after `return`; a class alone on a line of a type written over several lines; a class under an import alias, such as `ShellWord as Word` and then `: Word`; several old names on one line of an import of several lines; or a name read through a namespace import of the root (`Shell.ShellTruncation`, now `Shell.ShellScript.Truncation`). The typecheck reports each one that is a type or a schema. It reports nothing in an untyped file, where `ShellScript.defaultMaxDepth` reads as `undefined`.
- The patterns also match correct code that imports a class or a type by name from its subpath, such as `import { ShellScript } from "@effected/shell/ShellScript"` and then `: ShellScript`, or a part class alone on a line of an import from `@effected/shell/ShellWordPart`. They match a module passed whole, such as `Object.keys(ShellScript)`, and a comment with words such as "is ShellScript". Leave such a hit. The last pattern finds a dynamic `import()` of the root: what it destructures is now a namespace.
- No other package of the kit exports these names, so a consumer holds them through `@effected/shell` alone.
- A test that replaces `ShellSyntax.parse` with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/shell/ShellSyntax", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use.
