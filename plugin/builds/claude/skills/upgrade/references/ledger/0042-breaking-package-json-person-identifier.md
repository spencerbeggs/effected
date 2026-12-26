---
id: "0042"
title: "package-json: Person's Schema identifier is PackageJsonPerson"
kind: breaking
shows: behavioural
applies:
  "@effected/package-json": ">=0.38.0"
detect: ["PersonEncoded", "Expected Person", "Person\\(\\{"]
closes: ["#1822"]
changesets: ["package-json-person-schema-identifier"]
---

- The `Person` class of `@effected/package-json` keeps its name, and its Schema identifier is now `PackageJsonPerson`. Nothing to rename in imports.
- Three outputs change. A JSON Schema generated from `Person` itself names the definition `PackageJsonPersonEncoded`. An encode issue for a value that is not an instance reads `Expected PackageJsonPerson`. `String(person)` prints `PackageJsonPerson({...})`. Update a snapshot, a fixture or an assertion that holds the old text.
- The patterns also match `@effected/schema-org`'s `Person`, which is unchanged. Act only on a hit that comes from `@effected/package-json`.
- JSON Schemas generated from `Person.schema`, `Person.FromString`, `Person.FromValue` and `Package` are unchanged, and so is every decode error.
