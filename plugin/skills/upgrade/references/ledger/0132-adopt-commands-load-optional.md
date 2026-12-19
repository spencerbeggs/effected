---
id: "0132"
title: "commands: ModuleResolution.loadOptional tells a package that is not installed from one that does not load"
kind: adopt
shows: none
applies:
  "@effected/commands": ">=0.29.0"
detect: ["ERR_MODULE_NOT_FOUND", "MODULE_NOT_FOUND", "ERR_DLOPEN_FAILED"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["commands-load-optional"]
---

- **Where you import an optional package and read the thrown error's code to learn whether it is installed**, use `ModuleResolution.loadOptional` from `@effected/commands/node-sync`. Not installed is `None`. A package that is there and does not load, because of its platform or a module it lacks, is a `ModuleLoadError` with a `reason` and a `code`.
- **Where you print the module's own error**, print the `ModuleLoadError` instead: its message holds none of the module's text, which may name install paths.

Check the shape against the installed `.d.ts`.
