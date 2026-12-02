---
type: Limitation
title: A pin-mode reuse scope assumes the files the repository includes do not change mid-scope
description: Under repositoryConfig "pin" with reuse "scope", included files are read once per scope; a change made outside the kit during the scope, or to a file in another repository's work tree, is not seen until the next scope.
status: stable
x-okfit-bounds: ../modules/git.md
tags:
  - security
generated:
  by: "okfit/claude-code"
  at: 2026-12-02T16:25:23Z
x-okfit-integrity:
  generated:
    body: e3cf5bbc6c36f719
---

# A pin-mode reuse scope assumes the files the repository includes do not change mid-scope

## Condition

`@effected/git`'s untrusted mode under `repositoryConfig: "pin"` follows
every include directive in the repository's own config and pins the keys of
every file they reach. Under `reuse: "scope"` those reads happen once per
`Git.withRunOptions` scope, and every later spawn in the scope reuses the
overrides computed from them. A mutating member clears the cache, so a change
the kit itself makes is seen; a change made by anything else is not.

## Symptom

A program key added to an included file while a scope is open, by a process
outside the kit, is not pinned for the rest of that scope. The mode refuses
the cases a checkout drives: a target in any of the repository's own work
trees, existing or not, is refused rather than followed, and placement is
compared by file identity, not by spelling; the work tree's `.gitmodules`,
which a checkout rewrites, is re-checked on every cached spawn; and
submodule settings git takes from the index or `HEAD` are never reused. What
an index-only change outside the kit (one that writes no `.gitmodules` into
the work tree) adds to a repository that had no `.gitmodules` anywhere when
the scope read it is not seen until the next scope. What stays open is a file
outside those work trees that something else edits mid-scope, including a
file in another repository's work tree, which a checkout there can change.

## Why this is acceptable

The repository's own `.git/config` has the same exposure under a reuse
scope: the scope exists to read the configuration once. A caller that cannot
assume nothing outside the kit writes the repository's configuration or the
files it includes while the scope runs leaves `reuse` off, so the
configuration and every included file are read again before each spawn.

## What the fix would take

Re-reading every included file before each spawn, which is what leaving
`reuse` off already does, or watching each file for changes for the life of
the scope. Neither is worth its cost for the repository a tool runs in, the
case pin mode serves.
