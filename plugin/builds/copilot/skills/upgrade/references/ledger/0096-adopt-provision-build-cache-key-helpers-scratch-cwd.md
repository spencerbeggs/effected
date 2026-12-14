---
id: "0096"
title: "github-actions: ToolInstaller.provisionBuild and the integrity-record helpers, non-throwing CacheKey helpers, ChildSpawn.isolated scratchCwd, and outbound HTTP metrics"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.45.0"
detect: ["MAX_KEY_LENGTH", "withRestoreDepths\\(\\[[0-9]+\\]\\)", "integrityRecordName", "ChildSpawn\\.isolated", "CacheKey\\.digest\\(JSON\\.stringify", "TracerPropagationEnabled"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["sturdy-tools-build-inplace"]
closes: [1572, 1686, 1701, 1706]
---

`@effected/github-actions` adds surfaces that replace code an action may have written itself. Nothing breaks if you do not adopt them.

- **`ToolInstaller.provisionBuild(options)`** runs your `build` effect at the cache entry's final path, so a prefix compiled into the output stays true. It checks the binary, writes the integrity record last, answers a hit on the next call, and rolls the entry back, best-effort, when the build fails or is interrupted; a rollback that cannot finish logs a warning naming the stranded `.staging-*` path, and the call still fails with the build's own error. Two concurrent builds of the same tool, version and arch are unsupported, so serialize them. `ProvisionBuildOptions` names `tool`, `version`, `binDir`, `binary` or `requires`, and `build`. Replace a tool tree kept under your own name in the tool cache, with its own completeness mark, by it. The kit never writes or reads a `.complete` marker.
- **`ToolInstaller.integrityRecord(sha256)` and `writeIntegrityRecord`** encode and write the integrity record for a tool's own layout. Replace a hand-built `{ package: "sha256.<hex>" }` file written beside `integrityRecordName`.
- **`CacheKey.maxLength`** is the longest key the service accepts, **`CacheKey.fromSegments`** answers a `Result` instead of throwing, **`key.rung(depth)`** builds one rung of the restore ladder, and **`CacheKey.digest`** accepts a plain object and hashes its key-sorted JSON. Replace a mirrored 512 limit, a throwaway key built only to read one rung from `withRestoreDepths([n])`, and a digest over a hand-sorted `JSON.stringify`.
- **`ChildSpawn.isolated` takes `scratchCwd: true`** to run the child in a fresh, empty working directory removed with the rest of its throwaway files. Replace a `makeTempDirectory` made in the same scope only to pass as `cwd`.
- **The kit's own HTTP clients** (cache, artifact, blob store, tool downloads, OIDC) record `effected.github_actions.http.requests`, `.duration` and `.retries`, and send no trace context to those third parties. Drop a wrapper that disabled `TracerPropagationEnabled` around them, and add the family to a dashboard if you chart outbound HTTP.

Check each shape against the installed `.d.ts`.
