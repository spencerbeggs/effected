---
id: "0070"
title: "http: one namespace per module, the body errors are ResponseBody's and HttpInstruments is HttpMetrics.Instruments"
kind: breaking
shows: typed
applies:
  "@effected/http": ">=0.2.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(HttpBodyTooLargeError|HttpBodyDecodeError|ResponseBodyReadOptions|HttpInstruments|HttpMethodTag|HttpStatusClass|HttpAttemptStatus)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\"']@effected/http[\"']", "^[[:space:]]*(type[[:space:]]+)?(HttpBodyTooLargeError|HttpBodyDecodeError|ResponseBodyReadOptions|HttpInstruments|HttpMethodTag|HttpStatusClass|HttpAttemptStatus)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/http[\"'].*)?$"]
exclude: ["*.md"]
---

- `@effected/http` now exports three namespaces in place of a flat list: `HttpMetrics`, `HttpTracing` and `ResponseBody`. Each is also a subpath, such as `import * as ResponseBody from "@effected/http/ResponseBody"`. The root exports the same three names. Check them against the installed `.d.ts`.
- Calls such as `ResponseBody.readLimited(response, { maxBytes })`, `HttpMetrics.instrument(client, instruments)` and `HttpTracing.withoutPropagation(client)` keep their spelling. None of the three is a class any more, so code that uses one as a type does not compile.
- The two error classes and the types are members of a namespace, per the table below. Their fields, their messages and each `_tag` are unchanged, so `Effect.catchTag("HttpBodyTooLargeError", ...)` stays as it is.
- Where another entry names one of the old types or errors, write the new name.
- No pattern finds a flat name read through a namespace import of the root or a dynamic `import("@effected/http")`. After `import * as Http from "@effected/http"`, the old `Http.HttpBodyTooLargeError` is `Http.ResponseBody.HttpBodyTooLargeError`. Nor does one find a line of an import of several lines that holds several names, such as `HttpBodyTooLargeError, HttpBodyDecodeError,` or `ResponseBody, HttpInstruments } from "@effected/http";`. The typecheck reports them all.
- Under esbuild, import the module subpath to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `HttpBodyTooLargeError` | `ResponseBody.HttpBodyTooLargeError` |
| `HttpBodyDecodeError` | `ResponseBody.HttpBodyDecodeError` |
| `ResponseBodyReadOptions` | `ResponseBody.Options` |
| `HttpInstruments` | `HttpMetrics.Instruments` |
| `HttpMethodTag` | `HttpMetrics.MethodTag` |
| `HttpStatusClass` | `HttpMetrics.StatusClass` |
| `HttpAttemptStatus` | `HttpMetrics.AttemptStatus` |
