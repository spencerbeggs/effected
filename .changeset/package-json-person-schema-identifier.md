---
"@effected/package-json": minor
---

## Breaking Changes

### The `Person` schema identifier is now `PackageJsonPerson`

The class is still exported as `Person`, but its schema identifier changed. As a result:

- A generated JSON Schema names the definition `$defs.PackageJsonPersonEncoded`
- An encode issue reads `Expected PackageJsonPerson`
- `String(person)` prints `PackageJsonPerson({...})`

**Migration:** update any code or snapshot that matches the old `Person` identifier in those places.
