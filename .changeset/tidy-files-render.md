---
"@effected/changesets": minor
---

## Features

### Render and write changeset files

* `ChangesetFile.renderResult`, `ChangesetFile.render` and `ChangesetFile.write` produce the text `@changesets/write` writes for the same releases and summary. The text is parsed back before it is returned, so a changeset that would not read back as given (a refused package name, a bad release type, metadata whose YAML holds a `---` line) fails instead of being written.
* `ChangesetFile.write(dir, name, changeset)` creates `dir` when missing, replaces a file already there, and refuses a name that is not one file directly inside `dir`.
* New `ChangesetRenderError` carries the reason, and `ChangesetFileInput` describes the releases, summary and optional `_` metadata to write.

### parseResult replaces parseSync

* `ChangesetFile.parseResult` is the synchronous parser, spelled as the kit spells every synchronous `Result` primitive. `ChangesetFile.parseSync` stays as a deprecated alias that answers the same, scheduled for removal in a later minor.
