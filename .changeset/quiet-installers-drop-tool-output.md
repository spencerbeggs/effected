---
"@effected/github-actions": minor
---

## Breaking Changes

### An error's `message` no longer carries what a tool printed

`ToolInstallerError`, `ActionCacheError` and `ArtifactError` carry what `tar`, `zip`, `unzip` or PowerShell printed on `stderr`, and `CheckoutDefaultBranchError` carries what git printed on `detail`. None of them is in `message` any more: a message is what every log line, span exporter and report renders, and an archiver's output can name the files it packed.

* `ToolInstallerError`, `ActionCacheError` and `ArtifactError` have a new `messageWithOutput()`: the `message` followed by the last 2000 characters of `stderr`, when it holds text.
* `CheckoutDefaultBranchError.message` names the repository and why, in the kit's own words. For a failed listing of the remote it says that listing failed, with the `access` reading when there is one. `messageWithOutput()` adds the tail of git's text from `detail`; for `noHead` the message already holds everything.
* An `ActionCacheError` with the `archiveFailed` reason renders the kit's own `detail` in its message, which says why the paths could not be resolved (none matched, a `~` with no home directory, an unusable pattern, a directory that could not be read). What `tar` printed is `stderr`.

**Migration:** code that read the archiver's or git's text from `error.message` must read `error.stderr` (or `error.detail` for `CheckoutDefaultBranchError`) or call `error.messageWithOutput()`. A test that asserted on the old message text must assert on the new one.

## Features

### Spans end with stand-ins

The tool, cache, artifact and installer spans no longer end holding a child's output. `ToolInstaller`'s `extractTar`, `extractZip` and `provisionArchive`, `PackageManagerInstaller.install`, `ActionCache.save` and `restore`, and `Artifact.upload` and `download` end with an error that has the same fields except `stderr`, and with an empty token in place of a successful result. The caller still receives the whole value and the whole error.

### Reporting from inside a step

* `ActionLogger.command` writes the child's lines through `Console`, not Effect's logger, so none becomes an event of the span the call runs in and no other installed logger, such as an OTLP exporter, receives them. Inside a step they are the step's detail; outside one they print to the runner's log. They show when an `Info` line would, so a minimum level above `Info` hides them.
* A `Checkout` step that fails, or recovers from a failure, writes the tail of git's output beneath its red line, scrubbed of the checkout's secrets. A cleanup failure logs the same text beneath its warning.
* The step's red line is scrubbed of the checkout's secrets before it is written, for every failure the step fails with.
