---
id: "0217"
title: "github-commands: one namespace per module, WorkflowCommand.groupDepthKey is GROUP_DEPTH_KEY and AnnotationProperties is WorkflowCommand.AnnotationProperties"
kind: breaking
shows: typed
applies:
  "@effected/github-commands": ">=0.12.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])groupDepthKey([^A-Za-z0-9_]|$)", "(import|export).*[^A-Za-z0-9_]AnnotationProperties[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/github-commands[\"']", "^[[:space:]]*(type[[:space:]]+)?AnnotationProperties,?[[:space:]]*$"]
exclude: ["*.md"]
---

- `WorkflowCommand` and `CommandNeutralizer` are namespaces of plain functions, no longer classes of statics. Both are also subpaths: `import * as WorkflowCommand from "@effected/github-commands/WorkflowCommand"`. The root of `@effected/github-commands` and of `@effected/github-actions` export the same two names. Check them against the installed `.d.ts`.
- Every call keeps its spelling: `WorkflowCommand.render`, `.debug`, `.notice`, `.warning`, `.error`, `.group`, `.endGroup`, `.addMask`, and `CommandNeutralizer.lines`, `.text` and `.quote`.
- `WorkflowCommand.groupDepthKey` is `WorkflowCommand.GROUP_DEPTH_KEY`, from either package. Its value is unchanged.
- From `@effected/github-commands`, the type `AnnotationProperties` is `WorkflowCommand.AnnotationProperties`. From `@effected/github-actions` it is still `AnnotationProperties`, so leave that import as it is: the pattern that matches the name alone on a line of an import finds both.
- No pattern finds `AnnotationProperties` among several names on one line of an import of several lines, a dynamic `import()` of the package, or the type read through a namespace import of the root (`Commands.AnnotationProperties`, now `Commands.WorkflowCommand.AnnotationProperties`). The typecheck reports each one.
- A test that replaces one member with `vi.spyOn(WorkflowCommand, "error")` or `vi.spyOn(CommandNeutralizer, "text")` no longer works on a module. Use `vi.mock("@effected/github-commands/WorkflowCommand", { spy: true })`, which spies on the copy that a caller importing that subpath sees. A caller that imports from a root does not see that mock: mock the specifier it imports, `@effected/github-commands` or `@effected/github-actions`.
- Under esbuild, import the module subpath to drop the members you do not use.
