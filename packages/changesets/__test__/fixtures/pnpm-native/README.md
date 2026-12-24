# pnpm-native oracle fixtures

Each directory is a small pnpm workspace, hand-authored, whose
`expected.json` records what **pnpm 12.30.1** itself answers. They are the
oracle for the pnpm-native release planner, under the same rule as the
Changesets fixtures one level up: the answer is pnpm's, never written by hand.

## How they are recorded

pnpm has no JSON plan. `pnpm change status` prints text only, and
`pnpm version -r --dry-run` prints the text plan whatever `--json` says.
`pnpm version -r --json` gives `[{name, currentVersion, newVersion}]`, but only
on an applied run. So `scripts/record-pnpm-oracle.ts` applies each case to a
throwaway copy:

1. copy the case to a temporary directory outside this repository, with a
   private `HOME` and every `npm_*` / `pnpm_*` variable removed;
2. run `pnpm change status` on the copy (the per-project causes and bumps);
3. run `pnpm version -r --json` on the same copy (the versions, the ledger);
4. write `expected.json`, `status.txt` and `ledger.after.yaml` beside the input.

A case may carry a `prelude.json` of steps (`run` a pnpm command, `write` or
`remove` a file) that the recorder applies in the copy before step 2, so a
pre-state a real workflow produces is produced by pnpm and not typed by hand.
`lane-counter-reset-major` starts at `2.0.0` on lane `alpha`, cuts
`2.1.0-alpha.0` (minor intent) and `2.1.0-alpha.1` (patch intent) with
`pnpm version -r`, then adds the major intent. `lane-graduation` starts at
`2.0.0` on lane `alpha`, cuts `3.0.0-alpha.0` from a major intent with
`pnpm version -r`, then runs `pnpm lane main --filter @p/a` (which removes the
lane); the ledger entry and the intent file left on disk are pnpm's own. The
recorded `status` and `version` then run on that state.

The registry is a server the recorder starts on the loopback address, which
answers 404 to everything. pnpm is given it as `pnpm_config_registry` (it
ignores `npm_config_registry`), and the recorder refuses to run a case unless
`pnpm config get registry` names it, so no case can reach a real one. Re-record with `node scripts/record-pnpm-oracle.ts [case ...]` from the
package directory. The recorder resolves the repository's pinned pnpm by path
(a bare `pnpm` outside the repository is the global one, which may differ).

Recorded 2026-12-23 with pnpm 12.30.1, matching the vendored source at
`.repos/pnpm` (v12.30.1). Temporary paths in recorded messages and in
`status.txt` are replaced by `<workspace>`.

## `expected.json`

| Key | Meaning |
| --- | --- |
| `pnpmVersion` | The pnpm that answered. |
| `case` | The directory name. |
| `outcome` | `applied` when `pnpm version -r --json` succeeded (possibly with no releases), `rejected` when it failed. |
| `releases` | The applied run's JSON in pnpm's order, each `{name, currentVersion, newVersion, bump, causes}`. `bump` and `causes` come from `pnpm change status` (`bump` is the intent-derived bump, which can be `major` while the version moves to a prerelease or does not move at all); `causes` is a subset of `intent`, `dependencies`, `fixed`, `epic`, in pnpm's order. Empty when rejected. |
| `ledgerFile` | `ledger.after.yaml`, pnpm's `.changeset/ledger.yaml` after the run, or `null` when rejected. The prelude's own ledger is never committed; only the final one. |
| `statusFile` | `status.txt`, the raw `pnpm change status` text (or its error). |
| `statusUnparsed` | Release-plan lines the recorder could not parse; empty in every case. |
| `errors` | One `{stage, exitCode, code, message}` per failing command (`stage` is `status` or `version`); `code` is the `ERR_PNPM_*` code. Empty when applied. |

## Cases

| Case | pnpm's answer |
| --- | --- |
| `ticket-probe` | `@p/a` on lane `alpha` with a `./packages/b` directory key in the same intent: `1.0.0` + minor -> `1.1.0-alpha.0`; `b` `0.1.0` -> `0.1.1`. |
| `lane-counter-reset-major` | `2.1.0-alpha.1` (built by the prelude) + major -> `3.0.0-alpha.0`: the counter resets when the stable target changes. |
| `lane-graduation` | `3.0.0-alpha.0` back on `main` -> `3.0.0` (cause `intent`), driven by the half-consumed intent that the prelude leaves behind: its id is in the ledger under the prerelease key and its file is still present. |
| `lane-graduation-no-intent` | The same package with neither intent nor ledger: pnpm plans nothing (`[]`, "No pending changes."). |
| `epic-band-ceiling` | Member at `199.4.0` + major is rejected: `ERR_PNPM_VERSIONING_EPIC_OUT_OF_BAND`. |
| `epic-rebase` | Lead `1.0.0` + major -> `2.0.0`; member `150.2.0` -> `200.0.0`, cause `epic`, bump `major`. |
| `max-bump-exceeded` | `maxBump: minor` with a major intent: `ERR_PNPM_VERSIONING_MAX_BUMP_EXCEEDED`. |
| `ignore-real-bump` | An ignored package with a patch intent: `ERR_PNPM_VERSIONING_UNRELEASABLE_PACKAGE`. |
| `fixed-lockstep` | `1.2.0` + minor in a group with a `1.0.0` member: both -> `1.3.0`; causes `fixed,intent` and `fixed`. |
| `dependents-ripple` | A major on `@p/a` takes a private dependent through `workspace:^`: `@p/b` `1.0.0` -> `1.0.1`, cause `dependencies`. |
| `first-release` | A public package the registry lacks: it debuts at its manifest version, `1.0.0` -> `1.0.0`, though status still says `minor`. The ledger records the intent as consumed against `@p/a@1.0.0`. |
| `epic-cycle` | Three epics, each led by a member of the one before: `ERR_PNPM_VERSIONING_EPIC_CYCLE`, naming `@p/b -> @p/c -> @p/a -> @p/b`. |
| `epic-nested` | A major on the outer lead re-bases the middle package, `100.4.0` -> `200.0.0`, and through it the inner one, `10000.2.1` -> `20000.0.0`, though the inner epic is declared first. |
| `lane-counter-overflow` | A patch on `1.0.0-alpha.18446744073709551615`: `ERR_PNPM_VERSIONING_PRERELEASE_OVERFLOW`. |
| `published-private-debut` | Two private packages the registry lacks; the one in `versioning.publishedPrivatePackages` debuts at `1.0.0`, the other bumps to `1.1.0`. |
| `lane-prerelease-caret-dependent` | A minor on a lane package with a `workspace:^` dependent: `@p/a` `1.0.0` -> `1.1.0-alpha.0`, and the dependent ripples, `@p/b` `1.0.0` -> `1.0.1`, cause `dependencies`. A prerelease does not satisfy the materialised `^1.0.0`. |

## Where pnpm differs from what the plan expected

- **Graduation needs the intent.** A package returned to `main` with no pending
  intent and no ledger entry releases nothing. Graduation is the pending intent
  becoming applicable on `main` once its only ledger entry is a prerelease one
  (`lane-graduation`). "No new intent" holds; "no intent at all" does not.
- **A minor on 1.x does not ripple through `workspace:^`** (the first
  `dependents-ripple` draft used a minor and recorded no dependent), so that
  case uses a major.
- **Rejections surface in both commands.** `pnpm change status` and
  `pnpm version -r` fail with the same code and message.
- **Private packages skip the registry check; public ones do not.** So
  `first-release`, the one public case, and `published-private-debut`, whose
  setting puts a private package back in the check, are the two that debut.
- **What the two debuts prove, and what they do not.** They pin that a 404 is
  "not published", in `pnpm change status` as in `pnpm version -r`. Any other
  failure is an error (`crates/cli/src/cli_args/changelog.rs:410-422`). The
  exact-version rule (a package counts as published when the registry has its
  manifest version, `package.versions.contains_key`, changelog.rs:423) rests on
  the source alone; no case has a package in its registry.
- **A lane prerelease leaves `workspace:^`.** `1.1.0-alpha.0` does not satisfy
  `^1.0.0`, the range `workspace:^` materialises to, so the dependent ripples
  (`lane-prerelease-caret-dependent`). That settles the prerelease rule from
  pnpm itself, not from npm's range semantics.
