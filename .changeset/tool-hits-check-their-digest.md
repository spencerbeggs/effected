---
"@effected/github-actions": minor
---

## Breaking Changes

### A `provision*` hit under a `sha256` needs a record of that digest

`ToolInstaller.provisionFile` and `provisionArchive` used to answer a cache hit without looking at the call's `sha256`, so an entry another call installed with no digest, or with a different one, answered a call that gave one. Now an install that verified a `sha256` records it in `.effected-integrity.json` at the entry's root. This is the same file and shape that `PackageManagerInstaller` writes, so an entry has one record whichever installer wrote it, and a record an earlier release wrote still reads. A call with a `sha256` counts a hit only when that record holds the digest. Any other entry is downloaded again, checked and installed over through the usual stage-then-swap, and a download that fails its check leaves the old entry where it was. A call without a `sha256` answers a hit as before.

The tool cache on a self-hosted runner holds no records from earlier releases, so the first call with a digest reinstalls each entry once.

**Migration:** you no longer need to put the digest in the tool name (for example `tool+<sha256>`) to keep one plan's install apart from another's. Install under the plain name and read `verified` from the answer.

### `ToolEntry` and `ProvisionedFile` carry a required `verified`

`ToolEntry` (what `verify` receives) and `ProvisionedFile` (the answer) now carry `verified: boolean`. It is `true` when the call gave a `sha256`, through either a fresh install that hashed to it or a hit whose record holds it, and `false` when the call gave none.

**Migration:** an object you annotate as `ToolEntry` or `ProvisionedFile` must add `verified`, and so must a stub typed as the service's own `provisionFile` or `provisionArchive`. A plain test override (`ToolInstallerTestOverrides`) may leave it out, and the double then answers `false`, even for a call that gave a `sha256`.

## Features

* The `ToolInstaller` doubles (`makeTest`, `layerTest`, `recording`, `layerTestOnDisk`) apply the same rule. A seeded `cached` entry's new `sha256` is the digest its record holds. An entry without a `sha256` still hits a call that gives no digest, answering `verified: false`, and is reinstalled through the double's `download` for a call that gives one. An install records the call's digest. A malformed digest fails `integrityUnverifiable` before the double's `download`. `layerTestOnDisk` writes the record file.
* `place` leaves the record in the tool cache: the copy it places carries none.
* A `binary` or `requires` path that names the record at the entry's root fails `layoutUnexpected` before anything downloads.
* `ToolInstaller.integrityRecordName` names the record file, `.effected-integrity.json`, so a caller or a test can find the record without spelling the name itself.
* The record is written at mode `0644` whatever the process umask, by both installers. A record that an umask of `077` hid from the next user of a shared tool cache would turn every later hit into a reinstall.
