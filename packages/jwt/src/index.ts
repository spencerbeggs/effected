/**
 * JWS, JWT, JWK and JWKS sign and verify, safe for Cloudflare Workers: a thin
 * layer over core `effect/jose`, which does every signature, key import and
 * claim check. This package adds OIDC-discovery key resolution with a
 * pluggable cache (`JwksResolver`, `JwksStore`), PKCS#1 and one-line PEM
 * import, safe verification defaults, and `JwtError` routing keys. Signing and
 * verifying require core's `Signature` service. `Oidc` verifies an OpenID
 * Connect ID token against its issuer's discovered keys, and `IdentityToken` is
 * the contract a runtime serves workload identity tokens through.
 *
 * @packageDocumentation
 */

/** The contract a runtime serves workload identity tokens through. */
export * as IdentityToken from "./IdentityToken.js";
/** The standard claims of an OpenID Connect ID token. */
export * as IdTokenClaims from "./IdTokenClaims.js";
/** The JSON Web Key and key set schemas. */
export * as Jwk from "./Jwk.js";
/** Verification keys from an issuer's published key set. */
export * as JwksResolver from "./JwksResolver.js";
/** Where the resolver caches each issuer's key set. */
export * as JwksStore from "./JwksStore.js";
/** Sign and verify a compact JWS. */
export * as Jws from "./Jws.js";
/** Sign and verify a JWT and its registered claims. */
export * as Jwt from "./Jwt.js";
/** The one error the package fails with. */
export * as JwtError from "./JwtError.js";
/** Importers and a generator for signing and verification keys. */
export * as JwtKey from "./JwtKey.js";
/** Read and verify OpenID Connect ID tokens. */
export * as Oidc from "./Oidc.js";
