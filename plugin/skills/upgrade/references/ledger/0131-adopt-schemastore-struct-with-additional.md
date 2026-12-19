---
id: "0131"
title: "schemastore, plugin: StructWithAdditional replaces a negative-lookahead patternProperties key, and a test can validate an instance in process"
kind: adopt
shows: none
applies:
  "@effected/schemastore": ">=0.38.0"
  "@effected/plugin": ">=0.15.0"
detect: ["StructWithRest", "\\^\\(\\?!", "schema\",[[:space:]]*\"validate\""]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["schemastore-struct-with-additional", "plugin-testing-schema"]
---

- **Where a struct takes "these keys, plus any other key that holds a given shape"**, use `StructWithAdditional`. The published document then has `additionalProperties` in place of a pattern that lists every declared key. Expect the schema check to report a contract change, and upgrade `@effected/plugin` with `@effected/schemastore`, because the plugin's own copy writes the document.
- **Where a separate walk reports a misspelt key**, keep it if it must name a stray scalar: that is a type issue at the key's path, not an excess key.
- **Where a test starts `effected schema validate` in a child process**, use `InstanceValidator` and `AjvInstanceValidator` from `@effected/plugin/testing/schema`.

Check each shape against the installed `.d.ts`.
