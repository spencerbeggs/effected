# @effected/webhooks

Inbound webhook signature verification, safe for Cloudflare Workers: pure verifiers over a header lookup, the raw body, the receive time and the secret. Its regular dependencies are `@effected/crypto` (HMAC and constant-time compare) and `@effected/telemetry`, and `effect` is the only peer; no `node:` import and no framework adapter.

## Import

```ts
import { GitHub, HmacHeader, Sanity, SharedSecret, StandardWebhooks, Stripe, WebhookRequest, WebhookVerificationError, Webhooks } from "@effected/webhooks";
```

Each module is a namespace, from the root or from its own subpath (`import * as Stripe from "@effected/webhooks/Stripe"`). esbuild keeps every member of a namespace reached through the root, so import the module subpath to drop the members you do not use.

**Platform**: core `Mac.Mac` (`effect/crypto`). Every preset, `SharedSecret` included, requires it in `R`, and every `verify` fails only with `WebhookVerificationError.WebhookVerificationError` (`SharedSecret.attest` and `verifyAttested` add `AttestationContextError`); a `CryptoError` is a defect, and so is a runtime with no `crypto.subtle` on the WebCrypto layer. Provide it once at the edge: `Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))` on any WebCrypto runtime (Workers included), or `@effect/platform-node`'s `NodeCrypto.layerMac`. `Webhooks.checkFreshness` needs nothing.

**Async**: on `Mac.layerWebCrypto`, every `verify` is truly asynchronous. A test that forks a verify and then adjusts `TestClock` can race or hang; await it, or gate the clock on a latch.

## Core API

Every preset is a module with a `verify(request, options?)` → `Effect<…, WebhookVerificationError.WebhookVerificationError, Mac.Mac>`.

- **`WebhookRequest.WebhookRequest`** — plain data, so it adapts from core `effect/http`, a Workers `Request` or a test: `header(name)` → `Option<string>` (called with lower-case names; return the value as received: the presets guarantee that an empty value counts as absent, and the signature presets trim and treat whitespace-only as absent, so the adapter does neither), `body: Uint8Array` (**the exact bytes received, never a re-serialized parse**), `receivedAt: DateTime.Utc` (staleness is judged against this, never the wall clock) and `secret: Redacted<string>` (in the form the vendor shows it).
- **`GitHub.verify(request)`** — `x-hub-signature-256`: `sha256=` plus the hex HMAC-SHA256 of the body. The legacy SHA-1 header is ignored. GitHub signs no timestamp, so deduplicate on `x-github-delivery`. Succeeds with `void`.
- **`Stripe.verify(request, { tolerance? })`** — `stripe-signature`: the last valid `t` (Unix seconds) wins, any `v1` may match (a secret roll signs with both), `v0` is ignored. The `whsec_` secret is the key verbatim, never decoded. Succeeds with `Stripe.Verified { timestamp }`.
- **`StandardWebhooks.verify(request, { tolerance? })`** — the Svix scheme (Clerk and Resend send through Svix). Reads `svix-id`/`svix-timestamp`/`svix-signature`, each falling back to its `webhook-` name; the signature header is a space-separated list of `v1,<base64>`, any of which may match. The secret is `whsec_` plus strict padded base64 (the prefix is optional) and its decoded bytes are the key. **A secret that is not that dies** (a wiring mistake) instead of failing every delivery as `bad_signature`. Succeeds with `StandardWebhooks.Verified { id, timestamp }`.
- **`Sanity.verify(request, { tolerance? })`** — `sanity-webhook-signature`: `t=<unix milliseconds>,v1=<sig>`, an unpadded base64url HMAC-SHA256 over `${t}.` and the body. Succeeds with `Sanity.Verified { timestamp }`.
- **`HmacHeader.verify(request, { header, encoding, algorithm?, prefix? })`** — a generic HMAC of the body in a caller-named header, for senders whose signed bytes carry no timestamp. `encoding` is `hex` (compared case-insensitively) or `base64`; `algorithm` defaults to `SHA-256`; `prefix` is a literal such as `sha256=`. Covers Linear's bare-hex `linear-signature`.
- **`SharedSecret.verify(request, { header })`** — a secret sent verbatim in a header (Cloudflare's `cf-webhook-auth`), compared through `ConstantTime.secretsEqual`. The raw value is compared, **never trimmed**: `"  secret "` is `bad_signature`; an empty value is `missing_signature`. Succeeds with `void`.
- **`SharedSecret.attest(request, { context })`** → `Effect<string, SharedSecret.AttestationContextError, Mac.Mac>` and **`SharedSecret.verifyAttested(request, { header?, attestation, context })`** → `Effect<void, WebhookVerificationError.WebhookVerificationError | SharedSecret.AttestationContextError, Mac.Mac>` — re-verify an archived shared-secret delivery. A shared-secret vendor's "signature" is the route secret itself, so an archive must never keep that header: `attest` mints a proof to archive in its place, the lower-case hex HMAC-SHA256 of `effected-attestation.v1.<count>.<part>.<part>.` (`SharedSecret.ATTESTATION_TAG` plus the context) and the raw body, under the secret's UTF-8 bytes. `verifyAttested` uses the live `header` when given and present non-empty, and that answer is final (a wrong secret is `bad_signature` even beside a valid attestation); otherwise it checks the `attestation` header; neither present is `missing_signature`. Omit `header` to accept only the attestation. Archive it under a header name the vendor never sends, and strip that header from what arrives on the wire.
- **`SharedSecret.AttestationContextError`** — a `context` part that is empty or contains `.`: `context`, `index`, `reason` (`"empty" | "contains_separator"`), raised before any header is read.
- **`Webhooks.checkFreshness(timestamp, receivedAt, tolerance, preset?)`** — fails `stale_timestamp` unless the timestamp is within tolerance either way. `timestamp` is a `DateTime` or epoch milliseconds; a number no `DateTime` can represent is `stale_timestamp`, never a throw. For a scheme whose timestamp is not in the signed headers (Linear's `webhookTimestamp` is in the JSON body): verify with `HmacHeader` first, decode the body, then call this. `Webhooks.defaultTolerance` is five minutes, which every timestamped preset uses when `tolerance` is omitted.
- **`WebhookVerificationError.WebhookVerificationError`** — one tagged error with `reason`, `preset` (which scheme) and an optional `detail`. `WebhookVerificationError.Reason` and `.Preset` are its schemas, and `.make(preset, reason, detail?)` builds it. Route on `reason`, never on `message`: `missing_signature` (header absent or empty), `malformed` (a required companion header is absent or the wrong shape), `bad_signature` (does not parse or does not match), `stale_timestamp` (signature matches, timestamp outside tolerance). A typical mapping is 401 for `missing_signature` and `bad_signature`, 400 for the others. `detail` never carries the secret, a signature or the body.

## Rules the package enforces

- The signature is always checked **before** the timestamp, so `stale_timestamp` is only ever reported for an authentic delivery.
- Every comparison is constant-time (`Hmac.verify` and `ConstantTime` from `@effected/crypto`, over core `Mac`).
- The body is raw bytes. Verify before parsing; a parsed-then-reserialized body will not match.
- A scheme with no timestamp in the signed bytes (GitHub, `HmacHeader`) cannot reject a replay: deduplicate on the sender's delivery id.

## Usage

```ts
import { Stripe, type WebhookRequest } from "@effected/webhooks";
import { DateTime, Effect, Option, Redacted } from "effect";

const verifyStripe = (headers: Headers, body: Uint8Array, secret: string) => {
  const request: WebhookRequest.WebhookRequest = {
    header: (name) => Option.fromNullishOr(headers.get(name)),
    body,
    receivedAt: DateTime.nowUnsafe(),
    secret: Redacted.make(secret),
  };
  return Stripe.verify(request, { tolerance: "10 minutes" }).pipe(
    Effect.catchTag("WebhookVerificationError", (error) =>
      Effect.succeed(error.reason === "stale_timestamp" || error.reason === "malformed" ? 400 : 401),
    ),
  );
};
```

## Where it is used

It is the inbound counterpart to the outbound HTTP kit: an Effect service on a Worker or a Node server verifies a delivery here, then decodes the body with its own schema. The HMAC and constant-time primitives it composes live in `@effected/crypto`.

## Not included

A framework or `effect/http` middleware adapter, body parsing, replay storage or deduplication, and schemes outside the six presets (add one with `HmacHeader` or `Hmac` directly).
