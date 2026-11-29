---
id: "0046"
title: "@effected/pnpm: PnpmSetting gains a required summary, and anchor becomes an Option of a docs-relative page#id"
kind: breaking
shows: typed
applies:
  "@effected/pnpm": ">=0.2.0"
detect: ["PnpmSettingsCatalog", "@effected/pnpm/settings", "PnpmSetting<"]
closes: ["#1465"]
changesets: ["short-settings-summarize", "breaking-floor-effected-lockfiles"]
---

The `PnpmSetting` shape served by `@effected/pnpm/settings` changed in two ways.

- `anchor` is an `Option<string>`, not a string. Code that tested `anchor === ""` or concatenated it into a URL fails to compile: map over the option instead. A setting pnpm's docs give no heading (a deprecated spelling, a flag-only setting) is `None`.
- The anchor is `<page>#<heading id>` relative to the docs root, and the page is not always under `settings/` (`workspaces#linkworkspacepackages`, `cli/init#initversion`). Prefix `https://pnpm.io/` to build a link; drop any code that prepended `settings/` itself.
- `summary` is a new required field: one plain-text sentence, no markdown, at most 120 characters, ending with a period. A hand-built `PnpmSetting` (a test fake) fails to compile until it adds one. Use `summary` rather than stripping markdown from `description` for a table, a completion list or a hover.
- New: `PnpmSettingsCatalog.workspaceFileSettings` (the set of settings `pnpm-workspace.yaml` can set, derived from `locations`) and `PnpmSettingsCatalog.isWorkspaceFileSetting(key)`, a guard safe to pass point-free to `filter`. Replace a hand-kept list of workspace-file keys, or a filter over `locations.includes("workspace")`, with them.

`@effected/lockfiles` 0.28.0 peers on this `@effected/pnpm` release, so move both in one install.

Check the shapes against the installed `.d.ts`.
