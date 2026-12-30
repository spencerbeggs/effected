---
id: "0221"
title: "s3: the error classes and their tags end in Error, so S3NotFound is S3NotFoundError"
kind: breaking
shows: behavioural
applies:
  "@effected/s3": ">=0.6.0"
detect: ["(^|[^A-Za-z0-9_]|[\\\\]b)S3(NotFound|NotModified|PreconditionFailed|ConditionalConflict|RequestFailed|MalformedResponse|InvalidRequest)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The `_tag` of seven `@effected/s3` errors gained the suffix `Error`, and each class is named as its tag:

| Old `_tag` | New `_tag` |
| --- | --- |
| `S3NotFound` | `S3NotFoundError` |
| `S3NotModified` | `S3NotModifiedError` |
| `S3PreconditionFailed` | `S3PreconditionFailedError` |
| `S3ConditionalConflict` | `S3ConditionalConflictError` |
| `S3RequestFailed` | `S3RequestFailedError` |
| `S3MalformedResponse` | `S3MalformedResponseError` |
| `S3InvalidRequest` | `S3InvalidRequestError` |

- `S3TransportError` keeps its tag. Error messages are unchanged.
- A stale tag is not always a compile error. A `catchTags` key or a `_tag` comparison on a value typed `unknown`, a tag inside a regular expression, or a tag matched in a test's expected text compiles and never matches again.
- Read every hit and replace the old name, in strings, object keys and regular expressions as well as in code. Leave a name of your own that only happens to be spelled this way.
