---
"@effected/ai-plugins": patch
---

## Features

- `stale-edges.mjs --own` in the upgrade skill reports only the split kit packages your own ranges reach, and exits 0 when every split is inside a published tool

## Documentation

- The upgrade skill covers this release: the removed enterprise teams and Classroom routes in `@effected/github`, the changed matches in `@effected/glob`, and the new git, walker, config-file, memfs, package-json, toml and cli-kit options
- It also covers the stricter confined reads in `@effected/files`, `env -S` and aliases in `@effected/shell`, `ExecutableLookup` and `ModuleImport` in `@effected/commands`, and check run buttons in `@effected/github`
- The upgrade skill says what to do about an empty Effect submodule in a new worktree, where a kit package's release notes are, and how to reconcile overlapping dependency changesets
- The skills say that a `Context.Reference` for a security input needs a refusing default, that the later of two merged layers wins, that a `{@link}` to an `@internal` symbol does not resolve, and how an empty extglob such as `*()` matches
- The construct index finds `@effected/git` for searches such as "is ancestor", "branch behind remote" and "ref exists"
