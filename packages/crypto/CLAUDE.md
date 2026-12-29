# CLAUDE.md — @effected/crypto

HMAC, message digests (`MessageDigest`, the digest counterpart to `Hmac.sign`, sharing its message joiner and output encoder in `src/internal/`), constant-time comparison and AWS SigV4 request signing over core `effect/crypto` services, safe for Cloudflare Workers, plus `HttpRedaction` (credential-free copies of core `HttpClientError`, request and response values: the one scrub every HTTP-speaking kit package calls where it keeps a cause; pure, no `Effect`, and it must stay dependency-free so `npm`, `runtimes`, `jwt` and `github-actions` can all depend on it), `Fingerprint`: stable SHA-256 fingerprints of JSON-shaped values and the three-way `DriftDecision.DriftDecision`, `Sha256Hex.Sha256Hex`: the pure schema of a SHA-256 digest as hex, which decodes either case to lower case and is composed only of core checks and `SchemaTransformation.toLowerCase()`, and `StableJson`: one canonical JSON text per JSON value, for an identity or a cache key. Both share one walk (`src/internal/canonical.ts`) under two rule sets: `Fingerprint`'s follows `JSON.stringify` where faithful (a `Date` as ISO, an `undefined` array element as `null`), and `StableJson`'s refuses both and caps nesting at 256, so two values never share a text. Neither is `@effected/jsonc`'s RFC 8785 one: both drop `undefined` members where RFC 8785 refuses them.

**Design doc:** `@../../okf/modules/crypto.md` — load before changing behavior; it is the contract this package implements. Backends: `okf/decisions/crypto-backends.md`. Known edge: `okf/limitations/constant-time-compare.md`.

## Dependencies and IO

`effect` is the only peer. **The one runtime dependency is `@effected/telemetry` (which itself depends only on `effect`), and there is no `node:` import anywhere under `src/`.** Every HMAC goes through core `Mac.Mac` (`effect/crypto`), required in `R` — `Hmac`, `ConstantTime.secretsEqual` (blinds with `Mac.generateKey(Mac.hmacSha256)` + `sign`, checks with `Mac.verify`) and SigV4's key derivation; never `crypto.subtle` directly. Every digest of a payload goes through core `Digest.Digest`, required in `R` — never `subtle.digest`. Byte comparison is core `Mac.timingSafeEqual` or `Mac.verify`; never hand-roll the loop. The error channel is core's `CryptoError` (`effect/crypto`); this package defines no crypto error of its own, and does not re-export core's. On the WebCrypto layers a runtime with no `crypto.subtle` **dies** rather than failing. WebCrypto calls are truly asynchronous; say so in the `@remarks` of anything that awaits one on `Mac.layerWebCrypto`. Hex and base64 are core `effect/encoding`; never hand-roll them. Tests provide `Mac.layerWebCrypto` with `SecureRandom.layerWebCrypto` (and may cross-check on `NodeCrypto.layerMac`); tests may use `node:crypto`, `src/` may not.

## Rules

- Key material is `Redacted` or raw bytes; read a `Redacted` only where its bytes are handed to `Mac`. Never annotate a key, secret or signature on a span.
- Time is caller-supplied, never `Date.now()`.
- Each module is a namespace of plain functions, types and errors (`import * as Hmac from "@effected/crypto/Hmac"`), never grouped into a class or an object. Engines sit in `src/internal/`, an error lives in the module that raises it, and `index.ts` holds only the `export * as` lines. The digest module is `MessageDigest`, not `Hash`, because core's `effect/Hash` is structural hashing.
- The span `effected.crypto.Fingerprint.of` (on `Fingerprint.fromUnknown`) and the defect text `Hash.digest: unsupported algorithm` are fixed strings, and each differs from the name of its module or function. Leave both as they are.

```bash
pnpm vitest run packages/crypto        # from the repo root
pnpm build --filter @effected/crypto
```

Tests live in `__test__/`, use `@effect/vitest` with `assert.*` (never `expect`).
