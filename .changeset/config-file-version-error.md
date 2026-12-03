---
"@effected/config-file": minor
---

## Breaking Changes

### The default `VersionAccess` fails with `ConfigVersionError`

The default `VersionAccess` used to fail with the global `Error` when a document was not an object or had no version. It now fails with the new exported `ConfigVersionError`, a tagged error whose `reason` is `"not-an-object"` or `"missing-version"`. Messages are unchanged.

The visible effect is on `ConfigMigrationError`: when its phase is `read-version`, its `cause` is now a `ConfigVersionError`. The `VersionAccess` interface is unchanged, so a custom implementation is unaffected.

**Migration:** code that checked `cause instanceof Error` for this case still passes, but code that matched on the cause's identity should test for `ConfigVersionError` and branch on `reason`.
