---
type: Module
title: "@effected/webhooks"
description: Inbound webhook signature verification as pure functions over a header lookup, the raw body and the receive time, with presets for Standard Webhooks, GitHub, Stripe, Sanity, a generic HMAC header and a shared secret.
status: draft
x-okfit-kind: package
resource: ../../packages/webhooks
x-okfit-layer: L2
tags:
  - architecture
  - security
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-10-22T00:00:00Z
  - id: intake-vendors
    resource: https://github.com/savvy-web/build/tree/main/intake/src/vendors
    title: "Intake's vendor verifiers: svix, github, stripe, sanity, linear, cloudflare, coolify"
  - id: intake-attestation
    resource: https://github.com/savvy-web/build/blob/main/intake/src/Attestation.ts
    title: "Intake's archived attestation for shared-secret vendors"
  - id: intake-route
    resource: https://github.com/savvy-web/build/blob/main/intake/src/VendorRoute.ts
    title: "InboundRequest and the verification-failure status mapping"
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T20:04:40Z
x-okfit-integrity:
  generated:
    body: 1e0b43cea31c6d28
---

# `@effected/webhooks`

`@effected/webhooks` verifies that an inbound webhook delivery was signed by the sender it claims to come from. It lifts the signature schemes out of the `savvy-web/build` intake service, which implemented each vendor's scheme over its own `node:crypto` HMAC helpers, into one platform-free package built on [`crypto`](crypto.md).[^owner][^intake-vendors]

## Module shape

One module per preset, `GitHub`, `HmacHeader`, `Sanity`, `SharedSecret`, `StandardWebhooks` and `Stripe`, beside `WebhookRequest` (types only), `Webhooks` and `WebhookVerificationError`; each is a namespace on the root and a subpath of its own. `WebhookVerificationError` stays a module because every preset raises it. Its class, `Reason` and `Preset` are declared under `src/internal/`, which constructs the error. `AttestationContextError` lives in `SharedSecret`, the one module that raises it.

## Dependencies and IO

There is no `node:` import, so a verifier runs in a Node service or a Workers handler alike. It depends on [`crypto`](crypto.md) as a regular dependency, since that is a pure-function package with no shared-instance contract, and on [`telemetry`](telemetry.md); `peerDependencies` is `effect`. It takes no HTTP framework: the input is plain data, so it works under core `effect/http`, a Workers `Request`, or a test. Every preset's HMAC and secret comparison runs on core's `Mac.Mac` through `crypto`, so every `verify` requires `Mac.Mac` in `R`, per [the backend split](../decisions/crypto-backends.md): a consumer provides `Mac.layerWebCrypto` with `SecureRandom.layerWebCrypto`, or `NodeCrypto.layerMac`.

## What stays with the caller

Delivery identity, vendor naming, routing, payload decoding and archiving are the caller's. Intake keeps `InboundRequest`, `Vendor` and `DeliveryId`; the package mints and checks the attestation a shared-secret archive needs (see [Archive and replay](#archive-and-replay)), but which header carries it and where it is stored stay with the caller. A verifier returns the parsed parts of the signature (the message id and timestamp where the scheme carries them) and the caller decides what a delivery id is.[^intake-route]

## Input

Every preset's `verify` takes the same four things:

- a header lookup, `(name: string) => Option<string>`, which the preset calls with lower-case names and which returns the value as received; the presets, not the adapter, guarantee that an empty value counts as absent and that signature values are trimmed;
- the raw body as `Uint8Array`, the exact bytes received, never a re-serialized parse;
- the receive time as `DateTime.Utc`, which staleness is judged against, never the wall clock, so a reprocessed delivery verifies as it did on arrival;
- the secret as `Redacted<string>`.

## Presets

| Preset | Header | Signed bytes | Signature | Freshness |
| --- | --- | --- | --- | --- |
| `StandardWebhooks` | `webhook-id`/`-timestamp`/`-signature`, or the `svix-` family; the branded family is read first | `${id}.${timestamp}.` then the body | space-separated `v1,<base64>`; any `v1` may match (secret rotation); other versions ignored | ±300 s by default |
| `GitHub` | `x-hub-signature-256` | the body | `sha256=<hex>`; SHA-1 `x-hub-signature` ignored | none in the scheme |
| `Stripe` | `stripe-signature` | `${t}.` then the body | `t=<s>,v1=<hex>[,v1=…]`; last `t` wins; any `v1` may match; `v0` ignored | ±300 s by default |
| `Sanity` | `sanity-webhook-signature` | `${t}.` then the body | `t=<ms>,v1=<base64url>`; exactly one `v1` | ±300 s by default, `t` in milliseconds |
| `HmacHeader` | caller-named | the body | hex or base64, with an optional caller-named prefix | none; see `checkFreshness` |
| `SharedSecret` | caller-named | n/a | the header value is the secret itself | none |

Secret handling follows the vendor exactly, because getting it wrong produces a valid-looking signature that never matches. Standard Webhooks strips an optional `whsec_` prefix and base64-decodes the rest into key bytes. Stripe uses its `whsec_` secret as the literal key string, undecoded. GitHub, Sanity and `HmacHeader` use the secret's UTF-8 bytes.

Linear signs with a bare hex HMAC over the body, which `HmacHeader` covers, but carries its timestamp inside the JSON body (`webhookTimestamp`, milliseconds). So `Webhooks.checkFreshness(timestamp, receivedAt, tolerance)` is exported on its own, and the caller applies it after decoding the body. It takes the timestamp as a `DateTime` or as epoch milliseconds, and a number no `DateTime` can represent is `stale_timestamp`, never a throw.

`SharedSecret` compares with `ConstantTime.secretsEqual`, so the secret's length does not leak; it covers Cloudflare's `cf-webhook-auth` and a path secret delivered as a header. It compares the header value exactly as the lookup returns it, untrimmed, because trimming would loosen a secret comparison; only an empty value is absent. A lookup over a fetch `Request` already sees values the `Headers` class trimmed, so padding never reaches the comparison there. An empty secret on any HMAC preset is refused by core `Mac` as `InvalidKey`, which the preset turns into a defect. Like every preset it requires `Mac.Mac` in `R` (the blinding key comes from `Mac.generateKey`), and a `CryptoError` is a defect.

`HmacHeader` verifies with `crypto`'s `Hmac.verify`, which decodes the signature and compares bytes, so any spelling that decodes to the right MAC is accepted: hex in either case, and padded base64 that is not the canonical spelling. Core's base64 decoder requires padding, so unpadded base64 does not decode and is `bad_signature`. `GitHub`, `Stripe`, `Sanity` and `StandardWebhooks` compare their encoded signature strings.

## Archive and replay

A consumer that archives raw deliveries and re-verifies them on replay keeps each HMAC vendor's signature header in the archive. A shared-secret vendor's header is the route secret itself, so it must never be archived, and an archived delivery without it cannot be re-verified. Intake solved this by minting its own proof on arrival, and the package lifts it onto the `SharedSecret` preset so any archive-and-replay consumer gets domain separation and a constant-time check without rolling its own.[^intake-attestation]

- `SharedSecret.attest(request, { context })` returns the lower-case hex HMAC-SHA256, under the route secret's UTF-8 bytes, of a domain-separated prefix followed by the raw body. The caller mints it only after the live secret verified and archives it under a header name the vendor never sends, stripping that header from what arrives on the wire.
- `SharedSecret.verifyAttested(request, { header?, attestation, context })` runs two steps. When `header` is given and the delivery carries it non-empty, the live secret is compared raw, as `SharedSecret.verify` compares it, and that answer is final (a wrong secret beside a valid attestation is `bad_signature`; a whitespace-only value is a wrong secret). Otherwise the `attestation` header, trimmed, is checked with `crypto`'s `Hmac.verify`, which decodes the hex and compares bytes with `Mac.verify` in constant time. Neither present is `missing_signature`. So one call verifies a delivery live and on replay, as intake's own shared-secret verifier does.

The prefix is a versioned constant, `SharedSecret.ATTESTATION_TAG` = `effected-attestation.v1`, followed by the context part count and each part, every element followed by `.`: `effected-attestation.v1.2.coolify.production.` for `["coolify", "production"]`, `effected-attestation.v1.0.` for an empty context. The tag keeps an attestation from doubling as any vendor's HMAC of the body under a reused secret; the context binds it to its route; the count makes the prefix self-delimiting. Intake's `intake-attestation.v1.<vendor>.<environment>.` needs no count because it always has two parts, but a variable-length context without one is ambiguous: `["a"]` over the body `b.x` and `["a", "b"]` over `x` would sign the same bytes. A context part that is empty or contains `.` fails with `AttestationContextError` (the offending `index`, and `reason` `empty` or `contains_separator`) before any header is read. It is typed rather than a defect because a context is usually built from routing, so a caller can answer it. Changing the format means a new version in the tag, never an edit to `v1`.

## Ordering

The signature is checked before the timestamp, in every preset. A stale delivery with a bad signature reports `bad_signature`, so an attacker learns nothing about the tolerance window from an unsigned probe.

## Errors

`WebhookVerificationError.WebhookVerificationError` carries `reason` `missing_signature`, `malformed`, `bad_signature` or `stale_timestamp`, plus the preset name. A signature header that is present but off its grammar (a Stripe header with no `v1`, a GitHub value that is not `sha256=` and 64 lower-case hex digits) is `bad_signature`, as intake and the vendor libraries treat it; `malformed` is for an absent or ill-shaped auxiliary header, such as a Standard Webhooks timestamp that is not `^\d{1,15}$`. A core `CryptoError` from `Hmac.sign`, `Hmac.verify` or `ConstantTime.secretsEqual` can only mean a refused key or a misbehaving `Mac` layer, so it is a defect too (and a runtime with no `crypto.subtle` on the WebCrypto layer dies outright), and every preset's `verify` has that error alone as its `E`. `SharedSecret.attest` and `SharedSecret.verifyAttested` add `AttestationContextError` for an unencodable context. The audience is calling code: intake maps `missing_signature` and `bad_signature` to 401 and `malformed` and `stale_timestamp` to 400. A malformed *secret* (a `whsec_` value that is not base64) is a wiring mistake, not an attacker's input, so it is a defect at verify time rather than a typed failure.

## Observability

One named span per preset `verify`, annotated with the preset and the outcome (`valid`, or the failure reason: the metric's values); never the secret, the signature or the body. `SharedSecret.attest` and `SharedSecret.verifyAttested` have their own spans, and `verifyAttested` also records which step decided (`effected.webhooks.verified_by`: `secret` or `attestation`). Keys come from the `Attr` registry. One metric, `effected.webhooks.verify.outcomes`, counts verifications by `outcome`: `valid`, a `WebhookVerificationError` reason, or `other`.

## Testing

Pure functions over one service, so the suite needs one layer: `MacLive` in `__test__/helpers.ts`, `Mac.layerWebCrypto` with `SecureRandom.layerWebCrypto`. On that layer every `verify` is truly asynchronous, so a test that forks one and then adjusts `TestClock` needs a latch. Vectors are lifted from intake's suite, which signs with `node:crypto` and cross-checks against the vendors' own libraries (`svix` `Webhook.sign`, `stripe` `constructEvent`); those two libraries become devDependencies here so the cross-check survives the move. Every preset is mutation-tested: each part of the signed string wrong in exactly one way must fail.

## Consumers

`savvy-web/build` intake, for every vendor it receives from, and for its shared-secret archive-and-replay path.

[^owner]: conversation with the repository owner
[^intake-vendors]: <https://github.com/savvy-web/build/tree/main/intake/src/vendors>
[^intake-route]: <https://github.com/savvy-web/build/blob/main/intake/src/VendorRoute.ts>
[^intake-attestation]: <https://github.com/savvy-web/build/blob/main/intake/src/Attestation.ts>
