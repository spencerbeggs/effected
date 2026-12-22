---
id: "0146"
title: "commands: ExecutableLookup.find and ModuleImport.versioned"
kind: adopt
shows: none
applies:
  "@effected/commands": ">=0.30.0"
detect: ["import\\(.*[?&](v|t|mtime|hash|digest)=", "delimiter\\)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["commands-executable-lookup-module-import"]
closes: [1782, 1783]
---

- **Where you search `PATH` by hand, or run `which`, to find a program before you spawn it**, use `ExecutableLookup.find`. Pass the workspace as `exclude` so that a program a repository ships is never the one you run, and spawn the absolute path it returns.
- **Where you import an edited module again by adding a query to its URL**, use `ModuleImport.versioned` with a digest of the file. Node never unloads a module, so a long-lived process must handle `ModuleImportBudgetError`, which means a restart is due.

Check each shape against the installed `.d.ts`.
