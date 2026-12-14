---
id: "0098"
title: "http: new @effected/http with ResponseBody.readLimited for size-capped body reads, HttpMetrics for outbound request metrics and HttpTracing.withoutPropagation"
kind: adopt
shows: none
applies:
  "@effected/http": ">=0.1.0"
  "@effected/github": ">=0.39.0"
  "@effected/github-actions": ">=0.45.0"
  "@effected/runtimes": ">=0.24.0"
  "@effected/jwt": ">=0.13.1"
  "@effected/npm": ">=0.40.1"
  "@effected/s3": ">=0.4.1"
detect: ["TracerPropagationEnabled", "[Cc]ontent-[Ll]ength", "maxBodyBytes|MAX_BODY_BYTES|MAX_BYTES"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-bodies-stay-small", "keen-jwks-read-capped", "plain-npm-http-shared", "plain-s3-http-shared"]
closes: [1572, 1699]
---

`@effected/http` is a new package of helpers for core's `HttpClient`, with no `node:` import and no runtime dependency beyond `effect`. The kit's `github`, `github-actions`, `runtimes`, `jwt`, `npm` and `s3` now read and meter their HTTP through it, so this entry is keyed on them: a repository already on any of them carries the package. Add it as a direct dependency before you import it.

- **`ResponseBody.readLimited(response, { maxBytes })` and `readLimitedText`** refuse a body past a byte cap: a declared `content-length` over the cap is refused before anything is read, and the stream stops once it passes the cap. `readLimitedText` fails on malformed UTF-8 instead of substituting U+FFFD. The refusals are `HttpBodyTooLargeError` (`maxBytes`, `reason` `"declared"` or `"streamed"`) and `HttpBodyDecodeError`. Replace a hand-rolled fold over `response.stream` with a byte counter, or a `content-length` check before `response.text`, with it. Core reads a response body whole and with no limit.
- **`HttpMetrics.instrument`, `instrumentWithBody`, `countRetries` and `recordRetry`** record a request count, a duration per attempt and a retry count on instruments you declare, tagged by method and status class. Replace a copied metrics wrapper around an `HttpClient`.
- **`HttpTracing.withoutPropagation(client)`** keeps a client from sending `b3` and `traceparent` headers to a third party while still recording its span locally. Replace a hand-written `HttpClient.transform` that provides `TracerPropagationEnabled` as `false`.

The kit packages' own span names, attributes and metrics are unchanged; `jwt`'s JWKS fetch adds a child span, `effected.http.ResponseBody.readLimitedText`. Check each shape against the installed `.d.ts`.
