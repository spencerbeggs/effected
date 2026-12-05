---
id: "0026"
title: "Every kit span is renamed to effected.<package>.<Module>.<operation>"
kind: breaking
shows: behavioural
applies:
  "@effected/app": ">=0.42.0"
  "@effected/bun": ">=0.3.0"
  "@effected/bundler": ">=0.10.0"
  "@effected/changesets": ">=0.15.0"
  "@effected/cli": ">=0.37.0"
  "@effected/commands": ">=0.24.0"
  "@effected/config-file": ">=0.37.0"
  "@effected/crypto": ">=0.9.0"
  "@effected/engine": ">=0.24.0"
  "@effected/env": ">=0.15.0"
  "@effected/files": ">=0.10.0"
  "@effected/git": ">=0.41.0"
  "@effected/github": ">=0.37.0"
  "@effected/github-actions": ">=0.40.0"
  "@effected/glob": ">=0.25.0"
  "@effected/images": ">=0.12.0"
  "@effected/jsonc": ">=0.27.0"
  "@effected/jsonl": ">=0.22.0"
  "@effected/jwt": ">=0.13.0"
  "@effected/kit": ">=0.18.0"
  "@effected/lockfiles": ">=0.30.0"
  "@effected/lsp": ">=0.12.0"
  "@effected/markdown": ">=0.37.0"
  "@effected/markdown-lint": ">=0.5.0"
  "@effected/mcp-kit": ">=0.19.0"
  "@effected/npm": ">=0.37.0"
  "@effected/oidc": ">=0.7.0"
  "@effected/package-json": ">=0.35.0"
  "@effected/pnpm": ">=0.4.0"
  "@effected/runtimes": ">=0.21.0"
  "@effected/s3": ">=0.4.0"
  "@effected/sbom": ">=0.23.0"
  "@effected/schema-org": ">=0.17.0"
  "@effected/schemastore": ">=0.37.0"
  "@effected/semver": ">=0.26.0"
  "@effected/shell": ">=0.5.0"
  "@effected/spdx": ">=0.22.0"
  "@effected/store": ">=0.27.0"
  "@effected/templates": ">=0.23.0"
  "@effected/toml": ">=0.24.0"
  "@effected/tsconfig-json": ">=0.28.0"
  "@effected/walker": ">=0.35.0"
  "@effected/webhooks": ">=0.8.0"
  "@effected/workspaces": ">=0.51.0"
  "@effected/xdg": ">=0.30.0"
  "@effected/yaml": ">=0.33.0"
detect:
  - "getFinishedSpans|InMemorySpanExporter"
  - "span\\.(name|attributes)|spans?\\.find\\("
  - "effected\\.(action|package|schema)\\.(init|execute|runOnce|validate)"
exclude:
  - "**/dist/**"
changesets: ["kit-telemetry-bun", "kit-telemetry-bundler", "kit-telemetry-changesets", "kit-telemetry-cli", "kit-telemetry-commands", "kit-telemetry-config-file", "kit-telemetry-crypto", "kit-telemetry-engine", "kit-telemetry-env", "kit-telemetry-files", "kit-telemetry-git", "kit-telemetry-github", "kit-telemetry-github-actions", "kit-telemetry-glob", "kit-telemetry-images", "kit-telemetry-jsonc", "kit-telemetry-jsonl", "kit-telemetry-jwt", "kit-telemetry-kit", "kit-telemetry-lockfiles", "kit-telemetry-lsp", "kit-telemetry-markdown", "kit-telemetry-markdown-lint", "kit-telemetry-mcp-kit", "kit-telemetry-npm", "kit-telemetry-oidc", "kit-telemetry-package-json", "kit-telemetry-pnpm", "kit-telemetry-runtimes", "kit-telemetry-s3", "kit-telemetry-sbom", "kit-telemetry-schema-org", "kit-telemetry-schemastore", "kit-telemetry-semver", "kit-telemetry-shell", "kit-telemetry-spdx", "kit-telemetry-store", "kit-telemetry-templates", "kit-telemetry-toml", "kit-telemetry-tsconfig-json", "kit-telemetry-walker", "kit-telemetry-webhooks", "kit-telemetry-workspaces", "kit-telemetry-xdg", "kit-telemetry-yaml", "breaking-floor-effected-app"]
---

Every span the kit emits is renamed from `Module.operation` to `effected.<package>.<Module>.<operation>`, where `<package>` is the package name with `-` written `_`: `Git.show` is now `effected.git.Git.show`, `ConfigFile.loadFrom` is `effected.config_file.ConfigFile.loadFrom`, `ActionCache.save` is `effected.github_actions.ActionCache.save`. The compiler sees none of this; a test, a dashboard or a sampling rule does.

- **Find every place that matches a kit span by name** (tests that capture spans, collector and sampler rules, dashboards, alerts, log queries) and prefix the old name with the package segment. The plugin's span index under the `effected-packages` skill lists every span per package, and the `telemetry` skill covers the rest.
- **The `effected` tool's command spans changed shape, not only prefix**: `effected.action.init` is `effected.cli.ActionExecuteInit.executeInit`, `effected.action.execute` and `effected.package.execute` are `effected.cli.ActionExecute.execute` and `effected.cli.PackageExecute.execute`, the two `runOnce` spans are `effected.cli.ActionExecute.runOnce` and `effected.cli.PackageExecute.runOnce`, and `effected.schema.execute` and `effected.schema.validate` are `effected.cli.SchemaExecute.execute` and `effected.cli.SchemaValidate.runValidate`.
- **Some detail spans now declare the `Debug` level**: the tool's two `runOnce` spans, the engine's `Runner.syncFile` and `Runner.syncCatalog`, the JWKS fetch, `ChangelogInfo.batch` in `@effected/github` and the workspaces source walk. Under a trace level of `Info` or above they are unsampled, so a test or a dashboard that expected them under such a level sees nothing.
- **`@effected/app` requires the new minors of its peers**: `@effected/config-file`, `glob`, `jsonc`, `store`, `toml`, `walker`, `xdg` and `yaml`. Move them in the same install as `@effected/app`.

The search finds code that reads span names or attributes; read each hit for a kit span name. Attribute keys moved too, in a separate entry.
