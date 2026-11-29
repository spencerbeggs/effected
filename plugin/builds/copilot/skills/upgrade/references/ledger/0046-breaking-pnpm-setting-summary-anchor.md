---
id: "0046"
title: "@effected/pnpm: PnpmSetting gains a required summary and an Option anchor, and the settings catalog follows pnpm 12.24.0's union shapes and locations"
kind: breaking
shows: typed
applies:
  "@effected/pnpm": ">=0.2.0"
detect: ["PnpmSettingsCatalog", "@effected/pnpm/settings", "PnpmSetting<"]
closes: ["#1465"]
changesets: ["short-settings-summarize", "breaking-floor-effected-lockfiles"]
---

The `PnpmSetting` shape served by `@effected/pnpm/settings` changed, and the catalog was reconciled with pnpm 12.24.0.

- `anchor` is an `Option<string>`, not a string. Code that tested `anchor === ""` or concatenated it into a URL fails to compile: map over the option instead. A setting pnpm's docs give no heading (a deprecated spelling, a flag-only setting) is `None`.
- The anchor is `<page>#<heading id>` relative to the docs root, and the page is not always under `settings/` (`workspaces#linkworkspacepackages`, `cli/init#initversion`). Prefix `https://pnpm.io/` to build a link; drop any code that prepended `settings/` itself.
- `summary` is a new required field: one plain-text sentence, no markdown, at most 120 characters, ending with a period. A hand-built `PnpmSetting` (a test fake) fails to compile until it adds one. Use `summary` rather than stripping markdown from `description` for a table, a completion list or a hover.
- The value types of `catalog`, `overrides`, `permissions` and `nodeLinker` are unions that accept pnpm 12's second form: `catalog` is the map or `{ entries, mode?, defaultSaveTarget?, unused? }`; `overrides` and `permissions` are the map or `{ rules, unused? }`; `nodeLinker` is a linker name or an object tagged by `type` with that linker's options. Code that read one of these through `PnpmSettingsCatalog.read` or `PnpmSettingType` as a plain record or string fails to compile: narrow on the form first.
- `read` no longer answers a value from the global `config.yaml` for 29 settings pnpm 12 reads only from `pnpm-workspace.yaml` or the environment (among them `catalogMode`, `catalogPrune`, `cleanupUnusedCatalogs`, `peerDependencyRules`, `patchesDir`, `lockfileDir`, `workspaceConcurrency`, the audit and update settings). A global value for one of them is now ignored, as pnpm ignores it. The compiler does not find this half: a test that seeded the global file for one of them sees `None`; move the value to the workspace file or the environment. `blockExoticSubdeps` and `excludeLinksFromLockfile` are now read from the global file.
- New entries: `access`, `editor` (global file and `PNPM_CONFIG_EDITOR` only), `globalPackagesConfig` (global only), `referenceTime` and `warnUnusedOverrides`; `VersioningConfig` gains an optional `includePrivatePackages`. A record keyed by `PnpmSettingName` that must cover every setting fails to compile until it adds them.
- New: `PnpmSettingsCatalog.workspaceFileSettings` (the set of settings `pnpm-workspace.yaml` can set, derived from `locations`) and `PnpmSettingsCatalog.isWorkspaceFileSetting(key)`, a guard safe to pass point-free to `filter`. Replace a hand-kept list of workspace-file keys, or a filter over `locations.includes("workspace")`, with them.

`@effected/lockfiles` 0.28.0 peers on this `@effected/pnpm` release, so move both in one install.

Check the shapes against the installed `.d.ts`.
