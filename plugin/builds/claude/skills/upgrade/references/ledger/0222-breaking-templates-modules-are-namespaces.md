---
id: "0222"
title: "templates: one namespace per module, a service is ManagedSection.ManagedSection, and render and reconcile are renderResult and reconcileResult"
kind: breaking
shows: typed
applies:
  "@effected/templates": ">=0.26.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(SectionId|SectionKey|PlacedSection|ManagedSectionShape|ManagedSectionOptions|SectionFileError|SectionParseError|SectionRenderError|SectionReconciliation|SyncOutcome|CheckOutcome|Eol)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/templates[\"']", "^[[:space:]]*(type[[:space:]]+)?(SectionId|SectionKey|PlacedSection|ManagedSectionShape|ManagedSectionOptions|SectionReconciliation),?[[:space:]]*$", "(yield\\*|provide\\(|service\\()[[:space:]]*ManagedSection([^A-Za-z0-9_.]|$)", "(<|[|])[[:space:]]*ManagedSection[[:space:]]*[>|,]|,[[:space:]]*ManagedSection[[:space:]]*[>|]", "(^|[^A-Za-z0-9_.])(CommentStyle|Section|SectionId|SectionDialect|SectionDocument|PlacedSection)\\.(make|makeOption|makeEffect|fields)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])SectionDialect\\.default([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])SectionParseError\\.at\\(", "(success|value)[.]reconcile\\("]
exclude: ["*.md"]
---

- `@effected/templates` exports six namespaces, `CommentStyle`, `ManagedSection`, `Section`, `SectionDialect`, `SectionDocument` and `SectionOutcome`, from the root and from the subpaths of the same names. Check the names against the installed `.d.ts`.
- Marker syntax, parsing, reconciliation and file IO are unchanged, and so are error messages, error tags, span names and the service key `@effected/templates/ManagedSection`.
- The names `CommentStyle`, `ManagedSection`, `Section`, `SectionDialect` and `SectionDocument` are now the modules. The class or service of that name is inside each: `CommentStyle.CommentStyle`, `ManagedSection.ManagedSection`, and so on. Write `yield* ManagedSection.ManagedSection`.
- Old name to new name:

| Old | New |
| --- | --- |
| `CommentStyle` (the class) | `CommentStyle.CommentStyle` |
| `CommentStyle.make` | `CommentStyle.CommentStyle.make` |
| `CommentStyle.hash`, `.slash`, `.semicolon`, `.dash`, `.html`, `.block`, `.presets` | unchanged, as exports of `CommentStyle` |
| `ManagedSection` (the service class) | `ManagedSection.ManagedSection` |
| `ManagedSection.layer`, `.layerWith`, `.makeTest`, `.layerTest` | unchanged, as exports of `ManagedSection` |
| `ManagedSectionShape` | `ManagedSection.Shape` |
| `ManagedSectionOptions` | `ManagedSection.Options` |
| `SectionFileError` | `ManagedSection.SectionFileError` |
| `Section` (the class), `Section.make` | `Section.Section`, `Section.Section.make` |
| `SectionId`, `SectionId.make` | `Section.Id`, `Section.Id.make` |
| `SectionKey` | `Section.Key` |
| `PlacedSection`, `PlacedSection.make` | `Section.PlacedSection`, `Section.PlacedSection.make` |
| `SectionDialect` (the class), `SectionDialect.make` | `SectionDialect.SectionDialect`, `SectionDialect.SectionDialect.make` |
| `SectionDialect.default` | `SectionDialect.defaultDialect` |
| `dialect.render(section, eol)` | `dialect.renderResult(section, eol)` |
| `SectionRenderError` | `SectionDialect.SectionRenderError` |
| `Eol` | `SectionDialect.Eol` |
| `SectionDocument` (the class), `SectionDocument.make` | `SectionDocument.SectionDocument`, `SectionDocument.SectionDocument.make` |
| `SectionDocument.parse`, `.parseResult` | unchanged, as exports of `SectionDocument` |
| `document.reconcile(sections)` | `document.reconcileResult(sections)` |
| `SectionParseError` | `SectionDocument.SectionParseError` |
| `SectionParseError.at(path, error)` | `SectionDocument.makeParseErrorAt(path, error)` |
| `SectionReconciliation` | `SectionDocument.SectionReconciliation` |
| `SyncOutcome` | `SectionOutcome.SyncOutcome` |
| `CheckOutcome` | `SectionOutcome.CheckOutcome` |

- No pattern finds: `CommentStyle`, `Section`, `SectionDialect` or `SectionDocument` used as a type, a schema or with `instanceof`; `new` of a class or an error class, such as `new SectionRenderError(...)`, now `new SectionDialect.SectionRenderError(...)`; `ManagedSection` used as a value elsewhere, such as `Effect.provideService(ManagedSection, service)` or `Layer.succeed(ManagedSection, service)`; `ManagedSection` as a type argument between two others, or alone on a line of a type written over several lines; `.reconcile(...)` on a document held in a variable, or `.render(...)` on a dialect other than the default; `SectionFileError`, `SectionParseError`, `SectionRenderError`, `SyncOutcome`, `CheckOutcome` or `Eol` alone on a line of an import of several lines from the package root; several names on one line of an import of several lines; a dynamic `import()` of the package; or a name read through a namespace import of the root (`Templates.SectionId`, now `Templates.Section.Id`). The typecheck reports each one.
- The third, fourth and fifth patterns also match correct code that imports a class or the service by name from its subpath, such as `import { ManagedSection } from "@effected/templates/ManagedSection"` or `import { CommentStyle } from "@effected/templates/CommentStyle"`, and the second matches `PlacedSection` in a correct import of several lines from `@effected/templates/Section`. Leave such a hit. The last pattern matches any `.success.reconcile(` or `.value.reconcile(`; change only the call on a `SectionDocument`.
- A test that replaces a member of `ManagedSection` with `vi.spyOn` no longer works on a module. Use `vi.mock("@effected/templates/ManagedSection", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use.
