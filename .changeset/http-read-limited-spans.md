---
"@effected/http": patch
---

## Bug Fixes

- **Security:** the `ResponseBody.readLimited` and `readLimitedText` spans no longer end with the response body or, on failure, with an error holding the request's `authorization` header. A failed span names only the error's tag and its reason's tag. The caller still receives the original body and error
