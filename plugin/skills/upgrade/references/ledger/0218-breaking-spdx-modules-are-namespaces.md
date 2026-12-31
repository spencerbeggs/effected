---
id: "0218"
title: "spdx: one namespace per module, isValidExpression is SpdxExpression.isValid, of is make and the classes are License.License and LicenseException.LicenseException"
kind: breaking
shows: typed
applies:
  "@effected/spdx": ">=0.24.0"
detect: ["(^|[^A-Za-z0-9_])isValidExpression([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(License|LicenseException)\\.of\\(", "(^|[^A-Za-z0-9_.])(License|LicenseException)\\.make\\([[:space:]]*\\{", "(^|[^A-Za-z0-9_])SpdxExpression\\.Schema([^A-Za-z0-9_]|$)", "(import|export).*[^A-Za-z0-9_]+(InvalidSpdxExpressionError|LicenseNode|LicenseRefNode|WithExceptionNode|AndNode|OrNode|SpdxExpression)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/spdx[\"']", "^[[:space:]]*(type[[:space:]]+)?(InvalidSpdxExpressionError|LicenseRefNode|WithExceptionNode),?[[:space:]]*$"]
exclude: ["*.md"]
---

- `@effected/spdx` exports three namespaces, `License`, `LicenseException` and `SpdxExpression`, from the root and from the subpaths of the same names. Check the names against the installed `.d.ts`.
- Old name to new name:

| Old | New |
| --- | --- |
| `License` (the class, as a type, a schema or `instanceof`) | `License.License` |
| `License.make({ id, deprecated })`, `License.fields` | `License.License.make(...)`, `License.License.fields` |
| `License.of(id, deprecated)` | `License.make(id, { deprecated })` |
| `InvalidSpdxExpressionError` | `License.InvalidSpdxExpressionError` |
| `LicenseException` (the class) | `LicenseException.LicenseException` |
| `LicenseException.make({ id, deprecated })`, `LicenseException.fields` | `LicenseException.LicenseException.make(...)`, `LicenseException.LicenseException.fields` |
| `LicenseException.of(id, deprecated)` | `LicenseException.make(id, { deprecated })` |
| `SpdxExpression` (the type) | `SpdxExpression.SpdxExpression` |
| `SpdxExpression.Schema` | `SpdxExpression.SpdxExpression` |
| `isValidExpression(input)` | `SpdxExpression.isValid(input)` |
| `LicenseNode`, `LicenseRefNode`, `WithExceptionNode`, `AndNode`, `OrNode` | the same names under `SpdxExpression` |

- `catalog`, `parse`, `parseResult`, `isKnownId`, `isDeprecatedId`, `isLicenseRef`, `SpdxExpression.FromString`, `.primaryLicense` and `.licensesOf` keep their spelling.
- No pattern finds `License`, `LicenseException` or `SpdxExpression` used as a type, a schema or with `instanceof`; `Spdx.License.make({ ... })` or `Spdx.LicenseException.make({ ... })` through a namespace import of the root; `License.fields` or another inherited member of a class; `LicenseNode`, `AndNode` or `OrNode` alone on a line of an import of several lines; several names on one line of an import of several lines; a dynamic `import()` of the package; or a member read through a namespace import of the root (`Spdx.isValidExpression` is found, `Spdx.LicenseNode` is not, and is now `Spdx.SpdxExpression.LicenseNode`). The typecheck reports each one.
- The fifth pattern also matches the correct `import { SpdxExpression } from "@effected/spdx"`, where the name is the module. Leave that import, and check how the file uses the name.
- `@effected/package-json`'s `licenseExpressionOf` returns the same value. Its type is written `Option<SpdxExpression.SpdxExpression>`.
- A test that replaces one member with `vi.spyOn(License, "parse")` or another spy on these no longer works on a module. Use `vi.mock("@effected/spdx/License", { spy: true })`.
- Under esbuild, import the module subpath to drop the members you do not use.
