---
"@effected/sbom": minor
---

## Breaking Changes

### `SigstoreSigner` signs through your `HttpClient`

The signer is now the package's own code over WebCrypto and Effect's `HttpClient`, in place of `@sigstore/sign` and `@sigstore/bundle`.

`SigstoreSigner.layer` and `SigstoreSigner.layerWith(options)` require `IdentityToken | HttpClient`; they required `IdentityToken` alone. Provide any `HttpClient`; in a GitHub Action the runtime's client serves it.

```ts
import * as IdentityToken from "@effected/jwt/IdentityToken";
import { SigstoreSigner } from "@effected/sbom";
import { Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";

const signing = SigstoreSigner.layer.pipe(
  Layer.provide(IdentityToken.layerStatic(Redacted.make(process.env.OIDC_TOKEN ?? ""))),
  Layer.provide(FetchHttpClient.layer),
);
```

### Options

* `SigstoreSignerOptions.signer` is removed with no replacement. A test provides an `HttpClient` that answers as Fulcio and Rekor do.
* `SigstoreSignerOptions.witnesses` is removed. Replace `witnesses: []` with `transparencyLog: false`. A custom witness, such as a timestamp authority, has no replacement.

### Failures

* `SigningError.cause` is a tagged failure holding a sentence, or Effect's `TimeoutError`, in place of `@sigstore/sign`'s error, so code that reads `cause.code` must match on `SigningError.kind`. The tags under `cause` are for reading, not matching.
* `SigningError.kind` names the step that was running: a token that is not a JWT, or has no subject, fails with `certificate` where it failed with `identity`.
* `sign` fails after 60 seconds by default, with `TimeoutError` as the cause. Set `timeout` to change the limit.
* A Rekor entry without an inclusion proof fails with `transparencyLog`.
* A certificate that does not hold the generated key, or is larger than 16 KiB, fails with `certificate`.

### Network behavior

* A redirect from Fulcio or Rekor is refused. Do not provide a client wrapped in `HttpClient.followRedirects`, which would send the identity token wherever an answer names.
* The signer no longer reads the `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` variables itself. Behind a proxy, provide an `HttpClient` that uses it.
* The `User-Agent` is the runtime's default.

### Dependencies

`@sigstore/sign` and `@sigstore/bundle` are no longer installed with the package. If you import either without declaring it, add it to your own dependencies.

## Features

* New `SigstoreSignerOptions`: `fulcioBaseUrl` and `rekorBaseUrl` (trailing slashes are ignored), `transparencyLog` (default `true`) and `timeout` (default 60 seconds, retries included)
* A lost connection, a 5xx, a 408 and a 429 are retried twice
* New metrics `effected.sbom.http.requests`, `effected.sbom.http.duration` and `effected.sbom.http.retries`. No HTTP client span is opened and no trace context is sent
* A refusal's code and message appear in the failure, unless the message repeats the identity token (or a whole segment of it) or the signed payload as text, base64, base64url or hex
* The package's main entry reaches no Node module, and signs on any runtime with WebCrypto and an `HttpClient`
* The bundle JSON is unchanged
