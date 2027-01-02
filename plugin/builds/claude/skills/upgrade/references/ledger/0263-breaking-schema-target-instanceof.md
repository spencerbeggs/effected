---
id: "0263"
title: "schemastore, plugin: SchemaTarget, DriftPolicy, KeywordFamilies, SchemaVersioning and SchemastoreVersion are not classes, so nothing is tested with instanceof against them"
kind: breaking
shows: typed
applies:
  "@effected/schemastore": ">=0.40.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(^|[^A-Za-z0-9_$])instanceof[[:space:]]+([A-Za-z0-9_$]+[.])*(SchemaTarget|DriftPolicy|KeywordFamilies|SchemaVersioning|SchemastoreVersion)([^A-Za-z0-9_$.]|$)"]
exclude: ["*.md"]
---

- `value instanceof SchemaTarget` fails the typecheck, and in JavaScript it throws a `TypeError` where it used to answer `false`. It never answered `true`: `SchemaTarget.make` builds a plain object. Delete the test, or ask about the field you read next, such as `Predicate.hasProperty(value, "$id")`.
- The same holds for `DriftPolicy`, `KeywordFamilies`, `SchemaVersioning` and `SchemastoreVersion`, which never had an instance.
- `value instanceof HostedSchema`, `CatalogEntry`, `CatalogLintFinding`, `ChangeRules` and `InvalidSchemaVersionError` still work from `@effected/plugin`. From `@effected/schemastore`, the class is a member of the module that holds it, such as `HostedSchema.HostedSchema`, and `CatalogLintFinding` is `CatalogEntry.LintFinding`.
- From `@effected/plugin` all five names still name a type. `SchemaTarget` is the type of a target, and the other four are types with no members.
- The pattern misses a class held under another name, and it matches a class of your own with one of these names.
