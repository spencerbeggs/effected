---
"@effected/ai-plugins": patch
---

## Documentation

- The `effected-packages` references cover the new kit surface: `MemoryFileSystem.spiesWith` and `recorder({ onCall })`; the `AtomicFile` checks' `wouldResolve`, `danglingLink`, `Absent` answer and required `Confined.root`; the pnpm settings catalog's `summary`, `Option` anchors, workspace-file set, pnpm 12.24.0 union shapes, new settings and read locations; and the section-form `catalog` and `overrides` in `@effected/workspaces`.
- The `@effected/config-file` reference covers `MergeStrategy.overlay`, `ConfigResolver.localOverlay` and its `localPath` option, `ConfigValidationError.origins`, the per-file save, each overlay source's `document`, `ConfigMerge.originOf` and `ConfigFile.readAll`.
- The `@effected/git` reference covers `GitRemote.parseIdentity` with exact `owner/name` shorthand, the `foldCase`, `strict` and `minSegments` options, the one trailing `/` that `strict` accepts on a URL or scp form, and the empty-dot-label host rule. It also covers `GitRef` with its reusable `branchNameCheck` and `tagNameCheck` filters, and why their annotations survive into JSON Schema. It documents `clone`, `aheadBehind`, `workTreeState`, `submoduleState`, `mergeFastForward` and `FastForwardRefusedError`, `infoExcludeList` and `infoExcludeAdd`, `sparseCheckoutList` and `sparseCheckoutSet`'s result, `submoduleAdd`'s `branch` and `name`, and `commitsThatAdd`. It describes `GitCommandError.access` and the never-prompt rule. For `GitRunOptions.untrusted` and `unset` it gives the mode's cost, the rule against wrapping `add`, `commit` or `checkout` when the repository's filters are needed, and how keys containing `=` are covered. It covers the `@effected/git/testing` `GitFixture`, with the branch named in its empty-commit error and `recordSpawns`. Its member counts are corrected.
- The `building-schemastore-schemas` skill and its references, the `effected-packages` `cli` and `schemastore` references, and the schema guidance in `design-patterns`, `actions-inputs-outputs`, `bootstrapping-an-action` and `effect-v4-cli` teach per-schema drift rules in place of the removed `published` flag:
  - the `open`, `semantic` and `strict` presets, and the `write`, `bump` and `refuse` actions;
  - `--drift`, `--allow` and `--force`;
  - the migration from `published`;
  - the refusal of a contract change to an unversioned schema under the default;
  - the `[rules …]` report lines;
  - the lifecycle from `"open"` to `"semantic"`;
  - the `DocumentDiff.changes` keyword list.
- The `effect-v4-schema` skill corrects the custom-filter annotation footgun. A filter given `toJsonSchema: () => [{}, true]` keeps annotations added in either order. Without that callback, an annotation on the filter or added after it is dropped from the output.
- The upgrade ledger records all three rounds' changes for downstream projects:
  - Breaks: the `AtomicFile` absent-target answers and required `Confined.root` (0045), the `PnpmSetting` shape and the pnpm 12.24.0 catalog (0046), the `@effected/git` typed breaks (0047), `ConfigSaveError` gaining `ConfigFileReadError` (0050).
  - Adoptions: `GitRemote.parseIdentity` (0048), `MemoryFileSystem.spiesWith` (0049), the config overlay with its provenance and `readAll` (0051), checkout mounting and state (0052), untrusted-repository reads (0053), `GitRef` and its filters (0054), `GitFixture` and `recordSpawns` (0055).
  - The schemastore drift rules: the config migration from `published` (0056), the refused contract change to an unversioned schema (0057), the `DriftPolicy` and `SchemaTarget` API (0058), and the reports' `rules` and `action` (0059).
  - The keyword change list (0060).
- The construct index lists the new constructs.
- The `effect-v4-services-layers` skill now says near the top that a service tag is yielded directly and has no `.asEffect()`. Calling it reports TS2339 and leaves the yielded value untyped. The `effect-api-extractor-bases` entry-points reference gives two more fixes for `ae-unresolved-link` on a second entry point: skip the re-export, or type the member structurally, as `GitFixture.runOptions` does.
