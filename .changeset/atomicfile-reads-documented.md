---
"@effected/files": patch
---

## Documentation

- `AtomicFile.linkLeads` says it reports which side of the root a link leads to, not where, and points at `resolved` (or `wouldResolve`) on the `Refused` answer of `checkReadable` and `checkConfined` for the real path.
- `AtomicFile.readBytes` says it reads through the handle's `readAlloc`, up to `maxBytes + 1` bytes, where `readPrefix` reads through `read` and never asks past the cap, so a test that counts bytes wraps the method the call under test uses.
