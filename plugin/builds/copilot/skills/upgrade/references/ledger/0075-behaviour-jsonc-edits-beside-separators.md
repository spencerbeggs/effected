---
id: "0075"
title: "jsonc: an edit to text holding U+2028 or U+2029 in a string is correct, where it could write a duplicate key or broken JSON"
kind: behaviour
shows: behavioural
applies:
  "@effected/jsonc": ">=0.29.0"
  "@effected/package-json": ">=0.39.0"
detect: ["JsoncModifier\\.(modify|modifyResult)([^A-Za-z0-9_]|$)", "PackageJsonFormat\\.modify(Result|ToString|ToStringResult)?([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PackageJsonFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `JsoncModifier` lost its place at a raw U+2028 or U+2029 in a string, and reported no error. Setting a key after the character added the key a second time, replacing the value that held it wrote invalid text, adding a key to one-line text wrote invalid text, and removing a key after it did nothing. In `@effected/package-json`, `PackageJsonFormat.modify` and its variants, and the `modify` of the `PackageJsonFile` service, edit through the same function and did the same. Every such edit is correct now.
- The search finds each use of `PackageJsonFile`, because the call is on the service your code holds, such as `file.modify(path, edits)`. A file that only reads or writes a whole manifest through it is not affected.
- Take the release, then check the files your code has edited. The damage is in a file that holds either character: `git grep -lP '\x{2028}|\x{2029}' -- '*.json' '*.jsonc'` lists them where Git has PCRE support. Read each for a key that appears twice in one object. `JSON.parse` keeps the last copy and does not report the first.
- An edit made without `formattingOptions` takes its indentation from the document's first indented line. Spaces after either character inside a string no longer count as that line.
