---
id: "0057"
title: "sbom: SigstoreSigner needs an HttpClient, and its signer and witnesses options are gone"
kind: breaking
shows: typed
applies:
  "@effected/sbom": ">=0.26.0"
detect: ["SigstoreSigner", "SigningError", "@sigstore/(sign|bundle)", "witnesses[[:space:]]*:"]
exclude: ["*.md"]
changesets: ["sbom-native-sigstore-signing"]
---

- `SigstoreSigner.layer` and `SigstoreSigner.layerWith(options)` now require an `HttpClient` beside `IdentityToken`. The compiler reports the open requirement where the layer is provided. Provide the client your program already uses (`FetchHttpClient.layer`, or the one a GitHub Action's runtime layer supplies). Do not provide one wrapped in `HttpClient.followRedirects`: the signer refuses a redirect, and a following client would send the identity token across it.
- The `signer` and `witnesses` options are removed. Replace `witnesses: []` with `transparencyLog: false`. A test that injected a signer provides an `HttpClient` that answers as Fulcio and Rekor do, or uses `SigstoreSigner.layerTest`. A custom witness, such as a timestamp authority, has no replacement. Check the options against the installed `.d.ts`: `fulcioBaseUrl`, `rekorBaseUrl`, `transparencyLog`, `timeout`.
- The package no longer installs `@sigstore/sign` or `@sigstore/bundle`. If your code imports either without declaring it, declare it.
- The next points raise no compiler error; only a test shows them.
- `SigningError.cause` is no longer the Sigstore library's error. Code that reads `cause.code` gets `undefined`. Match on `SigningError.kind`; treat what is under `cause` as text to read.
- `kind` names the step that was running. A token that is not a JWT, or has no subject, fails with `certificate`, not `identity`.
- `sign` fails after 60 seconds by default, with a timeout as the cause. Set `timeout` if your job needs longer.
- `sign` also fails where it used to return a bundle: when the log entry carries no inclusion proof, and when the certificate is not for the key the signer generated.
- A lost connection, a 5xx, a 408 and a 429 are retried twice. A test that counts requests to a failing endpoint sees three.
- Check, if you sign behind a proxy: the signer makes its requests through the `HttpClient` you provide and reads no proxy environment variable itself. Configure the proxy on that client.
- The bundle itself is unchanged.
