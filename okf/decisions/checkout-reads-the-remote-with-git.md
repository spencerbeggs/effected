---
type: Decision
title: Checkout reads the remote's default branch and object format with git, not the GitHub API
description: Checkout learns the default branch and a new repository's object format from one git ls-remote --symref, so it needs no GitHub API client; keeping GitHubClient and hand-rolled HttpClient calls were rejected.
status: draft
tags:
  - architecture
  - bundle
  - github
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-08T00:00:00Z"
  - id: source-ts
    resource: ../../packages/github-actions/src/internal/checkout/source.ts
  - id: credentials-ts
    resource: ../../packages/github-actions/src/internal/checkout/credentials.ts
  - id: reachability
    resource: ../../packages/github-actions/__test__/reachability.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-09T06:56:46Z
x-okfit-integrity:
  generated:
    body: fe1965b8bb78792b
---

# Checkout reads the remote's default branch and object format with git, not the GitHub API

## Context

The stock `actions/checkout` asks the GitHub REST API two questions before it
fetches: the repository's object format (`GET /repos/{owner}/{repo}/hash-algorithm`)
and its default branch (`GET /repos/{owner}/{repo}`). `Checkout` copied that
with `@effected/github`'s `GitHubClient`, built from the checkout's own token,
or an ambient client when it had none. That one value import put the client
and octokit in every action that checks out: a one-import bundle of
`Checkout` kept 16 `@effected/github` modules and 8 octokit modules, about
112 kB of rendered module code, and `Checkout.layer` required `HttpClient`.
The repository owner ruled on 2026-12-08 that the checkout goes git-only.[^owner-ruling]

git answers both questions. `git ls-remote --symref <remote> HEAD` prints
`ref: refs/heads/<branch>\tHEAD` and then `HEAD`'s object id, 40 hex
characters from a SHA-1 repository and 64 from a SHA-256 one. A listing from
a SHA-1 repository against a SHA-256 remote succeeds; a fetch between them
fails `mismatched algorithms`, so the format must be known before `git init`.

## Decision

- **One listing, through git.** `lsRemote` from `@effected/git`, with its
  `symref` option, lists `HEAD` and the ref being checked out in one spawn. The
  default branch is `HEAD`'s target; the object format is any listed id's
  length.[^source-ts]
- **A pinned full commit decides the format by its length**, and a checkout
  that needs neither answer (a pinned full commit, or a reused repository with
  a ref to fetch) spawns no listing at all.
- **A new repository lists before `init`.** Its credentials are written first
  (`stage`: the credentials file, the SSH key and known-hosts file, the run
  environment), the listing runs by URL with `include.path` naming that file
  (passed through `GIT_CONFIG_COUNT`, never a command line) and
  `GIT_CEILING_DIRECTORIES` set to the checkout directory's parent, so it
  neither reads an enclosing repository's config nor sends that repository's
  credentials; `register` writes the `includeIf` entries after `init`. A
  failure or interruption from staging to the saved record removes everything
  staged.[^credentials-ts]
- **A reused repository lists `origin`**, after its credentials are
  configured, and only when it needs the default branch.
- **Failures read as the fetch's do.** Refused credentials are
  `CheckoutAuthError`. A remote that lists no `HEAD` is
  `CheckoutDefaultBranchError` with `detail` `the remote names no HEAD`; any
  other failure of a listing asked for the default branch is the same error
  with git's own words, scrubbed of the token. A listing asked only for the
  format fails with git's error.
- **The confinement is pinned.** `__test__/reachability.test.ts` asserts that
  `Checkout.ts` and every module under `internal/checkout/` reach neither
  `@effected/github` nor octokit, with `GitHubToken.ts` as the positive
  control that does.[^reachability]

## Alternatives rejected

- **Keep `GitHubClient`.** One request path, typed by route, but the client
  and octokit land in every checkout's bundle, and the checkout gains a second
  network dependency (the API host) beside the git remote it must reach
  anyway, with its own failure modes, token scopes and GHES base URL to derive.
- **Hand-rolled `HttpClient` calls for the two endpoints.** Smaller than the
  client, but a second token-bearing request path outside `@effected/github`'s
  confinement and its error scrubbing, to answer questions git already answers
  over the connection the fetch uses.
- **Correct a new repository's format after `init`** by setting
  `extensions.objectFormat` on the empty repository, as `clone` does
  internally. git documents the key as set only by `init` and `clone`, and a
  runner whose default ref storage is `reftable` records the hash in the ref
  tables, so the in-place change can corrupt the repository.

## Consequences

Accepted deviations from the stock action, each pinned by a test:

- A wiki repository gets its remote's real `HEAD`, not the stock action's
  `master` fallback when the API answers 404.
- A remote with no commits, or a `HEAD` naming a branch it does not have,
  fails `CheckoutDefaultBranchError` at the listing, before `init`, rather
  than later at the fetch; nothing is initialized or saved.
- The log changes: the listing is in the `prepare` step's git transcript for a
  new repository (the fetch step's for a reused one), `Retrieving the default
  branch name` is gone, and `Default branch '<branch>'` names the short branch.
- A new repository's credentials are on disk before `init` rather than after
  it; the end state is the stock layout.
- A listing that fails for the format alone fails the checkout at once,
  rather than being logged and left to the fetch.
- `Checkout.layer` no longer requires `HttpClient`, and a `GitHubClient`
  provided around the call is no longer consulted for an `Ssh` auth with no
  token.

[^owner-ruling]: conversation with the repository owner, 2026-12-08
[^source-ts]: `packages/github-actions/src/internal/checkout/source.ts`
[^credentials-ts]: `packages/github-actions/src/internal/checkout/credentials.ts`
[^reachability]: `packages/github-actions/__test__/reachability.test.ts`
