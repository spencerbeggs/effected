---
"@effected/ai-plugins": patch
---

## Documentation

* The `upgrade` skill's ledger records this release's changes a consumer must find or act on: `ToolEntry` and `ProvisionedFile` gaining a required `verified`, a `provisionFile` or `provisionArchive` hit under a `sha256` counting only when the entry's integrity record holds that digest, `provisionArchive`'s `format: "tar"` extracting with `tar xf`, and `effected action build` warning `BUNDLE_CONTROL_BYTES`. It also offers `RuntimeChecksum.sha256` with `RuntimeDistribution.checksum`, and `ToolInstaller.integrityRecordName`.
