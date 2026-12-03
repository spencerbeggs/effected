---
id: "0010"
title: "effect: Cookies is an array keyed by name, domain and path; HttpRouter apps build their own router; withRateLimiter widens its error"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["Cookies", "withRateLimiter", "toHttpEffect", "HttpRouter\\.serve", "HttpApiClient"]
---

- `Cookies.cookies` (and the `Schema.Cookies` encoding) is a `ReadonlyArray<Cookie>` in the order cookies were last set, identified by name, domain and path. Replace `cookies.cookies[name]` with `Cookies.get` or `Cookies.getValue`; `in`, `Object.hasOwn` and `Object.keys` on it now see array indices, and `Cookies.toRecord` gives names and values. Adding a cookie replaces an existing one only when name, domain and path all match: pass the same `domain` and `path` to override or expire it.
- `HttpRouter.toHttpEffect` builds its app with its own router, so sub-app routes and middleware no longer register on the outer server's router, and `HttpRouter.serve` always builds its own router (its `routerConfig` now always applies). A test that relied on routes leaking between them fails. `Layer.forkMemoMap` takes a `fresh` option.
- `HttpClient.withRateLimiter` takes `failsWith`. Omitted, the inferred error now includes both `RateLimiterError` and `HttpClientError`; pass `failsWith: "RateLimiterError"` for the old narrow type.
- `HttpApiClient` spans are named like `GET /users/:id` and record `url.template`. Provide `HttpClient.SpanNameGenerator` with `(request) => request.method` for the old names, and update span-name assertions.

Check against the installed `effect/http` and `effect/httpapi` `.d.ts`.
