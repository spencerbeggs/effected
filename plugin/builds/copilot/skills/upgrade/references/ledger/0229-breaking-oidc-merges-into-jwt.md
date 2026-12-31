---
id: "0229"
title: "oidc: the package is gone, and @effected/jwt exports Oidc, IdTokenClaims and IdentityToken"
kind: breaking
shows: typed
applies:
  "@effected/jwt": ">=0.15.0"
  "@effected/pnpm-plugin-effected": ">=0.33.3"
detect: ["@effected/oidc"]
exclude: ["*.md"]
renames:
  "@effected/oidc": "@effected/jwt"
---

- `@effected/oidc` has no new version and no shim, and the `effected` catalog no longer lists it. A manifest that asks for it as `catalog:effected` or `catalog:effected:peers` fails at install.
- In every `package.json`, replace `@effected/oidc` with `@effected/jwt`, or remove it where `@effected/jwt` is already listed.
- Replace the import. `@effected/jwt` exports namespaces (entry 0231), so the name moves behind its module. Import a module from the root, or from its own subpath as `import * as Oidc from "@effected/jwt/Oidc"`:

| Old, from `@effected/oidc` | New, from `@effected/jwt` |
| --- | --- |
| `Oidc.verify`, `Oidc.decodeUnverified` | unchanged, as exports of `Oidc` |
| `OidcVerifyOptions` | `Oidc.VerifyOptions` |
| `IdTokenClaims` (the schema and its type) | `IdTokenClaims.IdTokenClaims` |
| `IdentityToken` (the service class) | `IdentityToken.IdentityToken` |
| `IdentityToken.layerStatic`, `IdentityToken.makeTest`, `IdentityToken.layerTest` | unchanged, as exports of `IdentityToken` |
| `IdentityToken.of`, `IdentityToken.use` and other inherited members | `IdentityToken.IdentityToken.of`, and so on |
| `IdentityTokenError` | `IdentityToken.IdentityTokenError` |
| `IdentityTokenShape` | `IdentityToken.Shape` |

- `@effected/jwt/IdentityToken` reaches nothing but `effect`. Use `import * as IdentityToken from "@effected/jwt/IdentityToken"`, not the root, when you need only the contract: a program that signs with `@effected/sbom` and never reads a token then links no JWT code.
- The arguments, the results and the failures are unchanged, `JwtError` and `IdentityTokenError` tags included.
- An `@effected/oidc` still installed beside the new release declares another service: a layer built on its `IdentityToken` does not answer `@effected/sbom`'s signer or `@effected/github-actions`. Entry 0230 has the new service key and span names.
