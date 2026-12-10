---
type: Interface
title: The catalog:sync / catalog:check CLI
description: "Two root package.json scripts over rolldown-pnpm-config sync, configured by the sync block in packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts: sync moves the effected catalog to the kit's next release versions and keeps a running-list changeset, sync --check gates on versions, membership, breaking floors, the running list and ripples, and sync --local is the offline pre-push gate."
status: stable
x-okfit-kind: cli
resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
tags:
  - release
  - ci
sources:
  - id: root-package-scripts
    resource: ../../package.json
  - id: plugin-package-scripts
    resource: ../../packages/pnpm-plugin-effected/package.json
  - id: rolldown-pnpm-config-sync
    resource: npm:rolldown-pnpm-config@3.1.0
  - id: catalog-sync-workflow
    resource: ../../.github/workflows/catalog-sync.yml
  - id: pnpm-plugin-effected-savvy-build
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-09T19:44:24Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:12:14.366Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-31T19:39:48Z
  - by: human:spencer
    at: 2026-11-01T21:41:54Z
  - by: human:spencer
    at: 2026-11-08T18:25:54Z
  - by: human:spencer
    at: 2026-11-10T00:32:33Z
  - by: human:spencer
    at: 2026-11-21T22:48:18Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-02T00:23:24Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
x-okfit-integrity:
  generated:
    body: 26a731f9703caa3d
  verified:
    by: human:spencer
    at: 2026-12-10T01:35:52Z
    content: 405e78e0c69c27b6
---

# The catalog:sync / catalog:check CLI

## The pieces

- The root `package.json` aliases both scripts to the plugin package,
  which owns the `rolldown-pnpm-config` bin:
  `"catalog:check": "pnpm --filter '@effected/pnpm-plugin-effected' run catalog:check"`
  and the same for `catalog:sync`.[^root-package-scripts] The plugin
  package runs `rolldown-pnpm-config sync lib/build/pnpm-config.plugin.ts`,
  with `--check` for the gate.[^plugin-package-scripts]
- The CLI reads the `sync` block of the `PnpmConfigPlugin(...)` call in
  `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`.[^pnpm-plugin-effected-savvy-build]
  The block is CLI-only and never reaches the pnpmfile. It sets
  `catalog: "effected"`, `members: { scope: "@effected/*", packages: ["packages/*"] }`,
  `commit: { scope: "pnpm-plugin-effected" }`, `floors: true`, and
  `local.catalogs` (below).
- The `effected` catalog literal must stay inline at that call site.
  Hoisting it into an exported `const` makes it invisible to the CLI,
  which walks the call argument statically.
- The sync moves only `source: "workspace"` entries, the kit. The
  Effect-family entries are a locked family of exact versions, so the
  release PR's sync never moves them, patch or minor: an earlier sync
  that walked the whole catalog took it across an Effect minor unattended
  ([the catalog crossed an Effect minor](../incidents/catalog-crossed-effect-minor.md)).
  They move only through the user's `pnpm:up --family effect`; see
  [the Effect family is a locked family](../decisions/effect-family-lock.md).
- The `effected` catalog also holds the build chain as npm entries, and
  the sync never moves them. Build-chain entries move only through the
  user-run `pnpm:up`; see
  [the build chain is folded into the effected catalog](../decisions/build-chain-catalog-fold.md).
- `.github/workflows/catalog-sync.yml` runs the gate and the sync on the
  changesets release PR; see
  [the catalog-sync-check-goes-red-when-it-repairs gotcha](../gotchas/catalog-sync-check-goes-red-when-it-repairs.md).[^catalog-sync-workflow]

## Commands

`catalog:check` is read-only. It runs `sync --check`, which evaluates
every section and stops at none, and exits 1 when any section has a
finding or could not be evaluated. With `--format json` it prints one
JSON document whose `evaluated` field is `false` when any section
errored: an exit of 1 alone does not mean drift.[^rolldown-pnpm-config-sync]

`catalog:sync` is the only writer. In order, it refuses to run when a
publishable member is missing from the catalog, raises the
breaking-floor changesets, reads the release plan, upgrades the
`effected` entries, repairs ripples, and merges the run's moves into
`.changeset/catalog-sync.md`. It also writes the commit message to
`.changeset/catalog-sync.commit.txt`, which is gitignored and read only
by the workflow. Builds never write the config; only a human or the
workflow running `catalog:sync` does.

That changeset is the release's **running list** of catalog moves, every
move since the last release, because the release consumes it. A sync
merges into a pending list rather than replacing it: a package already
listed keeps its first `from`, every listed package takes its `to` and
peer from the config as it now stands, and a move the config has
returned to its `from` drops out (#1386). `check` fails when a listed
`to` or peer disagrees with the config, and `sync` repairs such a list
even when the config needs no change. A move missing from the list
entirely is not detected: that needs the config at the last release to
diff against.

`sync --local` is the offline pre-push gate. It checks membership and
that `pnpm-workspace.yaml` matches what the built pnpmfile serves. Call
it directly: `catalog:check --local` reaches `sync --check --local`, a
usage error (exit 64). The `sync` block sets no `local.catalogs`: the
CLI's default compares every served catalog except `effected` and its
`effected:peers` and `effected:exact` twins, whose copies in the yaml lag
by design because only the user-run `pnpm:export` writes the yaml. With
the build chain in `effected`, no catalog is left to compare, so the gate
checks membership and the rest of the served settings.

## What the gate checks

`sync --check` reports five sections, each independent:

- **versions**: an `effected` entry is behind the version its
  `source: "workspace"` package will release, from its manifest plus
  pending changesets.
- **membership**: a publishable package matching `@effected/*` under
  `packages/*` is not named in the catalog. The upgrade walks the literal,
  so a package the literal never named is invisible to it. The plugin
  package is always excluded. `sync` refuses rather than write a
  changeset for an incomplete catalog; see
  [closing a membership gap](../runbooks/close-a-catalog-membership-gap.md).
- **floors**: the `.changeset/breaking-floor-<pkg>.md` files differ from
  what the release plan derives (#1333). The CLI plans to a fixed point
  and deletes a floor file that is no longer needed.
- **running-list**: `.changeset/catalog-sync.md` disagrees with the
  config.
- **ripples**: an entry is behind a version the plan releases only as a
  dependency ripple, which carries no changeset naming the package. The
  CLI asks `ReleasePlan.read` from `@effected/changesets` for the real
  plan; `sync` rewrites the entry's `range` and derives its `peer` from
  its strategy. Ripples are the common case: the changeset config
  re-releases every kit dependent of a releasing package, in range or not
  ([every kit dependent re-releases](../decisions/dependent-re-release.md)),
  so a release carries more ripple moves than it has changesets.

A section that could not be read (a registry or auth failure, a pending
changeset that will not parse, an unreadable plan) has status `error`,
not `findings`, and sets `evaluated: false`. Publishability is always
`publishConfig.access === "public"`, never `private === false`; see
[the publishability-signal convention](../conventions/publishability-signal.md).

`changeset:floors` and `changeset:floors:check` stay as root scripts
over `lib/scripts/breaking-floors.ts` for a floors-only pass. They
compute the same files as the CLI's floors step, against the
workspace's own `@effected/changesets` source rather than the
published copy the CLI bundles.

## Exit codes

`sync --check` and `sync --local` exit 0 when every section is ok, 1 on
any finding or unevaluated section, and 64 on a usage error (a config
with no or an invalid `sync` block, or `--check --local`). Plain `sync`
exits 1 when it refuses for membership or a write fails, and 0 whether
or not it wrote anything. `.github/workflows/release.yml` wires
`pnpm catalog:check` as the release's `on-build` gate, keyed on the exit
code; the Catalog Sync workflow branches on the JSON instead.

[^root-package-scripts]: `package.json` — the `catalog:check` and
    `catalog:sync` aliases.
[^plugin-package-scripts]: `packages/pnpm-plugin-effected/package.json`
    — the two scripts that run the CLI.
[^rolldown-pnpm-config-sync]: `npm:rolldown-pnpm-config@3.1.0` — its
    `sync` command and the bundled skill's `references/sync.md`.
[^catalog-sync-workflow]: `.github/workflows/catalog-sync.yml` — the
    gate, sync and check-run steps.
[^pnpm-plugin-effected-savvy-build]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`,
    the `sync` block and the `effected` catalog literal at the inline
    `PnpmConfigPlugin({ ... })` call.
