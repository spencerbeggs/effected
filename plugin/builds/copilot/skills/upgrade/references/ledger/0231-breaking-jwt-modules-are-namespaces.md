---
id: "0231"
title: "jwt: one namespace per module, the services are JwksResolver.JwksResolver and JwksStore.JwksStore, and Jws.decodeUnverified is Jws.decodeUnverifiedResult"
kind: breaking
shows: typed
applies:
  "@effected/jwt": ">=0.15.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(import|export).*[^A-Za-z0-9_]+(CachedJwks|DecodedJws|JoseHeader|Jwks|JwksResolverOptions|JwksResolverShape|JwksStoreShape|JwtAlgorithm|JwtErrorReason|RegisteredClaims|SigningKey|TestIssuerShape|VerificationKey|VerifyOptions)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/jwt(/testing)?[\"']", "^[[:space:]]*(type[[:space:]]+)?(CachedJwks|DecodedJws|JwksResolverOptions|JwksResolverShape|JwksStoreShape|JwtAlgorithm|JwtErrorReason|TestIssuerShape),?[[:space:]]*$", "(^|[^A-Za-z0-9_])(Jws[.]decodeUnverified|JwtError[.]of)([^A-Za-z0-9_]|$)", "[.]resolverLayer([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_.])JwtError[.]make[(][[:space:]]*[{]", "((instanceof|new|yield[*])[[:space:]]+|(provide|service|serviceOption|succeed|effect|instanceOf)[(]|(provideService|instanceOf)[(][^,()]*,)[[:space:]]*(JwksResolver|JwksStore|JwtError)([^A-Za-z0-9_.]|$)", "(<|[|])[[:space:]]*(JwksResolver|JwksStore|JwtError)[[:space:]]*[>|,]|,[[:space:]]*(JwksResolver|JwksStore|JwtError)[[:space:]]*[>|]"]
exclude: ["*.md"]
---

- `@effected/jwt` exports ten namespaces, `IdTokenClaims`, `IdentityToken`, `Jwk`, `JwksResolver`, `JwksStore`, `Jws`, `Jwt`, `JwtError`, `JwtKey` and `Oidc`, from the root and from the subpaths of the same names. `@effected/jwt/testing` exports the namespace `TestIssuer`, which has no subpath. Entry 0229 covers the names that come from `@effected/oidc`. Check the names against the installed `.d.ts`.
- Verification, the defaults, the checks and their order, the `reason` values, the messages, the span names and the service keys `@effected/jwt/JwksResolver` and `@effected/jwt/JwksStore` are unchanged. So is the `_tag`, so `catchTag("JwtError", ...)` stays as it is.
- Old name to new name:

| Old | New |
| --- | --- |
| `Jws.sign`, `Jws.verify`, `Jwt.sign`, `Jwt.verify`, `JwtKey.fromPkcs8Pem`, `JwtKey.fromJwk`, `JwtKey.generate`, `JwtKey.verificationOf` | unchanged, as exports of the namespaces |
| `Jws.decodeUnverified` | `Jws.decodeUnverifiedResult` |
| `JoseHeader` | `Jws.JoseHeader` |
| `DecodedJws` | `Jws.DecodedJws` |
| `RegisteredClaims` | `Jwt.RegisteredClaims` |
| `VerifyOptions` | `Jwt.VerifyOptions` |
| `JwtAlgorithm` | `JwtKey.Algorithm` |
| `SigningKey` | `JwtKey.SigningKey` |
| `VerificationKey` | `JwtKey.VerificationKey` |
| `Jwk` (the schema and its type) | `Jwk.Jwk` |
| `Jwks` | `Jwk.Jwks` |
| `JwksResolver` (the service class) | `JwksResolver.JwksResolver` |
| `JwksResolver.layer`, `.layerWith`, `.layerUncoalesced`, `.forIssuer` | unchanged, as exports of `JwksResolver` |
| `JwksResolverOptions` | `JwksResolver.Options` |
| `JwksResolverShape` | `JwksResolver.Shape` |
| `JwksStore` (the service class) | `JwksStore.JwksStore` |
| `JwksStore.layerMemory` | unchanged, as an export of `JwksStore` |
| `JwksStore.of`, `JwksResolver.of` and other inherited members | `JwksStore.JwksStore.of`, `JwksResolver.JwksResolver.of` |
| `JwksStoreShape` | `JwksStore.Shape` |
| `CachedJwks` | `JwksStore.CachedJwks` |
| `JwtError` (the class, as a type or with `instanceof`) | `JwtError.JwtError` |
| `JwtError.make({ reason, detail })`, `new JwtError({ ... })` | `JwtError.JwtError.make({ reason, detail })`, or `JwtError.make(reason, detail, { kid, cause })` |
| `JwtError.of` | `JwtError.make` |
| `JwtErrorReason` | `JwtError.Reason` |
| `TestIssuer.make`, `TestIssuer.rotate` | unchanged, as exports of `TestIssuer` |
| `TestIssuerShape` | `TestIssuer.Shape` |
| `resolverLayer`, a field of the test issuer | `layerResolver` |
| `httpClient`, a field of the test issuer | `layerHttpClient` |

- `@effected/github-actions` changes no export, but `TestOidcRunner.make()` answers the same test issuer in its `issuer` field: `runner.issuer.resolverLayer` becomes `runner.issuer.layerResolver`. The runner's own `httpClient` keeps its name.
- `ActionsOidc.verify` and the App layers of `@effected/github` fail and require as before. An annotation that names their types writes `JwtError.JwtError` and `JwksResolver.JwksResolver`.
- No pattern finds: `httpClient` read from a test issuer; `resolverLayer` taken by destructuring; `Jwk` as a type or a schema; `Jwks`, `JoseHeader`, `RegisteredClaims`, `SigningKey`, `VerificationKey` or `VerifyOptions` alone on a line of an import of several lines; several names on one line of an import of several lines; `JwtError`, `JwksResolver` or `JwksStore` as a return or parameter type, passed as any other argument, or alone on a line of a call or a type written over several lines; a member the class inherits, such as `JwtError.fields` or `JwksStore.of`; a name brought in under an alias; a dynamic `import()` or an `import()` type of the package; or a name read through a namespace import of the root. The typecheck reports each one.
- The fourth pattern also matches `Workspaces.resolverLayer` of `@effected/workspaces`, which this entry does not change. The last two also match code that imports the class by name from its subpath, `import { JwtError } from "@effected/jwt/JwtError"`, and the second and the last two match a class or type of your own with one of these names. Leave such a hit.
- A test that replaces one member with `vi.spyOn(Jwt, "verify")` or another spy on these no longer works on a module. Use `vi.mock("@effected/jwt/Jwt", { spy: true })`, which spies on the copy that a caller importing that subpath sees.
- Under esbuild, import the module subpath to drop the members you do not use: `import * as Jwt from "@effected/jwt/Jwt"`.
