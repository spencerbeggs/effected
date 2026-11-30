---
"@effected/cli": minor
---

## Breaking Changes

### `--drift` takes a preset

`effected schema build` and `check` take `--drift=open|semantic|strict`, which replaces `strict|semantic|allow`. `--force` is now shorthand for `--drift=open`, and combining it with any other `--drift` is still a usage error (exit `64`).

`DriftError` now words each refused schema by what its rules call for: `needs a version bump → suggest 1.1`, or `is refused by its rules`. It lists the ways out: bump the marked versions, change the rules, or use `--allow` / `--force`. Its `drifted` entries gain `action`.

Exit codes are unchanged. However, a config that states no `drift` now gets exit `1` for a contract change to an unversioned or prerelease schema, which used to write. Add `drift: "open"` to such a schema to keep the old behaviour.

## Features

### `--allow` writes one kind of change

`--allow=annotations` and `--allow=contract` (repeatable) write every change of that kind for one run, over `--drift` or each schema's own rules.
