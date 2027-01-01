---
id: "0243"
title: "schema-org: one namespace per module, a document is JsonLdDocument.JsonLdDocument, and the shared field records are named Fields"
kind: breaking
shows: typed
applies:
  "@effected/schema-org": ">=0.19.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(ThingFields|CreativeWorkFields|TechArticleFields|JsonLdNode|ConflictingTermError|DuplicateNodeIdError|InvalidNodeIdError|NodeId|HasNodeId|ConformanceIssue|ConformanceOptions|NonConformantGraphError|UnknownTerm|PropertyNotOnType|DeprecatedType|DeprecatedProperty|DanglingReference|TermKind)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/schema-org(/validate)?[\"']", "^[[:space:]]*(type[[:space:]]+)?(ThingFields|CreativeWorkFields|TechArticleFields|JsonLdNode|ConflictingTermError|DuplicateNodeIdError|InvalidNodeIdError|HasNodeId|ConformanceIssue|ConformanceOptions|NonConformantGraphError|UnknownTerm|PropertyNotOnType|DeprecatedType|DeprecatedProperty|DanglingReference)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_.])Vocabulary\\.version([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])(APIReference|CreativeWork|JsonLdDocument|NodeRef|SoftwareSourceCode|TechArticle|Organization|Person)\\.(make|makeOption|makeEffect|fields|identifier|annotate|check|extend|mapFields|Type|Encoded)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.\"'])(APIReference|CreativeWork|JsonLdDocument|NodeRef|SoftwareSourceCode|TechArticle)\\[", "(:|<|[|]|&|=|=>|[(])[[:space:]]*(APIReference|CreativeWork|JsonLdDocument|NodeRef|SoftwareSourceCode|TechArticle)([^A-Za-z0-9_.]|$)", "(^|[^A-Za-z0-9_])(readonly|keyof|typeof|extends|implements|satisfies|instanceof|new)[[:space:]]+(APIReference|CreativeWork|JsonLdDocument|NodeRef|SoftwareSourceCode|TechArticle)([^A-Za-z0-9_.]|$)", "[^A-Za-z0-9_*](as|is)[[:space:]]+(APIReference|CreativeWork|JsonLdDocument|NodeRef|SoftwareSourceCode|TechArticle)([^A-Za-z0-9_.[:space:]]|[[:space:]]+[^f[:space:]]|$)", ",[[:space:]]*(APIReference|CreativeWork|JsonLdDocument|NodeRef|SoftwareSourceCode|TechArticle)[[:space:]]*[>|&]", "import\\([[:space:]]*[\"']@effected/schema-org[\"']"]
exclude: ["*.md"]
---

- `@effected/schema-org` exports eleven namespaces, one per module, from the root and from the subpaths of the same names: `APIReference`, `Conformance`, `CreativeWork`, `JsonLdDocument`, `NodeRef`, `Organization`, `Person`, `SoftwareSourceCode`, `TechArticle`, `Thing` and `Vocabulary`. Check the names against the installed `.d.ts`.
- What a document serializes to is unchanged, and so are the instance members, the issues and their order, the messages, the span names, the `_tag`s and the schema identifiers. A stored document or error decodes as before.
- The class a module is named after is inside it, so it takes both parts wherever it is a constructor, a type, a schema or the right side of `instanceof`: `Person.Person.make({ ... })`, `JsonLdDocument.JsonLdDocument`, `NodeRef.NodeRef`. Calls such as `JsonLdDocument.buildResult(...)`, `NodeRef.to(...)`, `Conformance.check(...)` and `Vocabulary.hasType(...)` need no change.
- Old name to new name:

| Old | New |
| --- | --- |
| `APIReference`, `CreativeWork`, `Organization`, `Person`, `SoftwareSourceCode`, `TechArticle` (the classes) | the same name twice, such as `Person.Person` |
| `Person.make`, and `make` of the other five | `Person.Person.make` |
| `ThingFields` | `Thing.Fields` |
| `CreativeWorkFields` | `CreativeWork.Fields` |
| `TechArticleFields` | `TechArticle.Fields` |
| `JsonLdDocument` (the class), `JsonLdDocument.make` | `JsonLdDocument.JsonLdDocument`, `JsonLdDocument.JsonLdDocument.make` |
| `JsonLdDocument.build`, `.buildResult` | unchanged, as exports of `JsonLdDocument` |
| `JsonLdNode` | `JsonLdDocument.Node` |
| `DuplicateNodeIdError`, `ConflictingTermError` | the same names, in `JsonLdDocument` |
| `NodeRef` (the class), `NodeRef.make` | `NodeRef.NodeRef`, `NodeRef.NodeRef.make` |
| `NodeRef.to`, `.toCheckedResult`, `.toChecked`, `.isValidId` | unchanged, as exports of `NodeRef` |
| `NodeId`, `HasNodeId`, `InvalidNodeIdError` | the same names, in `NodeRef` |
| `Conformance.check`, `.validateResult`, `.validate` | unchanged, as exports of `Conformance`; there is no class `Conformance` |
| `ConformanceIssue` | `Conformance.Issue` |
| `ConformanceOptions` | `Conformance.Options` |
| `UnknownTerm`, `PropertyNotOnType`, `DeprecatedType`, `DeprecatedProperty`, `DanglingReference`, `TermKind`, `NonConformantGraphError` | the same names, in `Conformance` |
| `Vocabulary.version` | `Vocabulary.VERSION` |
| `Vocabulary.hasType`, `.hasProperty`, `.ancestorsOf`, `.propertiesOf`, `.isPropertyOn`, `.supersededBy` | unchanged, as exports of `Vocabulary`; there is no class `Vocabulary` |

- No pattern finds an import from the root that names only classes and functions whose names did not change, such as `import { JsonLdDocument, Person } from "@effected/schema-org"`. The same line is correct after the change, and what changes is each use of the class. List the files with `git grep -nE "@effected/schema-org"` and read them.
- No pattern finds `Person` or `Organization` as a type, in `instanceof` or as a schema (`: Person`, `ReadonlyArray<Organization>`), because those names are common. Nor one of the other classes passed as a plain value after another argument, such as `isOfType(value, NodeRef)`, in an array literal such as `[NodeRef, TechArticle]`, or after `return`; a class alone on a line of a type written over several lines; a class under an import alias, such as `Person as SchemaPerson` and then `SchemaPerson.make`; `NodeId` or `TermKind` alone on a line of an import of several lines; several old names on one such line; or a name read through a namespace import of the root (`SchemaOrg.ThingFields`, now `SchemaOrg.Thing.Fields`). The typecheck reports each of these. It reports nothing in an untyped file, where `Vocabulary.version` reads as `undefined`.
- The patterns also match correct code that imports a class by name from its subpath, such as `import { NodeRef } from "@effected/schema-org/NodeRef"` and then `: NodeRef`, or `Person.make` after the same kind of import. They match a class of your own or of another package that is named `Person` or `Organization`, `@effected/package-json`'s `Person` among them. Leave such a hit. The last pattern finds a dynamic `import()` of the root: what it destructures is now a namespace.
- No other package of the kit re-exports these from `@effected/schema-org`, so a consumer holds them through `@effected/schema-org` alone.
- A test that replaces `Conformance.check` or another of these functions with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/schema-org/Conformance", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use.
