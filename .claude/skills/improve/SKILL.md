---
name: improve
description: Use when maintaining the "effective" plugin's skills in plugin/skills/ — harvesting falsified skill claims from a finished migration into GitHub tickets, or draining those tickets by verifying each claim against the vendored Effect v4 source and amending the skill. Enforces the evidence ladder (docs settle renames, source settles existence, only a probe settles semantics) and the probe preconditions that make a probe non-vacuous.
---

# Improving the plugin's skills

This skill maintains `${CLAUDE_PROJECT_DIR}/plugin/skills/`. It is a **project-level** skill and lives outside the plugin on purpose: the plugin carries no machinery for grading itself, and this skill is free to assume the layout of this repo — most importantly the vendored source at `${CLAUDE_PROJECT_DIR}/.repos/effect`, which a published plugin could never rely on.

It has two modes. **Harvest** turns a finished migration into tickets. **Tune** turns tickets into skill edits. Together they close the loop the plugin's ethos already implies: migrations falsify skill claims, and something has to carry the falsifications back.

## The problem this exists to solve

Every skill in `${CLAUDE_PROJECT_DIR}/plugin/skills/` was written from Effect's own documentation. Every serious error found in those skills was a place where the documentation was *right* and the skill's inference from it was wrong — or where the documentation was silent and v3 memory filled the gap.

Re-reading the docs harder cannot find those errors. That is the whole reason for the ladder below.

## The evidence ladder

Three rungs, ordered by cost. Each answers a strictly different class of question. This ordering is empirical — it was established on 2026-07-09 by testing the corpus against facts this repo had already won by probing.

| Rung | Source | Settles | Cost |
| --- | --- | --- | --- |
| 1 | `${CLAUDE_PROJECT_DIR}/.repos/effect/migration/*.md`, `ai-docs/`, `LLMS.md`, [Effect-TS/skills](https://github.com/Effect-TS/skills) references | **Renames** | seconds |
| 2 | `${CLAUDE_PROJECT_DIR}/.repos/effect/packages/*/src` | **Existence and signature** | a grep |
| 3 | A probe compiled and run from inside a package | **Semantics** | minutes |

**Rung 1 is prescriptive, not exhaustive.** It documents the recommended path, not the surface. Verified failures of rung 1, each of which cost real work:

- `migration/services.md` migrates `Context.Tag` → `Context.Service` and **never mentions `Context.Key`** — yet `Context.Key` was the primitive the `config-file` port needed, and its `out Shape` covariance sank an already-approved compile-error design.
- `migration/forking.md` names `Effect.fork` → `Effect.forkChild` in a table, and never mentions that `Effect.makeSemaphore` is gone and `Semaphore` is now a top-level module.
- `migration/cause.md` gives `Cause.isFailure` → `Cause.hasFails`, and never mentions `Exit.causeOption` → `Exit.getCause`.

Nothing short of source settles a **removal**. Nothing short of a probe settles **behaviour** — that `Effect.cached` memoizes the `Exit` *including interrupts*, or that `it.effect` always installs a virtual `TestClock`.

### The citation rule

**A skill edit must cite the highest rung that actually settles its claim.**

- A rename may cite rung 1.
- "X exists" / "X has this signature" / "X was removed" must cite rung 2.
- Any claim about *what happens when you run it* must cite rung 3.

Citing a doc passage for a semantic claim is how these skills acquired their errors. Reject the edit; go get a probe.

## Probe protocol

A probe that cannot fail is worse than no probe. Each precondition below was learned by being burned.

1. **Run from inside the package, never the repo root.** The rule is unchanged; its stated mechanism was wrong and is corrected here. This document long claimed the root "resolves `effect@3.21.4` and will describe the v3 surface with total confidence." **That is false in this repo** — verified 2026-09-05 on the rc.112 advance: `grep -c "effect@3\." pnpm-lock.yaml` is `0`, and a root-relative resolve fails outright with `ERR_MODULE_NOT_FOUND`. Note that `ls node_modules/.pnpm | grep '^effect@'` is **not** the check — it lists store directories, which outlive the lockfile: during a catalog advance the previous release's directory lingers there, orphaned, and a stale copy can also be genuinely live while a toolchain bridge is up (see `okf/runbooks/advance-the-effect-pin.md`). Read the lockfile's **`packages:` section**, not the store — and not the whole lockfile either: while a toolchain bridge is up, a bare `grep -c "effect@<old>" pnpm-lock.yaml` matches the override's own redirect line (`effect@<old>: <new>`), which is one resolved version spelled twice, not a second copy. Scope it: `awk '/^packages:/,/^snapshots:/' pnpm-lock.yaml | grep -c '<old>'`. The root resolves **nothing**, not the wrong thing. The v3-shadowing hazard is real *where a v3 is installed*, so keep the rule — but **gate on the resolved version, never on the directory**, because a remembered answer for a directory is exactly the recollection this ladder exists to replace. The pnpm fix in [pnpm/pnpm#12847](https://github.com/pnpm/pnpm/pull/12847) addresses lockfile poisoning; it does not change which `effect` a root-relative `require` resolves.
2. **Print the resolved version inside every probe, and compare it against the `effect` entry of the `effected` catalog in `pnpm-workspace.yaml`** — not against a hardcoded prefix. A rule reading "if it does not say `4.0.0-beta.<n>`, the probe is void" is self-defeating the moment the line moves to `rc`: a correct probe printing `4.0.0-rc.112` gets rejected by the check meant to protect it. What voids a probe is a `3.x` resolution, or a resolution that disagrees with the catalog pin.
3. **Probe files live at the package root.** The tsconfig `include` is `${configDir}/*.ts` and does **not** match subdirectories. A probe in a subdirectory silently leaves the compilation program, and its control error never fires — it false-passes.
4. **Run the control first.** Write a line you *know* must fail to compile or must throw. Watch it fail. Only then write the real assertion. If the control passes, the harness is broken, not the claim.
5. **Delete by absolute path** when done.

```bash
cd packages/<pkg>
node -e 'console.log("resolved effect:", require("effect/package.json").version)'
# type-level probe: write packages/<pkg>/probe.ts, then
pnpm exec tsc          # the package's own types:check script
rm -f "$PWD/probe.ts"
```

A control that works, verified 2026-07-09 against `effect@4.0.0-beta.94`:

```ts
import { Effect } from "effect";
const control = Effect.catchAll; // v3 name; must fail
// probe.ts(3,24): error TS2339: Property 'catchAll' does not exist on type 'typeof Effect'
```

Two further traps, both real:

- `Effect.catchCause` swallows interrupts, so a probe built on it will report success where the real code hangs. Use `catchDefect` when the exposure is a defect.
- The vitest `AgentPlugin` reporter can swallow module-resolution errors and report "0 tests passed". For red-phase runs use the `run_tests` MCP tool, not a bare `vitest` invocation.

## Mode: harvest

Run at the end of a migration, before the branch is forgotten.

1. Read `.superpowers/sdd/progress.md` for the cycle's **retractions** — every entry where a stated belief turned out false. Read the PR review threads for the same.
2. For each, ask the discriminating question: **is this a skill defect, or a one-off mistake?** A skill defect is a claim the skill makes, or a gap the skill should have covered, that would mislead the *next* migration. Only those become tickets. This step is judgment; do not automate it away.
3. File one ticket per defect on `spencerbeggs/effected`:
   - Title: `<skill-name>: <the claim, or the gap>`
   - Body opens `## Rough edge (plugin dogfooding)`, names the package and the `effect` beta it surfaced against, quotes the skill's current text, and **states the artifact that falsified it** — the probe, the failing test, the review comment.
4. Do not amend the skill during harvest. Harvest files; tune fixes.

## Mode: tune

Run against open skill tickets.

1. List them: `gh issue list --repo spencerbeggs/effected --state open`. Skill tickets are titled `<skill-name>: …`.
2. For each ticket, classify the claim — rename, existence, or semantics — and climb to exactly that rung. No further, no less.
3. Amend the page that holds the claim: a router's `plugin/skills/<router>/SKILL.md`, or one of its pages under `references/`. Grep the router's `references/index.md` to find it, and regenerate the index with `node plugin/scripts/generate-reference-index.mjs <router>` if you change a Load-when line. State the corrected fact **and the trap it replaces**, so a future reader recognises the error rather than re-deriving it.
4. Close the ticket citing the evidence. Rung 2 cites a file and line under `.repos/effect`. Rung 3 pastes the probe and its output, including the resolved version line.
5. Reload plugins so the edit takes effect in-session.

## Editing a skill's frontmatter

Keep every model-invocable `description` under 300 characters and give no skill a `when_to_use` catalog: the plugin's listing budget is 3,000 characters across all of them (`okf/conventions/skill-shape.md`). Put the words a reader searched for into the router's body or a page, where a grep finds them. Frontmatter values are YAML, and pluginfinity parses them with `@effected/yaml`'s `Yaml.parse`. On a single-line **plain** value (no quotes, no `>-`), two sequences are not text:

- **A colon followed by a space ends the plain scalar.** `when_to_use: drift rules, drift: "open", ...` fails to parse (`Implicit mapping key on same line as previous value indicator`), and `pluginfinity build` stops on it. A colon with no space after it (`TERM=dumb`, `effect/cli`) is safe.
- **A space followed by `#` starts a comment, silently.** `when_to_use: a, b #c, d` parses as `"a, b"`. Nothing fails, and every word after the `#` drops out of the skill's trigger text.

Before you add a term containing either sequence, move the value to a folded block, as several skills already do:

```yaml
when_to_use: >-
  drift rules, drift: "open", held (drift elsewhere), #754 catalog slices
```

Then run `pnpm exec pluginfinity build --check` from `plugin/` and read the error, not only the exit code. It parses every skill's frontmatter from source: a parse failure names the file and the line, while `BuildStale` (the builds lag your edit) means the source parsed. The comment case parses either way, so check that the value has not lost its last terms.

## Sweeping after a dependency bump: grep the causal claims, not the symbols

Established 2026-09-05 on the rc.112 advance, at a cost of six missed edits across one package.

When an upstream behavior changes, the dangerous stale text is **not** the text that names a deleted symbol. A symbol grep finds that, and it reads as obviously wrong once found. The dangerous shape is a sentence of the form **"X, because Y"** where `Y` is a *dependency's* behavior and `X` is still true.

Effect rc.112 made the Draft-07 lowering preserve custom keywords instead of dropping them. `@effected/schemastore` carried the sentence "an undeclared keyword never survives to be linted, **because** the lowering drops every keyword outside its copy-list." After rc.112 the conclusion still holds — the package now refuses undeclared keys at admission — but the stated reason is dead. **Those lines survive review precisely because a reader checks the claim, finds it true, and moves on.** One of them was `@public` TSDoc that would have shipped in a published `.d.ts`.

So on any dependency bump, sweep twice:

1. The **symbols** — deleted exports, renamed modules. Mechanical, easy.
2. The **causal claims** — every "because", "so", "therefore" whose justification is upstream behavior rather than ours. Grep the *mechanism's* vocabulary, not the API's: for this bump that meant `re-graft|regraft|lowering drops|drops every keyword`, none of which name a symbol.

The tell that you are in this failure mode: you found one such line **by reading**, fixed it, and did not widen your sweep pattern to the class of defect you had just discovered. Turn every mechanism-bug you find by hand into a grep before moving on.

Re-verify every anchor this sweep touches against the **vendored tree**, never `node_modules` — the installed copy's publish-time TSDoc shifts line numbers even when the symbol itself is unchanged, so a line that still resolves in `node_modules` is not evidence the vendored-tree anchor still holds.

## Red flags

Stop if you catch yourself doing any of these. Each has happened.

- **Editing a skill to match a doc passage** when the claim is about runtime behaviour. That is the original error, repeated.
- **"Fixing" something already correct.** During the `config-file` cycle two agents nearly re-exported a deliberately-deleted internal symbol onto the public API because they trusted a stale reference over the current tree. Read the current code before you believe a ticket.
- **Widening a suppression to make a gate green.** The `_base` suppression in the bundler's defaults is narrow and four packages depend on it staying narrow.
- **Spreading `.repos/effect` across the plugin.** While the plugin is dogfooded from this repo alone, its agents and skills *may* assume the vendored tree — but only **two** files may name the path, for two different reasons, and everything else consults the skill:
  - `plugin/skills/effect/references/source-lookup.md` — resolves the ladder, so it owns the path for *reading*.
  - `plugin/hooks/session-start/orientation.sh`, the one SessionStart script both hosts run — reports the vendored-source posture and tells a repo that has no vendored tree where to put one, so it owns the path for *bootstrapping*. A hook that could not name the destination could not do its job.

  Any **third** hardcoded reference is the drift this red flag is about; collapse it into one of those two. See [pre-publish debt](#pre-publish-debt).
- **Trusting a green build you did not run correctly.** A turbo cache hit replays the previous run's log and `issues.json` verbatim, so build through `pnpm build --filter <pkg>` and check that `dist/prod/issues.json`'s `generatedAt` postdates the edit.
- **Pointing a *writing* tool at the vendored tree.** `${CLAUDE_PROJECT_DIR}/.repos/effect` is read-only reference. On 2026-07-09, running `markdownlint-cli2` against it — merely to *check* whether it was excluded — silently rewrote 19 files, among them `migration/services.md` and `migration/forking.md`, because the repo's markdownlint config sets `"fix": true`. A corrupted rung-1 source is undetectable by reading it. If you must confirm the tree is untouched, `savvy repos status` (or the `repos_inspect` MCP tool) reports per-repo dirtiness. The fs and Bash guards now deny writes into `.repos/**` outright, but the status check remains the way to *verify*.

## Pre-publish debt

**Status: discharged 2026-07-09 ([#20](https://github.com/spencerbeggs/effected/issues/20)).** Kept here because the invariants below still need holding.

The plugin is currently loaded only from this repo (`claude --plugin-dir plugin`), so `${CLAUDE_PROJECT_DIR}/.repos/effect` resolves. That substitution points at the **consuming project's** root — today the same directory, but not once the plugin is published elsewhere.

The `effect` skill's source-lookup page now resolves an ordered ladder: `$EFFECT_SMOL_SRC` override → the vendored tree → `node_modules/effect/src` → hard failure. Two facts settled it, and the second corrects what this section used to claim:

- **`effect` publishes its source.** Its `files` array is `["src/**/*.ts", "dist/**/*.js", …]`, so every consumer has the complete v4 TypeScript source, `internal/` implementations included — not merely `.d.ts`. Rung 2 survives publication at full fidelity **for existence and signature**. **Line numbers do not**: npm's publish step adds TSDoc the vendored tag does not carry, so most modules diverge in total line count between the two trees, and a declaration further into a file lands at a different line in each. `node_modules/effect/src/Context.ts:65` happens to still match the vendored tree at that early line, but that is a property of *this* declaration's position, not a guarantee — settle any other anchor by symbol name in `node_modules`, never by assuming the line survived.
- **Rung 1 does not survive.** No `migration/`, `ai-docs/`, or `LLMS.md` ships in the package. The ladder announces this and sends the reader to rung 2, rather than papering over it.

**The version gate is the load-bearing line.** `effect@3` *also* ships `src/`, so a bare `require.resolve` from the workspace root returns a complete, confident, wrong rung-2 source. The resolver must **refuse** a non-`4.*` resolution, not report it — a printed version is a version a reader skims past. This was caught by running the resolver's own control (no tree + only v3 resolvable → must exit 1, must not serve v3), which the first draft failed.

Two invariants remain this skill's to keep:

1. Keep the path in the two files that own it — the `effect` skill's source-lookup page (reading) and the session-start hook (bootstrapping). Every **agent** (`${CLAUDE_PROJECT_DIR}/plugin/agents/*.md`) must name the ladder and never the directory, and no skill file but that page may name it:

   ```bash
   # Agents never name the path.
   test -z "$(grep -rl '\.repos/effect' plugin/agents/ 2>/dev/null)"
   # Exactly one skill file names it.
   test "$(grep -rl '\.repos/effect' plugin/skills/ | wc -l)" -eq 1
   ```

   The hook's own bats suite (`__test__/session-start-orientation.bats`) exercises the path, so it appears there too; that is the test of the owner, not a third owner.

2. **Never trade the loud failure for a quiet fallback.** Every step of the ladder resolves to a version-exact source tree or does not resolve; no step resolves to recollection. Silent degradation to v3 memory is the precise failure the plugin exists to prevent, and it is indistinguishable from success.

## Where things are

- Skills under maintenance: the routers `plugin/skills/*/SKILL.md` and their pages under `plugin/skills/*/references/`
- Migration ledger and retractions: `.superpowers/sdd/progress.md`
- Vendored v4 source, pinned to the tag of the catalog's `effect` entry: `.repos/effect`, a git submodule managed by the silk repos tooling (see `.claude/design/effected/architecture.md`)
- Migration notes (rung 1): `.repos/effect/migration/*.md`
- Design record for this loop: `okf/modules/ai-plugin.md` and `okf/conventions/evidence-ladder.md`

When the catalog's `effect` entry bumps, the vendored tree is re-pinned **in the same commit** so the two never drift: `savvy repos pin effect effect@<new-tag>` (or the `repos_manage` MCP tool, `action:"pin"`). The pin stages the gitlink and manifest and returns a ready-made commit message; fold it into the catalog-bump commit and review any `staleNoteIds` it flags. On a fresh clone or new worktree the checkout is empty until `savvy repos sync` runs.
