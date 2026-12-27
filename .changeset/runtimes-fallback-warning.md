---
"@effected/runtimes": patch
---

## Bug Fixes

- The warning logged when the live release feed is unavailable is now a plain string that names the runtime (`Live bun release feed unavailable; falling back to the bundled snapshot`), with the failure in the log entry's cause and the runtime in the `effected.runtimes.runtime` annotation. A custom logger that read `runtime` or `cause` from the message object must read those instead
- `NetworkError` and `ResponseParseError` now have a message, which was empty before. It names the URL without its userinfo, query or fragment, and the HTTP status when there is one
- `AuthenticationError`, `RateLimitError`, `NoMatchingVersionError`, `UnresolvableDefaultError`, `FreshnessError` and `InvalidScheduleDateError` now have a message too. Each is built from the error's own fields and holds no token, header or response text
- `ChecksumFetchError` and `ChecksumFileError` now show the checksum URL without its userinfo, query or fragment, so a token in a mirror URL is not printed. The `url` field still holds the URL as given
