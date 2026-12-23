---
id: "0006"
title: "effect: 4.2.2 fixes that can change what a test sees"
kind: behaviour
shows: behavioural
applies:
  "effect": ">=4.2.2"
detect: ["retryTransient", "\\{[0-9]+\\.\\.[0-9]+\\}", "ConfigProvider\\.fromEnv", "for \\((const|let) [a-z]+ in ", "Schema\\.Record\\(", "DateTime\\.(add|subtract)\\(", "Jwks?\\.(importPublic|importSpki|resolve)", "Locator\\.text\\(", "(^|[^A-Za-z.])Iterable\\."]
exclude: ["*.md"]
---

Each fixes a bug a test may have pinned. Run the suite after the upgrade, and read a newly failing assertion against this list before you change code. Issue numbers are Effect-TS/effect.

Confirmed by running both versions:

- `HttpClient.retryTransient({ times })` counts responses and errors together. Two retries sent six requests when they alternated, and now send three (#11999).
- `Glob`, `FileSystem.glob` and `PathFilter` patterns expand numeric ranges: `a{1..3}.txt` matches `a2.txt` and no longer the literal name (#12092).
- `ConfigProvider.fromEnv` finds a struct, record or array below a path segment that holds `_`, such as `"MY_APP"` (#12203). A default that hid the miss is no longer used.
- `for...in` over a `Data.Class` or `Schema.Class` instance lists its fields only, not `pipe` or `toString` (#12173).
- `Formatter.format(-0)` is `-0` (#11948).
- `Schema.Record` refuses keys that name one property twice, such as `1` and `"1"` (#11767).
- Every `Iterable` function closes its source when the consumer stops early, so a generator's `finally` runs (#12158).

From the changelog; check them where you use them:

- `DateTime.add` and `DateTime.subtract` no longer lose days near a month end when months or years are combined with other units (#12204).
- Concurrent `Effect.all` and `Effect.forEach` skip work not yet started when a sibling fails during startup, and wait for interrupted fibers to clean up (#12054).
- `Jwk.importPublic`, `Jwk.importSpki` and `Jwks.resolve` fail with `CryptoFailed` instead of `InvalidKey` when the crypto backend does not support the key (#11832).
- `Locator.text` in `effect/ui` tests matches the whole trimmed text. Pass `{ exact: false }` for a substring, and review assertions that something is absent: they can now pass wrongly (#12118).
- OTLP exception events and log records carry `effect.error.reason` (#12199), and a collector's partial success is logged as a warning (#12144).
