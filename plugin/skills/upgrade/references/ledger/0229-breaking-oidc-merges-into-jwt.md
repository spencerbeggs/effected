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
- Replace the import. The names are unchanged:

| Old, from `@effected/oidc` | New |
| --- | --- |
| `Oidc`, `OidcVerifyOptions` | the same names from `@effected/jwt` |
| `IdTokenClaims` | the same name from `@effected/jwt` |
| `IdentityToken`, `IdentityTokenError`, `IdentityTokenShape` | the same names from `@effected/jwt/IdentityToken` |

- `@effected/jwt/IdentityToken` reaches nothing but `effect`. Import from there, not from the root, when you need only the contract: a program that signs with `@effected/sbom` and never reads a token then links no JWT code.
- The arguments, the results and the failures are unchanged, `JwtError` and `IdentityTokenError` tags included.
- An `@effected/oidc` still installed beside the new release declares another service: a layer built on its `IdentityToken` does not answer `@effected/sbom`'s signer or `@effected/github-actions`. Entry 0230 has the new service key and span names.
