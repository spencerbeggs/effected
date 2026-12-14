---
"@effected/jwt": patch
---

## Refactoring

* The JWKS fetch now reads its body through `@effected/http`'s `ResponseBody` and the kit's shared outbound HTTP helpers. The `JwtError` contract is unchanged
* A malformed `content-length` header on a JWKS response is now ignored, and the streamed byte cap still applies
* The JWKS fetch records a new `effected.http.ResponseBody.readLimitedText` span beneath it
