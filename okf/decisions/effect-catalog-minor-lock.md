---
type: Decision
title: The effect catalog holds the Effect family to one minor with tilde ranges
description: "Every effect and @effect/* catalog entry is a tilde range on the current Effect minor with a peer floored to that minor (~4.<minor>.0) under lock-minor, so no unattended upgrade can cross an Effect minor and the kit's published peer admits only the minor it was built on; @effect/tsgo keeps a 0.x caret, and the derived graph-wide pins are unchanged."
status: deprecated
superseded_by: effect-family-lock.md
x-okfit-supersedes: effect-catalog-tracks-stable-minor.md
tags:
  - deps
  - compat
  - release
sources:
  - id: pnpm-17922
    resource: https://github.com/pnpm/pnpm/issues/17922
    title: "A version-selector override is never applied to a catalog: specifier"
  - id: incident
    resource: ../incidents/catalog-crossed-effect-minor.md
    title: "The catalog sync moved the effect catalog onto Effect 4.1 under a kit built on 4.0"
  - id: savvy-build
    resource: ../../packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts
    title: "The effect catalog block"
  - id: catalog-test
    resource: ../../packages/pnpm-plugin-effected/__test__/catalog.test.ts
    title: "holds every 4.x entry to one minor under lock-minor with a floored peer"
  - id: sync-script
    resource: npm:rolldown-pnpm-config@3.1.0
    title: "The unattended upgrade step rolldown-pnpm-config sync runs"
generated:
  by: "okfit/claude-code"
  at: 2026-11-29T05:57:46Z
x-okfit-integrity:
  generated:
    body: 8e1dd6eccb921d4a
  verified:
    by: human:spencer
    at: 2026-11-25T21:38:57Z
    content: 822d18042e195cbc
verified:
  - by: human:spencer
    at: 2026-10-31T19:39:48Z
  - by: human:spencer
    at: 2026-11-08T18:25:54Z
  - by: human:spencer
    at: 2026-11-10T04:41:33Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
---

# The effect catalog holds the Effect family to one minor with tilde ranges

## Context

[The stable-line decision](effect-catalog-tracks-stable-minor.md) chose a caret (`^4.0.0`) for the Effect family and rejected the tilde. It accepted that a consumer could resolve an Effect minor the kit had not been tested on, and named the kit's own advance as the guard. [The derived-overrides decision](effect-overrides-derived-from-catalog.md) kept the caret and added graph-wide pins derived from the catalog.

Under a caret, that guard did not hold. The catalog-sync job runs the `upgrade` CLI with `--yes` on every pull request, and `--yes` takes the newest candidate in range.[^sync-script] Effect 4.1.0 was in range, so the job moved the catalog to `^4.1.0` and the plugin released it. The derived pins then put 4.1 under a published kit built on 4.0.7, which imported a module 4.1.0 removed, and the kit died at import.[^incident]

## Decision

Every `effect` and `@effect/*` entry in the plugin's `effect` catalog is `range: "~4.<minor>.<patch>"`, `peer: "~4.<minor>.0"`, `strategy: "lock-minor"`.[^savvy-build] `rolldown-pnpm-config` keeps the operator when it derives the peer, so the floor is a tilde on the minor, not a caret. `@effect/tsgo` keeps a caret on its own `0.<minor>` line, because on a 0.x line a caret already holds the minor.

`overridesFromCatalogs` is unchanged. It still derives the line-scoped `"<name>@^4.0.0": "<catalog version>"` pins, and they still hold the whole graph on the one version the catalog names.

`__test__/catalog.test.ts` requires the tilde on every 4.x entry, a peer floored to its minor, `lock-minor`, and one version across the family.[^catalog-test]

## Alternatives rejected

- **Keep the caret and trust the advance.** It failed in production: the unattended sync is not the advance, and nothing stopped it taking the next minor.
- **Exact pins under `lock`.** That would make every Effect patch a kit-wide advance again and keep consumers off compatible patches. The tilde blocks only the minor, which is where the kit's `@stability unstable` imports can break.
- **Stop the sync touching the `effect` catalog.** The sync exists to keep the catalog current without a human. A tilde keeps that for patches and leaves the minor decision to the runbook.

## Consequences

- **An Effect minor is a deliberate advance.** A human edits the ranges through [advance the effect pin](../runbooks/advance-the-effect-pin.md), the kit is ported and released on the new minor, and the plugin carries it. The bot cannot do this step.
- **Effect patches still flow.** The sync can move the family to a new patch within the minor on its own. Because the derived pins follow, each such move is still a graph-wide patch move for consumers, as before.
- **The tilde is the authored range, not what a consumer resolves.** pnpm never applies the derived `effect@^4.0.0` pin to a `catalog:` specifier, so a served `~` range let a consumer resolve a newer patch beside the pinned one.[^pnpm-17922] The frozen catalog therefore serves each pinned family member at its exact override version, while the literal and the derived peers keep the tilde; [the derived-overrides decision](effect-overrides-derived-from-catalog.md) records the mechanism and the local-catalog trap.
- **The kit's published peer admits one minor.** A kit built on one minor advertises `effect` `~4.<minor>.0`, so a consumer on the next minor gets a peer warning rather than a silent import crash. Every kit release built on an earlier minor stays stranded until it is republished, which the advance does anyway.

[^incident]: [The catalog crossed an Effect minor](../incidents/catalog-crossed-effect-minor.md).
[^sync-script]: `npm:rolldown-pnpm-config@3.1.0` — `sync`, which upgrades the `effected` catalog unattended
[^savvy-build]: `packages/pnpm-plugin-effected/lib/build/pnpm-config.plugin.ts`
[^catalog-test]: `packages/pnpm-plugin-effected/__test__/catalog.test.ts`
[^pnpm-17922]: <https://github.com/pnpm/pnpm/issues/17922>
