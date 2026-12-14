---
id: "0091"
title: "runtimes: RuntimeChecksum.sha256 answers Option<Sha256Hex>, accepts any digest case, and takes per-call timeout and retries"
kind: breaking
shows: typed
applies:
  "@effected/runtimes": ">=0.24.0"
detect: ["RuntimeChecksum\\.sha256", "ChecksumFetchError", "ChecksumFileError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["wise-sums-take-time"]
closes: [1700, 1706]
---

`RuntimeChecksum.sha256` from `@effected/runtimes/checksum` changes in four ways.

- **It answers `Option<Sha256Hex>` instead of `Option<string>`.** A `Sha256Hex` is a branded string, so code that reads the value as a `string` still compiles. What stops compiling is the other direction: a stub or a wrapper typed to answer what `sha256` answers but built from a plain `string`, or a variable declared `Option<string>` that is later handed to something wanting a `Sha256Hex`. Annotate it `Option<Sha256Hex>` (the type from `@effected/crypto`) or leave it inferred, and brand a hand-made digest with `Sha256Hex.make`.
- **A checksum file with upper-case or mixed-case hex now succeeds** and answers the lower-case digest. It used to fail `ChecksumFileError` with reason `malformed`. A test that expects that failure must change. A file that is not valid UTF-8 now fails `malformed` with no line number.
- **It takes an optional second argument, `RuntimeChecksumOptions`** (`timeout` and `retries`), each defaulting to its static on `RuntimeChecksum`. An invalid bound is a defect. Where code wrapped the call in its own timeout only to bound it below the old worst case, pass `timeout` and `retries` instead.
- **The `ChecksumFetchError` timeout message no longer names a fixed 10 s.** Match on `reason` (`timeout`), never on the message text.

Probed on 0.23.0 and the new release against a checksum file holding upper-case hex: `ChecksumFileError` `malformed` before, `Option.some` of the lower-case digest now. Check each shape against the installed `.d.ts`.
