---
id: "0007"
title: "effect: new 4.2.2 surfaces worth adopting"
kind: adopt
shows: none
applies:
  "effect": ">=4.2.2"
---

Replace a hand-rolled pattern with one of these where it fits. Each is additive; check the installed `effect` `.d.ts` for the exact shape. Issue numbers are Effect-TS/effect.

- `effect/encoding` has `Crc32` and `Crc32c` (#11793) and `Fnv1a` (#12127): checksums and hashes for detecting change, never for security. `Xml.parse` reads a whole document (#12132). `Jsonc` takes `allowTrailingComma` (#12095) and `Csv` takes `escape` (#11755).
- `effect/testing` has `Assert` (#11925) and `Spy` (#11923).
- `McpServer.runStdio` is an effect that completes when a stdio session ends and fails when stdout does (#12145). A server on `McpStdio.launch` does not need it.
- `HttpClientRequest.bodyJson` takes a `contentType` (#12197).
- `OtlpTracer.makeWith`, `OtlpLogger.format` and `OtlpMetrics.snapshot` build and encode exports without their layers (#12136).
- `Kdf.withPepper` (#12143) and `SecureRandom.randomHexUnsafe` (#12138) in `effect/crypto`.
- `LanguageModel.layerProviderTransformer`, experimental, wraps every provider request (#11845).
