---
"@effected/ai-plugins": patch
---

## Documentation

- The `effected-packages` references cover the new kit surface: `MemoryFileSystem.spiesWith` and `recorder({ onCall })`; the `AtomicFile` checks' `wouldResolve`, `danglingLink`, `Absent` answer and required `Confined.root`; the pnpm settings catalog's `summary`, `Option` anchors, workspace-file set, pnpm 12.24.0 union shapes, new settings and read locations; the section-form `catalog` and `overrides` in `@effected/workspaces`; `MergeStrategy.overlay`, `ConfigResolver.localOverlay`, `ConfigValidationError.origins` and the per-file save in `@effected/config-file`.
- The `@effected/git` reference covers `GitRemote.parseIdentity` with exact `owner/name` shorthand, the `foldCase`, `strict` and `minSegments` options and the empty-dot-label host rule; `GitRef`; `clone`, `aheadBehind`, `workTreeState`, `submoduleState`, `mergeFastForward` and `FastForwardRefusedError`, `infoExcludeList`/`infoExcludeAdd`, `sparseCheckoutList` and `sparseCheckoutSet`'s result, `submoduleAdd`'s `branch` and `name`, `commitsThatAdd`; `GitCommandError.access` and the never-prompt rule; `GitRunOptions.untrusted` and `unset`; and the `@effected/git/testing` `GitFixture`. Its member counts are corrected.
- The upgrade ledger records the round's changes for downstream projects: the `AtomicFile` absent-target answers and required `Confined.root` (0045), the `PnpmSetting` shape and the pnpm 12.24.0 catalog (0046), the `@effected/git` typed breaks (0047), `GitRemote.parseIdentity` (0048), `MemoryFileSystem.spiesWith` (0049), `ConfigSaveError` gaining `ConfigFileReadError` (0050), and adoptions for the config overlay (0051), checkout mounting and state (0052), untrusted-repository reads (0053), `GitRef` (0054) and `GitFixture` (0055).
- The construct index lists the new constructs.
