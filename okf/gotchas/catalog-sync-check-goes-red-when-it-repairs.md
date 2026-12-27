---
type: Gotcha
title: There is no Catalog Sync check any more
description: The Catalog Sync workflow and its check, which went red after repairing drift, are removed; the Savvy Web bot now syncs the catalog inside the release pull request, so a catalog that trails pending changesets on main is expected.
status: stable
resource: ../../.github/workflows/release.yml
stale_after: "2027-03-13T00:00:00Z"
tags:
  - ci
  - release
sources:
  - id: owner-releases
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-27
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T18:03:48Z
x-okfit-integrity:
  generated:
    body: 8a953027c0d25376
---

# There is no Catalog Sync check any more

## What a reader sees

Pending changesets on `main` or a feature branch, an `effected` catalog that
does not yet name their next versions, and no check that says so or repairs it.
Older pull requests show a `Catalog Sync` check, sometimes red.

## What they would wrongly conclude

That the catalog automation is broken, or that the catalog must be synced and
committed by hand before the release.

## What is actually true

`.github/workflows/catalog-sync.yml` is removed. The Savvy Web bot runs
`catalog:sync` while it builds the release pull request, before the version
step, so the catalog and the versions land in one commit and `main` does not
name a version that is not published.[^owner-releases] A red `Catalog Sync`
check in history meant the old job found drift and repaired it.

## The check

Look at the catalog in the release pull request's commit, not on `main`
before it. See [the catalog:sync / catalog:check CLI](../interfaces/catalog-sync-cli.md).

[^owner-releases]: The repository owner's account of the bot's release flow,
    2026-12-27.
