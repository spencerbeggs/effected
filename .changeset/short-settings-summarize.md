---
"@effected/pnpm": minor
---

## Breaking Changes

These change the `PnpmSetting` shape served by `@effected/pnpm/settings`.

- `PnpmSetting.summary` is a new required field. Code that builds a `PnpmSetting` value itself must supply it.
- `PnpmSetting.anchor` is now `Option<string>` instead of `string`. A setting that pnpm's docs give no heading is `Option.none()`, where it used to be `""`.
- An anchor is a page and heading relative to the docs root, and the page is not always under `settings/` (for example `workspaces#linkworkspacepackages` or `cli/init#initversion`). Prefix `https://pnpm.io/` to build a link.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
import { Option } from "effect";

const link = Option.map(
  PnpmSettingsCatalog.entries.fetchRetries.anchor,
  (anchor) => `https://pnpm.io/${anchor}`,
);
```

## Features

- Every setting has a `summary`: one plain-text sentence of at most 120 characters, for a table or a completion list. `description` stays as pnpm's markdown.
- Many settings that had an empty anchor now link to pnpm's docs.
- `PnpmSettingsCatalog.workspaceFileSettings` lists the settings pnpm reads from `pnpm-workspace.yaml`, and `PnpmSettingsCatalog.isWorkspaceFileSetting(key)` tests a key read from a file.

```ts
import { PnpmSettingsCatalog } from "@effected/pnpm/settings";

const keys = ["nodeLinker", "stateDir", "notASetting"];
keys.filter(PnpmSettingsCatalog.isWorkspaceFileSetting);
// ["nodeLinker"]
```
