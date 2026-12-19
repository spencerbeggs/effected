---
"@effected/config-file": minor
---

## Features

### Read one file's part of an overlay load with `ConfigMerge.contributionOf`

`ConfigMerge.contributionOf(documents, index, decoded)` returns the part of the merged, decoded value that one file supplied. It follows the rules of `ConfigMerge.originOf`: tables are read key by key, every other value is kept whole, and a key no file wrote is left out.

Pass `sourcePath` when the decode moves keys or computes them, such as a list of the keys it ignored. It maps a path in the decoded value to the raw path it came from, so the entry goes to the file that wrote the key:

```ts
const local = ConfigMerge.contributionOf(documents, 0, decoded, {
  sourcePath: (path) =>
    path[0] !== "ignored" ? path : path.length === 1 ? undefined : ["lint", ...path.slice(1)],
});
```
