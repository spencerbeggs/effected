---
id: "0041"
title: "commands: ModuleResolution is ModuleResolver"
kind: breaking
shows: typed
applies:
  "@effected/commands": ">=0.31.0"
detect: ["ModuleResolution\\.(resolve|isStale|load|loadOptional)", "ModuleResolution[^A-Za-z].*@effected/commands/node-sync", "effected\\.commands\\.ModuleResolution"]
exclude: ["*.md"]
closes: ["#1822"]
changesets: ["commands-module-resolver-rename"]
---

- `@effected/commands/node-sync` renames `ModuleResolution` to `ModuleResolver`. Rename the import and every `ModuleResolution.resolve`, `.isStale`, `.load` and `.loadOptional` call. Its option and error types (`ModuleResolveOptions`, `ModuleLoadOptions`, `ModuleLoadError`, `ModuleLoadReason`) keep their names.
- `@effected/tsconfig-json`'s `ModuleResolution`, the schema of the compiler option, is a different export and is unchanged.
- The span is now `effected.commands.ModuleResolver.loadOptional`. Update any dashboard, alert or span filter that names `effected.commands.ModuleResolution`.
