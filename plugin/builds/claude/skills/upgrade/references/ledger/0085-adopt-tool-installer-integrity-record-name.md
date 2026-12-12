---
id: "0085"
title: "github-actions: ToolInstaller.integrityRecordName names the .effected-integrity.json record file"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.44.0"
detect: ["\\.effected-integrity\\.json"]
exclude: ["*.md", "*.yml", "*.yaml", "*.sh", "**/dist/**", "dist/**"]
changesets: ["tool-hits-check-their-digest"]
---

`ToolInstaller.integrityRecordName` in `@effected/github-actions` is the name of the integrity record both installers write at a tool-cache entry's root, `.effected-integrity.json`. Where TypeScript code spells that name itself (a test that reads or seeds the record, a check of what an install verified), read the static instead, so the code follows the kit if the name ever moves. Shell steps and workflow files keep the literal.

Check the static against the installed `.d.ts`.
