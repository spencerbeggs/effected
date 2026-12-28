---
type: Measurement
title: The release build reads no turbo remote cache, and its 120 cacheable tasks of 122 had already run on the release pull request
description: "Turbo cache hits per CI job kind, from run logs of 2026-11-20 to 2026-12-27: the one release build under the Savvy Web bot ran with remote caching disabled (0 of 122), although all 120 of its cacheable task hashes appear in the release pull request's runs, and the publish hit rates under the earlier workflows do not show that one move to a per-ref cache lane cost release jobs their hits."
status: draft
stale_after: 2027-03-28T00:00:00Z
tags:
  - ci
  - release
  - performance
  - security
sources:
  - id: bot-runs
    resource: GitHub Actions runs of the silk, release, Slow Tests and Full Tests workflows in effected-dev/effected on 2026-12-27
    last_modified: 2026-12-27T00:00:00Z
  - id: old-runs
    resource: GitHub Actions runs of the release workflow in effected-dev/effected, 2026-11-20 to 2026-12-27
    last_modified: 2026-12-27T00:00:00Z
  - id: validation-commit
    resource: https://github.com/spencerbeggs/.github/commit/02b850914
    title: "ci: sign release jobs in to the hosted turbo cache"
  - id: silk-turbo-env
    resource: https://github.com/savvy-web/silk/blob/dev/action/src/setup/turbo.ts
  - id: silk-dependency-cache
    resource: https://github.com/savvy-web/silk/blob/dev/action/src/setup/dependency-cache.ts
  - id: runtime-action-reach
    resource: https://github.com/savvy-web/silk-runtime-action/blob/main/okf/limitations/hosted-cache-reach.md
    title: "What the hosted turbo cache cannot reach"
  - id: slow-tests-history
    resource: "the header comment of .github/workflows/slow-tests.yml as commit 578965384 of this repository changed it"
    last_modified: 2026-11-22T00:00:00Z
  - id: turbo-json
    resource: ../../turbo.json
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T00:44:32Z
x-okfit-integrity:
  generated:
    body: 4dd214ad5b17d890
---

# The release build reads no turbo remote cache, and its 120 cacheable tasks of 122 had already run on the release pull request

## Inputs

Two CI arrangements are measured. Until 2026-12-27 this repository's `release.yml` called reusable workflows in `spencerbeggs/.github`. Since then the Savvy Web bot dispatches `silk.yml` and `release.yml`, and the repository belongs to `effected-dev`. All runs used `ubuntu-latest`.

A **lane** here is the part of the hosted cache at `cache.savvyweb.systems` that a job may write, plus the parts it may read. For a job that signs in to it with its GitHub OIDC token, which lane it may read and write is decided by the cache service from that token,[^runtime-action-reach] and the rules themselves are not recorded here. Three other states appear below: an S3 bucket shared by every ref (before 2026-11-22),[^slow-tests-history] a cache server inside the job backed by the GitHub Actions cache, and no remote cache.

Two facts about the inputs bound every number here:

- **A release commit changes every build hash against the commit before it.** `build` hashes every `packages/*/package.json`, the root `package.json` and the lockfile, and a release rewrites the versions.[^turbo-json] So a build of a release commit can only hit entries written by another build of the same content.
- **The rows are not controlled runs.** Each carries a different change, so two hit rates differ by what changed as well as by what the job could read.

## Method

For each run, `gh run view <id> --repo effected-dev/effected --log`, then turbo's `Cached:` line, its `Remote caching enabled` or `disabled` line, and the cache step's own messages. Task hashes were compared by reading the `cache hit, replaying logs <hash>` and `cache miss, executing <hash>` lines of each task.[^bot-runs][^old-runs]

A job run by the `silk` action logs `Remote caching enabled` or `Remote caching disabled` and names no host, so which cache and which lane a bot run used cannot be observed from its log. The action takes the cache address and token from the plan the bot serves, and passes them to the dependency install and to every operation.[^silk-turbo-env] The workflows call it at `savvy-web/silk@dev`.

## Results

### Under the Savvy Web bot

| Job | Remote caching, as logged | Run | `Cached:` |
| --- | --- | --- | --- |
| Release build | disabled | 52144235618 | 0 of 122 |
| Publish | no turbo run | 52145563007 | none |
| Release dry run, pull request 1855 | enabled, host not shown | 52138194858, 52141415980 | 20, 62 of 122 |
| Build, release pull request 1855 | enabled, host not shown | 52138194945, 52141416200 | 29, 66 of 122 |
| Build, pull requests 1854, 1856, 1857, 1858 | enabled, host not shown | 52135893501, 52138995482, 52149813322, 52155157528 | 109, 61, 71, 30 of 122 |
| Build, `main` | enabled, host not shown | 52135369411, 52137983589, 52141213332, 52151746106 | 60, 119, 67, 60 of 122 |
| Build, `main`, the release commit and the merge of 1858 | enabled, host not shown | 52144217588, 52155926930 | 1, 3 of 122 |
| Build, `main`, the first under the bot | enabled, host not shown | 52133179699 | 0 of 122 |
| Build, pull requests 1849, 1850, 1852 and 1853, the first hour of the bot | enabled, host not shown | 52130501912, 52130620618, 52130914555, 52132790854, 52133547533, 52133918067 | 32, 24, 34, 27, 120, 120 of 122 |
| Test, the same four pull requests | enabled, host not shown | 52130501994, 52130620428, 52130914526, 52132790942, 52133547490, 52133918142 | 0, 0, 0, 0, 61, 61 of 61 |
| Test, release pull request 1855 | enabled, host not shown | 52138194679, 52141415913 | 6, 30 of 61 |
| Test, pull requests 1854 and 1856 | enabled, host not shown | 52135893649, 52138995476 | 53, 30 of 61 |
| Test, `main` | enabled, host not shown | 52141213432 | 30 of 61 |
| E2E, pull requests 1857 and 1858 | enabled, host not shown | 52149811690, 52149811693, 52155158522, 52155160433 | 43, 43, 2, 4 of 61 |

The sharded test jobs run no turbo build, and the Quality, OKF, Shell Tests and version jobs run none either. The Deep Tests workflow signs in to the hosted cache itself with the job's OIDC token (run 52157317294), and its log carries no `Cached:` line.

**The release build could not have hit anything, and the same hashes had already been computed.** Its log says `Remote caching disabled`. All 120 of its cacheable tasks, of 122, carry hashes that appear in the pull request's later dry run (52141415980), and again in its later build (52141416200). The build of `main` dispatched eight seconds earlier for the same commit computed the same 120 hashes and hit 1 of 122, which is what a lane holding almost none of them looks like, and also what uploads that were never stored would look like.[^bot-runs] The release build's turbo time was 9 min 21 s.

### Before the bot: the release workflow

The publish job built on a push to `main`. The release pull request's validation built in two jobs, `Pre-Publish Validation` (the full build) and `Code Validation` (the builds the tests need).

From 2026-11-22 the publish job signed in to the hosted cache. **The validation jobs did not**: until commit `02b850914` they used the S3 bucket, and that commit moved them to the cache server inside the job, backed by the GitHub Actions cache, because the same workflow file also ran fork pull requests under `pull_request_target`.[^validation-commit] What validation built from then on, publish could not read.

Publish:

| Run | Date | Cache | `Cached:` | Cache step's summary |
| --- | --- | --- | --- | --- |
| 44664599361 | 2026-11-20 | S3, shared | not logged | 110 hits, 0 misses |
| 44954197842 | 2026-11-21 | S3, shared | not logged | 83 hits, 0 misses |
| 44960905132 | 2026-11-21 | S3, shared | 91 of 112 | 64 hits, 19 misses |
| 44991186167 | 2026-11-22 | S3, shared | 110 of 112 | 83 hits, 0 misses |
| 46232551795 | 2026-11-29 | hosted | 80 of 113 | |
| 46241425040 | 2026-11-29 | hosted | 64 of 113 | |
| 48328529406 | 2026-12-09 | hosted | 0 of 114 | |
| 48446107317 | 2026-12-10 | hosted | 34 of 114 | |
| 48606422679 | 2026-12-10 | hosted | 0 of 114 | |
| 51439127604 | 2026-12-23 | hosted | 0 of 120 | |
| 51510636743 | 2026-12-24 | hosted | 28 of 120 | |
| 52115359469 | 2026-12-27 | hosted | 0 of 122 | |

Release pull request validation, as `Pre-Publish Validation` then `Code Validation`:

| Run | Date | Cache | `Cached:` |
| --- | --- | --- | --- |
| 44990331558 | 2026-11-22 | S3, shared | 45 of 112, 50 of 81 |
| 46100437057 | 2026-11-28 | GitHub Actions | 104 of 113, 56 of 56 |
| 46110177878 | 2026-11-28 | GitHub Actions | 34 of 113, 22 of 56 |
| 46231740340 | 2026-11-29 | GitHub Actions | 56 of 113, 44 of 56 |
| 46240546531 | 2026-11-29 | GitHub Actions | 56 of 113, 37 of 56 |
| 52021144266 | 2026-12-26 | GitHub Actions | 31 of 120, 31 of 60 |
| 52028228207 | 2026-12-26 | GitHub Actions | 61 of 120, 35 of 60 |
| 52035093199 | 2026-12-27 | GitHub Actions | 58 of 120, 38 of 60 |

Ordinary pull requests ran `Code Validation` alone, on the GitHub Actions cache: 59 of 60 (52048780376), 0 of 61 (52058132533), 6 of 61 (52060741500). On 2026-12-27, after the repository moved to `effected-dev`, the old workflow still ran on some events, on the same store: 0 of 61 in four of them (52127652837, 52130474794, 52130600237, 52130892790) and 61 of 61 in one (52133524007).

The Slow Tests and Full Tests workflows, removed on 2026-12-27, signed in to the hosted cache on pull requests. Runs 52138969123, 52141388629 and 52141388681 hold five builds: 30 of 61, 30 of 61, and 32 of 87, 31 of 61 and 62 of 122 in the last run. By hit ratio those five run from 37 percent (32 of 87) to 51 percent (31 of 61 and 62 of 122). A sixth build, run 52149781113, hit 43 of 61.

## What it rules in or out

The claim under test was that release jobs lost their cache hits when they moved to a per-ref lane of the hosted cache. **It does not hold as stated.**

- **As of 2026-12-27 the release build has no lane to lose.** It runs with remote caching disabled.
- **The release pull request's validation never moved to a hosted lane under the old workflow.** It used the GitHub Actions cache from 2026-11-22 until that workflow ended.
- **For the old publish job it is consistent with the numbers and not proven by them.** Publish read a store that validation also wrote (the shared S3 bucket[^validation-commit]) and then one that validation did not (the hosted cache), and its hit rate went from 91 and 110 of 112 to 0 in several later releases. But it still hit 80 and 64 of 113 on 2026-11-29, on the hosted cache, and what had written those entries was not established.
- **It does not show that lanes separate identical work.** As of 2026-12-27, the release commit's build of `main` missed all but one of the hashes the release pull request had already computed. Lane separation would explain this, but these logs do not show it.

Not established:

- Which lane any bot run actually held, and whether the entries the release pull request's runs computed were stored. The cache service's logs were not read.
- Where the hits of runs 46232551795 and 46241425040 came from. The Slow Tests workflow of that time also built on pushes to `main` with a sign-in, which is one possible writer.
- How often a release build would hit under any of the options below: one release has run under the bot.

## Options

This is a trust decision for the repository's owner, and none of these is recommended here. A turbo cache entry is replayed without rebuilding, so whoever can write what a release build reads can put files into a published package.

| Option | Who could then write what a release build reads | What it costs or needs |
| --- | --- | --- |
| Leave it | No turbo entry is read, because remote caching is disabled. The build does restore the dependency store cache (`Dependency cache: exact hit on deps-store-linux-x64-pnpm@12.31.0-…`, run 52144235618), which another run wrote; who can write it was not established. `savvy-web/silk` says what may be written where is the GitHub Actions cache's ref scoping and the plan's `write`[^silk-dependency-cache] | A full build for every release, 9 min 21 s of turbo time in the one run measured |
| Warm `main`'s lane from pushes to `main`, and let the release build read it | At least the code run by the builds that warm it, dependencies included, as far as their cache token allows: the token is in the environment of the install and of every operation.[^silk-turbo-env] Who else can write it is decided by the cache service's rules, not recorded here | The release build would need cache access, which it does not have. `main` is already built on every push, but in the one release measured that build was dispatched eight seconds before the release build, so the release build also has to wait for it |
| Let the release build read the release pull request's lane | At least the code run by that pull request's builds, every commit pushed to its head branch and every dependency included, as far as their cache token allows.[^silk-turbo-env] Who else can write it is decided by the cache service's rules, not recorded here | The release build would need cache access, which it does not have. The hashes already match; whether the entries are stored was not established |

[^bot-runs]: GitHub Actions runs in `effected-dev/effected`, 2026-12-27; the run ids are in the tables and the text.
[^old-runs]: GitHub Actions runs of the release workflow in `effected-dev/effected`; the run ids are in the tables.
[^validation-commit]: <https://github.com/spencerbeggs/.github/commit/02b850914>
[^silk-turbo-env]: `savvy-web/silk`, `action/src/setup/turbo.ts`, on its `dev` branch.
[^silk-dependency-cache]: `savvy-web/silk`, `action/src/setup/dependency-cache.ts`, on its `dev` branch.
[^runtime-action-reach]: `savvy-web/silk-runtime-action`, `okf/limitations/hosted-cache-reach.md`: the service derives where a job reads and writes from its token alone.
[^slow-tests-history]: `.github/workflows/slow-tests.yml`, the comment lines commit `578965384` replaced, which describe the shared S3 namespace.
[^turbo-json]: `turbo.json`, the `build` task's `inputs`.
