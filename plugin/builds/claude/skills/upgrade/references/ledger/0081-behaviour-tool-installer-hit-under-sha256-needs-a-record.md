---
id: "0081"
title: "github-actions: a provisionFile or provisionArchive cache hit under a sha256 counts only when the entry's integrity record holds that digest; any other entry is installed over once"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.44.0"
detect: ["provision(File|Archive)\\(", "ToolInstaller\\.(makeTest|layerTest|layerTestOnDisk|recording)\\(", "\\+\\$\\{[^}]*(sha256|digest)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["tool-hits-check-their-digest"]
---

`ToolInstaller.provisionFile` and `provisionArchive` in `@effected/github-actions` used to answer a cache hit without looking at the call's `sha256`, so an entry another call installed with no digest, or with another one, answered a call that gave one. Now an install that verified a `sha256` writes it to `.effected-integrity.json` at the entry's root (the same file and shape `PackageManagerInstaller` writes), and a call with a `sha256` counts a hit only when that record holds the same digest. Any other entry (no record, a record of another digest, one a runner image or a `setup-*` action wrote) is downloaded again, checked and installed over through the usual stage-then-swap, with the info line `The cached <tool>@<version> holds no record of the sha256 this install was given; reinstalling it over.` A download that fails its check leaves the old entry in place. A call without a `sha256` hits as before and reads no record.

Check each match:

- **A persistent tool cache** (a self-hosted runner, a restored cache) holds no records from earlier releases, so the first call with a digest reinstalls each entry once. Expect one extra download per tool on the first run after the upgrade; check that the run's network budget or timeout allows it.
- **A tool name that carries the digest** (`${tool}+${sha256}` or similar, used to keep one plan's install apart from another's) is no longer needed. Install under the plain name and read `verified` from the answer. Keep the old name only if something else reads that cache path.
- **A test that seeds a double's `cached` entry** (`makeTest`, `layerTest`, `recording`, `layerTestOnDisk`) and calls it with a `sha256` now misses unless the seeded entry carries the same `sha256` (the digest its record holds). It then takes the double's install path through `download` / `installs`, so a test that expected a hit, or counted no downloads, fails. Add `sha256` to the seeded entry. A malformed digest now fails `integrityUnverifiable` before the double's `download`.
- **A `binary` or `requires` path that names `.effected-integrity.json` at the entry's root** fails `layoutUnexpected` before any download. `place` leaves the record behind: the copy it places carries none.

Check each shape against the installed `.d.ts`.
