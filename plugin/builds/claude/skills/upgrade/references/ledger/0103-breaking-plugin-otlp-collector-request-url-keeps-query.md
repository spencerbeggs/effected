---
id: "0103"
title: "plugin: OtlpCollector's requests[].url is the target as received, query string included; filter on the new path field"
kind: breaking
shows: behavioural
applies:
  "@effected/plugin": ">=0.12.0"
detect: ["OtlpCollector", "\\.url\\.(endsWith|startsWith|includes)\\(\"/v1/"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-otlp-tests-see-more"]
closes: [1691]
---

In `@effected/plugin/testing`, each entry of an `OtlpCollector`'s `requests` used to carry `url` with its query string stripped. `url` is now the request target exactly as received, a path plus any query string, and a new `path` field carries the path alone. The type of `url` is still `string`, so the compiler finds nothing; a test that compares or filters on `url` changes only when a request carries a query string. An OTLP exporter sends none, so most tests see no difference.

Check each match:

- **A test that filters or compares requests by `url`** (`request.url.endsWith("/v1/traces")`, an equality against `"/v1/logs"`): switch it to `path`.
- **A test that asserts the query string was dropped** now fails: read `path` for the path, or assert on `url` as received.

Check the shape against the installed `.d.ts`.
