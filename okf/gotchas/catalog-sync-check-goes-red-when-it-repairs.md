---
type: Gotcha
title: The Catalog Sync check goes RED when it found and fixed drift
description: A red "Catalog Sync" check run on a PR to main usually means the automation found drift, repaired it, and committed the fix — not that anything is broken. The job also checks out and commits to main itself, so a feature branch's own PR never shows the catalog diff.
status: stable
resource: ../../.github/workflows/catalog-sync.yml
stale_after: "2027-03-13T00:00:00Z"
tags:
  - ci
  - release
sources:
  - id: catalog-sync-workflow
    resource: ../../.github/workflows/catalog-sync.yml
generated:
  by: "okfit/claude-code"
  at: 2026-11-29T05:57:46Z
x-okfit-integrity:
  generated:
    body: b752660f9ed50940
---

# The Catalog Sync check goes RED when it found and fixed drift

## What a reader sees

The `Catalog Sync` check run on a pull request reports **failure**, with
a title like "Catalog was out of date, synced" and a summary naming a
commit that was just pushed to `main`.

## What they would wrongly conclude

That the sync automation is broken, that the release is now blocked, or
that a re-run is needed to fix something. A maintainer seeing red often
assumes the job failed to do its job.

## What is actually true

The check answers "was the catalog correct **at this ref**," not "did the
automation cope." The read-only gate, `sync --check --format json`, runs
first with `continue-on-error: true`, and the next step reads its JSON:
`evaluated` (every section could be read) and `drift` (some section has
findings), never the exit code, since exit 1 means either. When an
evaluated run finds drift, the job's remediation (`sync`) runs and
repairs it, committing the fix straight to `main` via
`createCommitOnBranch`.[^catalog-sync-workflow] The check-run step then
deliberately reports **failure**, because a run that silently fixes
drift and reports green teaches nobody that the drift ever happened. The
summary names the repair commit, so the failure is informative — it goes
green on a re-run once that sync commit is already in the branch being
checked, because at that point the catalog really is correct at that ref.

Two further properties of the same job compound the confusion, and
neither is a bug:

- **It checks out `ref: main` and commits to `main`, not to the PR's own
  head.**[^catalog-sync-workflow] The job uses the pull-request event
  purely as a trigger to keep `main`'s catalog fresh; it does not
  validate the contents of the PR that triggered it. A feature branch's
  own pending changesets reach the catalog only once that branch merges,
  so the branch's own PR page never shows a catalog diff.
- **The job acts only on the release PR.**[^catalog-sync-workflow] The
  workflow triggers on pull requests to `main`, but the job's `if:`
  runs it only when the head branch is `changeset-release/main`, so an
  ordinary PR skips it by design. Opening the release PR is what
  triggers the sync that lands inside that PR before anything publishes.

## The check

Before assuming anything is broken:

1. Read the check run's summary, not just its color. "Catalog was out of
   date, synced" plus a commit link means the repair already landed —
   there is nothing further to do except let the next run go green.
2. If a re-run of the same PR's check still reports red with a *new*
   drift finding, or reports "Catalog check and sync disagree," that is
   the genuinely broken case — the two halves of the job disagreeing
   means one of them is wrong. "Catalog check could not be evaluated" is
   not drift either: a setup step, the registry, a pending changeset or
   the release plan failed, and nothing was synced.
3. Never read this check's failure as blocking a release by itself: the
   separate `on-build: pnpm catalog:check` gate in
   `.github/workflows/release.yml` is the actual release blocker, and it
   only fails when the catalog is genuinely still wrong at release time,
   not because a prior sync run happened to repair something.

[^catalog-sync-workflow]: `.github/workflows/catalog-sync.yml` — the
    job's `if:` on `changeset-release/main`, the `ref: main` checkout,
    the gate's `evaluated` and `drift` outputs, and the check-run step's
    "Catalog was out of date, synced" failure branch.
