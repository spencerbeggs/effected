---
"@effected/ai-plugins": patch
---

## Documentation

- The `effected-packages` references cover the new kit surface: `MemoryFileSystem.spiesWith` and `recorder({ onCall })`; the `AtomicFile` checks' `wouldResolve`, `danglingLink`, `Absent` answer and required `Confined.root`; the pnpm settings catalog's `summary`, `Option` anchors, workspace-file set, pnpm 12.24.0 union shapes, new settings and read locations; and the section-form `catalog` and `overrides` in `@effected/workspaces`.
- The `@effected/config-file` reference covers `MergeStrategy.overlay`, `ConfigResolver.localOverlay` and its `localPath` option, `ConfigValidationError.origins`, the per-file save, each overlay source's `document`, `ConfigMerge.originOf` and `ConfigFile.readAll`.
- The `@effected/git` reference covers `GitRemote.parseIdentity` with exact `owner/name` shorthand, the `foldCase`, `strict` and `minSegments` options, the one trailing `/` that `strict` accepts on a URL or scp form, and the empty-dot-label host rule. It also covers `GitRef` with its reusable `branchNameCheck` and `tagNameCheck` filters, and why their annotations survive into JSON Schema. It documents `clone`, `aheadBehind`, `workTreeState` with its in-progress `operation`, `followState` and `FollowState`, `submoduleState`, `mergeFastForward` with `FastForwardRefusedError` and `OperationInProgressError`, the `FileSystem` and `Path` those two members now need, `infoExcludeList` and `infoExcludeAdd`, `sparseCheckoutList` and `sparseCheckoutSet`'s result, `submoduleAdd`'s `branch` and `name`, and `commitsThatAdd`. It describes `GitCommandError.access`, with an HTTP 403 read as `"authentication"`, and the never-prompt rule. It documents the `ext::` and `fd::` refusal on the members that take an address, and the opt-in through run-option `config`. For `GitRunOptions.untrusted` it states what reads get, the write-safe subset mutating members get, and what neither covers. It covers the cost, the rule for filters only the repository defines, and how keys containing `=` are covered. It explains `{ reuse: "scope" }`: nesting only narrows, any mutating member clears its own scope and every enclosing one, and `layerRunOptions` refuses it. It also covers `unset`. It covers the `@effected/git/testing` `GitFixture`, with the branch named in its empty-commit error, `recordSpawns`, and the `recorder()` double with its outermost-provide rule. Its member counts are corrected to 95 members and 94 `GitCommand` constructors.
- The `building-schemastore-schemas` skill and its references, the `effected-packages` `cli` and `schemastore` references, and the schema guidance in `design-patterns`, `actions-inputs-outputs`, `bootstrapping-an-action` and `effect-v4-cli` teach per-schema drift rules in place of the removed `published` flag:
  - the `open`, `semantic` and `strict` presets, and the `write`, `bump` and `refuse` actions;
  - `--drift`, `--allow` and `--force`;
  - the migration from `published`;
  - the refusal of a contract change to an unversioned schema under the default;
  - the pipeline's `drift: "enforce" | "report"` guard, `SchemaChangeRefusedError` and `RefusedSchemaChange`;
  - the `[rules …]` report lines;
  - the lifecycle from `"open"` to `"semantic"`;
  - the `DocumentDiff.changes` keyword list.
- The `effect-v4-schema` skill corrects the custom-filter annotation footgun. A filter given `toJsonSchema: () => [{}, true]` keeps annotations added in either order. Without that callback, an annotation on the filter or added after it is dropped from the output.
- The upgrade ledger records all three rounds' changes for downstream projects:
  - Breaks: the `AtomicFile` absent-target answers and required `Confined.root` (0045), the `PnpmSetting` shape and the pnpm 12.24.0 catalog (0046), the `@effected/git` typed breaks (0047), `ConfigSaveError` gaining `ConfigFileReadError` (0050), and `ext::` and `fd::` refused by default on the `@effected/git` members that take an address (0061).
  - Adoptions: `GitRemote.parseIdentity` (0048), `MemoryFileSystem.spiesWith` (0049), the config overlay with its provenance and `readAll` (0051), checkout mounting, state and `followState` (0052), untrusted-repository reads, writes and scope reuse (0053), `GitRef` and its filters (0054), `GitFixture`, `recordSpawns` and `recorder` (0055).
  - The schemastore drift rules: the config migration from `published` (0056), the refused contract change to an unversioned schema (0057), the `DriftPolicy` and `SchemaTarget` API with the renamed pipeline guard, its error and its target (0058), and the reports' `rules` and `action` (0059).
  - The keyword change list (0060).
- The construct index lists the new constructs.
- The `effect-v4-services-layers` skill now says near the top that a service tag is yielded directly and has no `.asEffect()`. Calling it reports TS2339 and leaves the yielded value untyped. The `effect-api-extractor-bases` entry-points reference gives two more fixes for `ae-unresolved-link` on a second entry point: skip the re-export, or type the member structurally, as `GitFixture.runOptions` does.
