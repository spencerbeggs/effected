---
id: "0072"
title: "crypto: one namespace per module, Hash is MessageDigest and Fingerprint.of is Fingerprint.fromUnknown"
kind: breaking
shows: typed
applies:
  "@effected/crypto": ">=0.13.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(FingerprintDecideInput|FingerprintError|DriftApply|DriftDetected|DriftUnchanged|Hash|HashAlgorithm|HashEncoding|HashStringEncoding|HashInput|HashMessage|HashDigestOptions|HashDigestBytesOptions|HashDigestStringOptions|HmacAlgorithm|HmacEncoding|HmacStringEncoding|HmacKey|HmacMessage|HmacInput|HmacSignOptions|HmacSignBytesOptions|HmacSignStringOptions|HmacVerifyOptions|HmacVerifyBytesOptions|HmacVerifyStringOptions|SecretInput|SigV4Canonical|SigV4Credentials|SigV4Request|SigV4Signed|SigV4EncodingError|SigV4PathError|StableJsonError)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\"']@effected/crypto[\"']", "^[[:space:]]*(type[[:space:]]+)?(FingerprintDecideInput|FingerprintError|DriftApply|DriftDetected|DriftUnchanged|HashStringEncoding|HashDigestOptions|HashDigestBytesOptions|HashDigestStringOptions|HmacStringEncoding|HmacSignOptions|HmacSignBytesOptions|HmacSignStringOptions|HmacVerifyOptions|HmacVerifyBytesOptions|HmacVerifyStringOptions|SigV4Canonical|SigV4Credentials|SigV4Request|SigV4Signed|SigV4EncodingError|SigV4PathError|StableJsonError)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/crypto[\"'].*)?$", "(^|[^A-Za-z0-9_.])(Hash[.]digest|Fingerprint[.]of|StableJson[.]maxDepth|StableJson[.]encode)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(DriftApply|DriftUnchanged|DriftDetected)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `@effected/crypto` now exports nine namespaces in place of a flat list: `ConstantTime`, `DriftDecision`, `Fingerprint`, `Hmac`, `HttpRedaction`, `MessageDigest`, `Sha256Hex`, `SigV4` and `StableJson`. Each is also a subpath, such as `import * as Hmac from "@effected/crypto/Hmac"`. The root exports the same nine names. Check them against the installed `.d.ts`.
- These calls keep their spelling: `Hmac.sign` and `.verify`, `ConstantTime.equal` and `.secretsEqual`, `SigV4.sign`, `.canonicalize`, `.signingKey`, `.encodePath` and its two payload constants, `Fingerprint.decide` and `.canonicalizeResult`, and every `HttpRedaction` function.
- `StableJson.encode` is `StableJson.encodeResult`. It takes the same value and returns the same `Result`.
- `Hash` is `MessageDigest`, so that it no longer shares a name with Effect's own `Hash`. In a file that imports both, rename only the one from `@effected/crypto`.
- The three cases of a drift decision are `DriftDecision.Apply`, `DriftDecision.Unchanged` and `DriftDecision.Detected`: they drop the `Drift` prefix. Their `_tag` values stay `Apply`, `Unchanged` and `Drift`, so a match on `_tag` and a stored decision need no change. A logged or inspected instance and a snapshot that holds one show the new class name (`Detected {...}`): update such snapshots.
- `Sha256Hex` and `DriftDecision` are namespaces now, each with a schema of its own name. Write both parts wherever the schema or its type is meant: `digest: Sha256Hex.Sha256Hex`, `Schema.Struct({ digest: Sha256Hex.Sha256Hex })`, `Sha256Hex.Sha256Hex.make(hex)`. No pattern can find these uses, because the import keeps its spelling. The typecheck reports each one.
- No pattern finds these names alone on a line of a multi-line import, because other packages use them too: `Hash`, `HashAlgorithm`, `HashEncoding`, `HashInput`, `HashMessage`, `HmacAlgorithm`, `HmacEncoding`, `HmacInput`, `HmacKey`, `HmacMessage` and `SecretInput`. Nor does one find an old name read through a namespace import of the root or a dynamic `import("@effected/crypto")`: after `import * as Crypto from "@effected/crypto"`, the old `Crypto.HmacKey` is `Crypto.Hmac.Key`, and `Crypto.Fingerprint.of(value)` is `Crypto.Fingerprint.fromUnknown(value)`. Nor does one find a line of an import of several lines that holds several names, such as `HmacSignOptions, HmacVerifyOptions,` or `Hmac, HashDigestOptions } from "@effected/crypto";`. The typecheck reports them all.
- `SigV4.sign`'s request type is `SigV4.Request`. Do not import it as a bare `Request` in a file that uses the DOM's own.
- Each error's fields, message and `_tag` are unchanged, so `Effect.catchTag("SigV4PathError", ...)` stays as it is. The span `effected.crypto.Fingerprint.of` keeps its name, and the defect for an unknown digest algorithm still begins with `Hash.digest`.
- Where another entry names one of the old types or errors, write the new name.
- A test that replaces one member with `vi.spyOn(Hmac, "verify")` no longer works on a module. Use `vi.mock("@effected/crypto/Hmac", { spy: true })`, which spies on the copy that a caller importing that subpath sees.
- Under esbuild, import the module subpath to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `Fingerprint.of` | `Fingerprint.fromUnknown` |
| `FingerprintDecideInput` | `Fingerprint.DecideInput` |
| `FingerprintError` | `Fingerprint.FingerprintError` |
| `DriftDecision` (the schema and its type) | `DriftDecision.DriftDecision` |
| `DriftApply`, `DriftDetected`, `DriftUnchanged` | `DriftDecision.Apply`, `DriftDecision.Detected`, `DriftDecision.Unchanged` |
| `Hash.digest` | `MessageDigest.digest` |
| `HashAlgorithm`, `HashEncoding`, `HashStringEncoding`, `HashInput`, `HashMessage` | `MessageDigest.Algorithm`, `.Encoding`, `.StringEncoding`, `.Input`, `.Message` |
| `HashDigestOptions`, `HashDigestBytesOptions`, `HashDigestStringOptions` | `MessageDigest.Options`, `.BytesOptions`, `.StringOptions` |
| `HmacAlgorithm`, `HmacEncoding`, `HmacStringEncoding`, `HmacKey`, `HmacMessage`, `HmacInput` | `Hmac.Algorithm`, `.Encoding`, `.StringEncoding`, `.Key`, `.Message`, `.Input` |
| `HmacSignOptions`, `HmacSignBytesOptions`, `HmacSignStringOptions` | `Hmac.SignOptions`, `.SignBytesOptions`, `.SignStringOptions` |
| `HmacVerifyOptions`, `HmacVerifyBytesOptions`, `HmacVerifyStringOptions` | `Hmac.VerifyOptions`, `.VerifyBytesOptions`, `.VerifyStringOptions` |
| `SecretInput` | `ConstantTime.SecretInput` |
| `Sha256Hex` (the schema and its type) | `Sha256Hex.Sha256Hex` |
| `SigV4Canonical`, `SigV4Credentials`, `SigV4Request`, `SigV4Signed` | `SigV4.Canonical`, `.Credentials`, `.Request`, `.Signed` |
| `SigV4EncodingError`, `SigV4PathError` | `SigV4.SigV4EncodingError`, `SigV4.SigV4PathError` |
| `StableJson.encode` | `StableJson.encodeResult` |
| `StableJson.maxDepth` | `StableJson.MAX_DEPTH` |
| `StableJsonError` | `StableJson.StableJsonError` |
