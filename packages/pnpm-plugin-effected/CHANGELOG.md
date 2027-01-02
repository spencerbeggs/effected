# @effected/pnpm-plugin-effect

## 0.33.3

### Maintenance

#### Updates 55 catalog:effected versions

- `@effected/app` ^0.53.1 -> ^0.53.2 (peer ^0.53.0)
- `@effected/bun` ^0.4.1 -> ^0.4.2 (peer ^0.4.0)
- `@effected/bundler` ^0.16.1 -> ^0.17.0 (peer ^0.17.0)
- `@effected/changesets` ^0.27.1 -> ^0.27.2 (peer ^0.27.0)
- `@effected/cli` ^0.41.1 -> ^0.41.2 (peer ^0.41.0)
- `@effected/cli-kit` ^0.45.1 -> ^0.45.2 (peer ^0.45.0)
- `@effected/commands` ^0.31.1 -> ^0.31.2 (peer ^0.31.0)
- `@effected/config-file` ^0.47.1 -> ^0.47.2 (peer ^0.47.0)
- `@effected/crypto` ^0.12.1 -> ^0.12.2 (peer ^0.12.0)
- `@effected/engine` ^0.30.1 -> ^0.30.2 (peer ^0.30.0)
- `@effected/env` ^0.16.1 -> ^0.16.2 (peer ^0.16.0)
- `@effected/facts` ^0.2.3 -> ^0.2.4 (peer ^0.2.0)
- `@effected/files` ^0.18.1 -> ^0.18.2 (peer ^0.18.0)
- `@effected/git` ^0.51.1 -> ^0.51.2 (peer ^0.51.0)
- `@effected/github` ^0.47.1 -> ^0.47.2 (peer ^0.47.0)
- `@effected/github-actions` ^0.47.1 -> ^0.47.2 (peer ^0.47.0)
- `@effected/github-commands` ^0.11.2 -> ^0.11.3 (peer ^0.11.0)
- `@effected/glob` ^0.28.1 -> ^0.28.2 (peer ^0.28.0)
- `@effected/http` ^0.1.4 -> ^0.1.5 (peer ^0.1.0)
- `@effected/images` ^0.14.1 -> ^0.14.2 (peer ^0.14.0)
- `@effected/jsonc` ^0.28.1 -> ^0.28.2 (peer ^0.28.0)
- `@effected/jsonl` ^0.23.1 -> ^0.23.2 (peer ^0.23.0)
- `@effected/jwt` ^0.14.1 -> ^0.14.2 (peer ^0.14.0)
- `@effected/kit` ^0.26.1 -> ^0.26.2 (peer ^0.26.0)
- `@effected/lockfiles` ^0.39.1 -> ^0.39.2 (peer ^0.39.0)
- `@effected/lsp` ^0.17.1 -> ^0.17.2 (peer ^0.17.0)
- `@effected/manifest` ^0.3.1 -> ^0.3.2 (peer ^0.3.0)
- `@effected/markdown` ^0.46.1 -> ^0.46.2 (peer ^0.46.0)
- `@effected/mcp` ^0.22.1 -> ^0.22.2 (peer ^0.22.0)
- `@effected/mcp-kit` ^0.27.1 -> ^0.27.2 (peer ^0.27.0)
- `@effected/memfs` ^0.38.1 -> ^0.38.2 (peer ^0.38.0)
- `@effected/npm` ^0.42.1 -> ^0.42.2 (peer ^0.42.0)
- `@effected/oauth` ^0.3.1 -> ^0.3.2 (peer ^0.3.0)
- `@effected/package-json` ^0.38.1 -> ^0.38.2 (peer ^0.38.0)
- `@effected/plugin` ^0.20.1 -> ^0.20.2 (peer ^0.20.0)
- `@effected/pnpm` ^0.11.1 -> ^0.11.2 (peer ^0.11.0)
- `@effected/runtimes` ^0.26.1 -> ^0.26.2 (peer ^0.26.0)
- `@effected/s3` ^0.5.1 -> ^0.5.2 (peer ^0.5.0)
- `@effected/sbom` ^0.25.1 -> ^0.26.0 (peer ^0.26.0)
- `@effected/schema-org` ^0.18.1 -> ^0.18.2 (peer ^0.18.0)
- `@effected/schemastore` ^0.39.1 -> ^0.39.2 (peer ^0.39.0)
- `@effected/semver` ^0.27.1 -> ^0.27.2 (peer ^0.27.0)
- `@effected/shell` ^0.8.1 -> ^0.8.2 (peer ^0.8.0)
- `@effected/source` ^0.6.1 -> ^0.7.0 (peer ^0.7.0)
- `@effected/spdx` ^0.23.1 -> ^0.23.2 (peer ^0.23.0)
- `@effected/store` ^0.28.1 -> ^0.28.2 (peer ^0.28.0)
- `@effected/telemetry` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/templates` ^0.25.1 -> ^0.25.2 (peer ^0.25.0)
- `@effected/toml` ^0.26.1 -> ^0.26.2 (peer ^0.26.0)
- `@effected/tsconfig-json` ^0.34.1 -> ^0.34.2 (peer ^0.34.0)
- `@effected/walker` ^0.41.1 -> ^0.41.2 (peer ^0.41.0)
- `@effected/webhooks` ^0.9.1 -> ^0.9.2 (peer ^0.9.0)
- `@effected/workspaces` ^0.54.1 -> ^0.54.2 (peer ^0.54.0)
- `@effected/xdg` ^0.40.1 -> ^0.40.2 (peer ^0.40.0)
- `@effected/yaml` ^0.36.1 -> ^0.36.2 (peer ^0.36.0) [#1861][#1861]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

## 0.33.2

### Bug Fixes

- Installing a kit package through the catalogs works again. 0.33.1 named versions that were never published, so an install stopped with `ERR_PNPM_NO_MATCHING_VERSION`. [#1854][#1854]

### Maintenance

#### Updates 7 catalog:effected versions

- `@effected/facts` ^0.2.2 -> ^0.2.3 (peer ^0.2.0)
- `@effected/github-commands` ^0.11.1 -> ^0.11.2 (peer ^0.11.0)
- `@effected/github-references` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)
- `@effected/manifest` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/memfs` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/source` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/telemetry` ^0.2.0 -> ^0.1.1 (peer ^0.1.0)
- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.33.1

### Maintenance

#### Updates 52 catalog:effected versions

- `@effected/app` ^0.53.0 -> ^0.53.1 (peer ^0.53.0)
- `@effected/bun` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/bundler` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)
- `@effected/changesets` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/cli` ^0.41.0 -> ^0.41.1 (peer ^0.41.0)
- `@effected/cli-kit` ^0.45.0 -> ^0.45.1 (peer ^0.45.0)
- `@effected/commands` ^0.31.0 -> ^0.31.1 (peer ^0.31.0)
- `@effected/config-file` ^0.47.0 -> ^0.47.1 (peer ^0.47.0)
- `@effected/crypto` ^0.12.0 -> ^0.12.1 (peer ^0.12.0)
- `@effected/engine` ^0.30.0 -> ^0.30.1 (peer ^0.30.0)
- `@effected/env` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)
- `@effected/files` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/git` ^0.51.0 -> ^0.51.1 (peer ^0.51.0)
- `@effected/github` ^0.47.0 -> ^0.47.1 (peer ^0.47.0)
- `@effected/github-actions` ^0.47.0 -> ^0.47.1 (peer ^0.47.0)
- `@effected/glob` ^0.28.0 -> ^0.28.1 (peer ^0.28.0)
- `@effected/http` ^0.1.3 -> ^0.1.4 (peer ^0.1.0)
- `@effected/images` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/jsonc` ^0.28.0 -> ^0.28.1 (peer ^0.28.0)
- `@effected/jsonl` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/jwt` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/kit` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/lockfiles` ^0.39.0 -> ^0.39.1 (peer ^0.39.0)
- `@effected/lsp` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)
- `@effected/markdown` ^0.46.0 -> ^0.46.1 (peer ^0.46.0)
- `@effected/markdown-lint` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/mcp` ^0.22.0 -> ^0.22.1 (peer ^0.22.0)
- `@effected/mcp-kit` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/npm` ^0.42.0 -> ^0.42.1 (peer ^0.42.0)
- `@effected/oauth` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/oidc` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/package-json` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/plugin` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/pnpm` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/runtimes` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/s3` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/sbom` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/schema-org` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/schemastore` ^0.39.0 -> ^0.39.1 (peer ^0.39.0)
- `@effected/semver` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/shell` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/spdx` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/store` ^0.28.0 -> ^0.28.1 (peer ^0.28.0)
- `@effected/telemetry` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/templates` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/toml` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/tsconfig-json` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/walker` ^0.41.0 -> ^0.41.1 (peer ^0.41.0)
- `@effected/webhooks` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/workspaces` ^0.54.0 -> ^0.54.1 (peer ^0.54.0)
- `@effected/xdg` ^0.40.0 -> ^0.40.1 (peer ^0.40.0)
- `@effected/yaml` ^0.36.0 -> ^0.36.1 (peer ^0.36.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.33.0

### Features

- The `effected` and `effected:peers` catalogs list `@effected/telemetry` [#1842][#1842]

### Maintenance

#### Updates 55 catalog:effected versions

- `@effected/app` ^0.52.0 -> ^0.53.0 (peer ^0.53.0)
- `@effected/bun` ^0.3.13 -> ^0.4.0 (peer ^0.4.0)
- `@effected/bundler` ^0.15.4 -> ^0.16.0 (peer ^0.16.0)
- `@effected/changesets` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/cli` ^0.40.2 -> ^0.41.0 (peer ^0.41.0)
- `@effected/cli-kit` ^0.44.1 -> ^0.45.0 (peer ^0.45.0)
- `@effected/commands` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/config-file` ^0.46.0 -> ^0.47.0 (peer ^0.47.0)
- `@effected/crypto` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/engine` ^0.29.2 -> ^0.30.0 (peer ^0.30.0)
- `@effected/env` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/files` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/git` ^0.50.1 -> ^0.51.0 (peer ^0.51.0)
- `@effected/github` ^0.46.0 -> ^0.47.0 (peer ^0.47.0)
- `@effected/github-actions` ^0.46.11 -> ^0.47.0 (peer ^0.47.0)
- `@effected/github-commands` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/github-references` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/glob` ^0.27.2 -> ^0.28.0 (peer ^0.28.0)
- `@effected/http` ^0.1.2 -> ^0.1.3 (peer ^0.1.0)
- `@effected/images` ^0.13.1 -> ^0.14.0 (peer ^0.14.0)
- `@effected/jsonc` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/jsonl` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/jwt` ^0.13.4 -> ^0.14.0 (peer ^0.14.0)
- `@effected/kit` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/lockfiles` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/lsp` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/markdown` ^0.45.0 -> ^0.46.0 (peer ^0.46.0)
- `@effected/markdown-lint` ^0.5.9 -> ^0.6.0 (peer ^0.6.0)
- `@effected/mcp` ^0.21.24 -> ^0.22.0 (peer ^0.22.0)
- `@effected/mcp-kit` ^0.26.1 -> ^0.27.0 (peer ^0.27.0)
- `@effected/memfs` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/npm` ^0.41.4 -> ^0.42.0 (peer ^0.42.0)
- `@effected/oauth` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/oidc` ^0.7.4 -> ^0.8.0 (peer ^0.8.0)
- `@effected/package-json` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/plugin` ^0.19.2 -> ^0.20.0 (peer ^0.20.0)
- `@effected/pnpm` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/runtimes` ^0.25.5 -> ^0.26.0 (peer ^0.26.0)
- `@effected/s3` ^0.4.4 -> ^0.5.0 (peer ^0.5.0)
- `@effected/sbom` ^0.24.9 -> ^0.25.0 (peer ^0.25.0)
- `@effected/schema-org` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/schemastore` ^0.38.4 -> ^0.39.0 (peer ^0.39.0)
- `@effected/semver` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/shell` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/source` ^0.5.1 -> ^0.6.0 (peer ^0.6.0)
- `@effected/spdx` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/store` ^0.27.3 -> ^0.28.0 (peer ^0.28.0)
- `@effected/templates` ^0.24.6 -> ^0.25.0 (peer ^0.25.0)
- `@effected/toml` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/tsconfig-json` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/walker` ^0.40.0 -> ^0.41.0 (peer ^0.41.0)
- `@effected/webhooks` ^0.8.2 -> ^0.9.0 (peer ^0.9.0)
- `@effected/workspaces` ^0.53.9 -> ^0.54.0 (peer ^0.54.0)
- `@effected/xdg` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/yaml` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.32.3

### Maintenance

#### Updates 25 catalog:effected versions

- `@effected/app` ^0.51.1 -> ^0.52.0 (peer ^0.52.0)
- `@effected/bun` ^0.3.12 -> ^0.3.13 (peer ^0.3.0)
- `@effected/bundler` ^0.15.3 -> ^0.15.4 (peer ^0.15.0)
- `@effected/changesets` ^0.25.1 -> ^0.26.0 (peer ^0.26.0)
- `@effected/cli` ^0.40.1 -> ^0.40.2 (peer ^0.40.0)
- `@effected/cli-kit` ^0.44.0 -> ^0.44.1 (peer ^0.44.0)
- `@effected/commands` ^0.30.0 -> ^0.30.1 (peer ^0.30.0)
- `@effected/config-file` ^0.45.0 -> ^0.46.0 (peer ^0.46.0)
- `@effected/engine` ^0.29.1 -> ^0.29.2 (peer ^0.29.0)
- `@effected/github` ^0.45.0 -> ^0.46.0 (peer ^0.46.0)
- `@effected/github-actions` ^0.46.10 -> ^0.46.11 (peer ^0.46.0)
- `@effected/lockfiles` ^0.37.3 -> ^0.38.0 (peer ^0.38.0)
- `@effected/markdown` ^0.44.0 -> ^0.45.0 (peer ^0.45.0)
- `@effected/markdown-lint` ^0.5.8 -> ^0.5.9 (peer ^0.5.0)
- `@effected/mcp` ^0.21.23 -> ^0.21.24 (peer ^0.21.0)
- `@effected/npm` ^0.41.3 -> ^0.41.4 (peer ^0.41.0)
- `@effected/oauth` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/package-json` ^0.36.1 -> ^0.37.0 (peer ^0.37.0)
- `@effected/plugin` ^0.19.1 -> ^0.19.2 (peer ^0.19.0)
- `@effected/pnpm` ^0.9.3 -> ^0.10.0 (peer ^0.10.0)
- `@effected/sbom` ^0.24.8 -> ^0.24.9 (peer ^0.24.0)
- `@effected/shell` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/workspaces` ^0.53.8 -> ^0.53.9 (peer ^0.53.0)
- `@effected/xdg` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/yaml` ^0.34.2 -> ^0.35.0 (peer ^0.35.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.32.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/opentelemetry | config | updated | 4.2.1 | 4.2.2 |
| @effect/platform-node | config | updated | 4.2.1 | 4.2.2 |
| @effect/sql-sqlite-node | config | updated | 4.2.1 | 4.2.2 |
| @effect/vitest | config | updated | 4.2.1 | 4.2.2 |
| effect | config | updated | 4.2.1 | 4.2.2 |

- The `effected` catalog moves the Effect family to 4.2.2. Every member stays exact at `effect`'s version, with `~4.2.0` peers, and the owner-scoped `@effected/*>` overrides follow. [#1802][#1802]

### Maintenance

#### Updates 11 catalog:effected versions

- `@effected/app` ^0.51.0 -> ^0.51.1 (peer ^0.51.0)
- `@effected/bundler` ^0.15.2 -> ^0.15.3 (peer ^0.15.0)
- `@effected/cli` ^0.40.0 -> ^0.40.1 (peer ^0.40.0)
- `@effected/engine` ^0.29.0 -> ^0.29.1 (peer ^0.29.0)
- `@effected/facts` ^0.2.1 -> ^0.2.2 (peer ^0.2.0)
- `@effected/github` ^0.44.0 -> ^0.45.0 (peer ^0.45.0)
- `@effected/github-actions` ^0.46.9 -> ^0.46.10 (peer ^0.46.0)
- `@effected/mcp` ^0.21.22 -> ^0.21.23 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/plugin` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/store` ^0.27.2 -> ^0.27.3 (peer ^0.27.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.32.1

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.25.4 -> ^0.25.5 (peer ^0.25.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.32.0

### Features

- The `effected` catalog lists `@effected/oauth`, so a workspace on the plugin installs it with `catalog:effected` and peers on it with `catalog:effected:peers`. [#1797][#1797]

### Maintenance

#### Updates 30 catalog:effected versions

- `@effected/app` ^0.50.0 -> ^0.51.0 (peer ^0.51.0)
- `@effected/bun` ^0.3.11 -> ^0.3.12 (peer ^0.3.0)
- `@effected/bundler` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/changesets` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/cli` ^0.39.1 -> ^0.40.0 (peer ^0.40.0)
- `@effected/cli-kit` ^0.43.0 -> ^0.44.0 (peer ^0.44.0)
- `@effected/config-file` ^0.44.0 -> ^0.45.0 (peer ^0.45.0)
- `@effected/engine` ^0.28.6 -> ^0.29.0 (peer ^0.29.0)
- `@effected/files` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/git` ^0.50.0 -> ^0.50.1 (peer ^0.50.0)
- `@effected/github` ^0.43.0 -> ^0.44.0 (peer ^0.44.0)
- `@effected/github-actions` ^0.46.8 -> ^0.46.9 (peer ^0.46.0)
- `@effected/http` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/jwt` ^0.13.3 -> ^0.13.4 (peer ^0.13.0)
- `@effected/lockfiles` ^0.37.2 -> ^0.37.3 (peer ^0.37.0)
- `@effected/mcp` ^0.21.21 -> ^0.21.22 (peer ^0.21.0)
- `@effected/npm` ^0.41.2 -> ^0.41.3 (peer ^0.41.0)
- `@effected/oidc` ^0.7.3 -> ^0.7.4 (peer ^0.7.0)
- `@effected/package-json` ^0.36.0 -> ^0.36.1 (peer ^0.36.0)
- `@effected/plugin` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/pnpm` ^0.9.2 -> ^0.9.3 (peer ^0.9.0)
- `@effected/runtimes` ^0.25.3 -> ^0.25.4 (peer ^0.25.0)
- `@effected/s3` ^0.4.3 -> ^0.4.4 (peer ^0.4.0)
- `@effected/sbom` ^0.24.7 -> ^0.24.8 (peer ^0.24.0)
- `@effected/schemastore` ^0.38.3 -> ^0.38.4 (peer ^0.38.0)
- `@effected/templates` ^0.24.5 -> ^0.24.6 (peer ^0.24.0)
- `@effected/tsconfig-json` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/walker` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/workspaces` ^0.53.7 -> ^0.53.8 (peer ^0.53.0)
- `@effected/xdg` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1797]: https://github.com/spencerbeggs/effected/pull/1797

## 0.31.4

### Maintenance

#### Updates 32 catalog:effected versions

- `@effected/app` ^0.49.2 -> ^0.50.0 (peer ^0.50.0)
- `@effected/bun` ^0.3.10 -> ^0.3.11 (peer ^0.3.0)
- `@effected/bundler` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/changesets` ^0.24.2 -> ^0.25.0 (peer ^0.25.0)
- `@effected/cli` ^0.39.0 -> ^0.39.1 (peer ^0.39.0)
- `@effected/cli-kit` ^0.42.3 -> ^0.43.0 (peer ^0.43.0)
- `@effected/commands` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/config-file` ^0.43.2 -> ^0.44.0 (peer ^0.44.0)
- `@effected/engine` ^0.28.5 -> ^0.28.6 (peer ^0.28.0)
- `@effected/files` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/git` ^0.49.4 -> ^0.50.0 (peer ^0.50.0)
- `@effected/github` ^0.42.0 -> ^0.43.0 (peer ^0.43.0)
- `@effected/github-actions` ^0.46.7 -> ^0.46.8 (peer ^0.46.0)
- `@effected/glob` ^0.27.1 -> ^0.27.2 (peer ^0.27.0)
- `@effected/lockfiles` ^0.37.1 -> ^0.37.2 (peer ^0.37.0)
- `@effected/markdown` ^0.43.0 -> ^0.44.0 (peer ^0.44.0)
- `@effected/markdown-lint` ^0.5.7 -> ^0.5.8 (peer ^0.5.0)
- `@effected/mcp` ^0.21.20 -> ^0.21.21 (peer ^0.21.0)
- `@effected/memfs` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/npm` ^0.41.1 -> ^0.41.2 (peer ^0.41.0)
- `@effected/package-json` ^0.35.13 -> ^0.36.0 (peer ^0.36.0)
- `@effected/plugin` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/pnpm` ^0.9.1 -> ^0.9.2 (peer ^0.9.0)
- `@effected/sbom` ^0.24.6 -> ^0.24.7 (peer ^0.24.0)
- `@effected/schemastore` ^0.38.2 -> ^0.38.3 (peer ^0.38.0)
- `@effected/shell` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/templates` ^0.24.4 -> ^0.24.5 (peer ^0.24.0)
- `@effected/toml` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/tsconfig-json` ^0.31.1 -> ^0.32.0 (peer ^0.32.0)
- `@effected/walker` ^0.38.1 -> ^0.39.0 (peer ^0.39.0)
- `@effected/workspaces` ^0.53.6 -> ^0.53.7 (peer ^0.53.0)
- `@effected/xdg` ^0.36.2 -> ^0.37.0 (peer ^0.37.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.31.3

### Bug Fixes

#### The plugin no longer triggers pnpm's `peerDependencyRules` deprecation warning

- The plugin served one `peerDependencyRules.allowedVersions` rule, `tsdown>typescript`, so a TypeScript 7.1 prerelease could sit under `tsdown`. pnpm now warns that `peerDependencyRules` is deprecated, and the warning reached every consumer of the plugin. The rule is gone and the plugin serves no `peerDependencyRules` at all. `tsdown`'s own `typescript` peer admits the stable release the catalog now holds. [#1633][#1633]

- A repository that pins its own TypeScript 7.1 prerelease under `tsdown` sees `tsdown`'s peer warning again. Move it to a stable 7.1 release or declare the rule in your own pnpm settings.

### Maintenance

#### Updates 19 catalog:effected versions

- `@effected/app` ^0.49.1 -> ^0.49.2 (peer ^0.49.0)
- `@effected/bundler` ^0.14.5 -> ^0.15.0 (peer ^0.15.0)
- `@effected/changesets` ^0.24.1 -> ^0.24.2 (peer ^0.24.0)
- `@effected/cli` ^0.38.14 -> ^0.39.0 (peer ^0.39.0)
- `@effected/config-file` ^0.43.1 -> ^0.43.2 (peer ^0.43.0)
- `@effected/engine` ^0.28.4 -> ^0.28.5 (peer ^0.28.0)
- `@effected/facts` ^0.2.0 -> ^0.2.1 (peer ^0.2.0)
- `@effected/files` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/git` ^0.49.3 -> ^0.49.4 (peer ^0.49.0)
- `@effected/github` ^0.41.0 -> ^0.42.0 (peer ^0.42.0)
- `@effected/github-actions` ^0.46.6 -> ^0.46.7 (peer ^0.46.0)
- `@effected/mcp` ^0.21.19 -> ^0.21.20 (peer ^0.21.0)
- `@effected/package-json` ^0.35.12 -> ^0.35.13 (peer ^0.35.0)
- `@effected/plugin` ^0.16.2 -> ^0.17.0 (peer ^0.17.0)
- `@effected/sbom` ^0.24.5 -> ^0.24.6 (peer ^0.24.0)
- `@effected/schemastore` ^0.38.1 -> ^0.38.2 (peer ^0.38.0)
- `@effected/templates` ^0.24.3 -> ^0.24.4 (peer ^0.24.0)
- `@effected/workspaces` ^0.53.5 -> ^0.53.6 (peer ^0.53.0)
- `@effected/xdg` ^0.36.1 -> ^0.36.2 (peer ^0.36.0)

#### The `effected` catalog moves the toolchain to stable TypeScript 7.1

- `typescript` `7.1.0-beta` -> `7.1.2`

- `@effect/tsgo` `0.74.1` -> `0.79.0` (peer `^0.74.0` -> `^0.79.0`)

- `tsdown` and `@tsdown/exe` `^0.23.7` -> `^0.23.11`

- `rolldown` `^1.3.4` -> `^1.5.1` (peer `^1.3.0` -> `^1.5.0`)

- `rolldown-plugin-dts` `^0.30.2` -> `^0.31.3` (peer `^0.30.0` -> `^0.31.0`), the line `tsdown` asks for itself

- `@microsoft/api-extractor` `^7.60.2` -> `^7.61.1` and `@microsoft/api-extractor-model` `^7.33.17` -> `^7.33.19`

- `tsx` `^4.23.15` -> `^4.23.16`, `@rsbuild/core` `^2.3.10`, `@types/node` `^26.6.12` and `@types/react` `^19.3.4`

- A package that publishes with `catalog:effected:peers` carries the raised `rolldown`, `rolldown-plugin-dts`, `@effect/tsgo` and `typescript` peer ranges on its next release. [#1767][#1767]

[#1633]: https://github.com/spencerbeggs/effected/issues/1633

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1767]: https://github.com/spencerbeggs/effected/pull/1767

## 0.31.2

### Maintenance

#### Updates 14 catalog:effected versions

- `@effected/bun` ^0.3.9 -> ^0.3.10 (peer ^0.3.0)
- `@effected/bundler` ^0.14.4 -> ^0.14.5 (peer ^0.14.0)
- `@effected/changesets` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/cli` ^0.38.13 -> ^0.38.14 (peer ^0.38.0)
- `@effected/engine` ^0.28.3 -> ^0.28.4 (peer ^0.28.0)
- `@effected/github-actions` ^0.46.5 -> ^0.46.6 (peer ^0.46.0)
- `@effected/lockfiles` ^0.37.0 -> ^0.37.1 (peer ^0.37.0)
- `@effected/mcp` ^0.21.18 -> ^0.21.19 (peer ^0.21.0)
- `@effected/npm` ^0.41.0 -> ^0.41.1 (peer ^0.41.0)
- `@effected/package-json` ^0.35.11 -> ^0.35.12 (peer ^0.35.0)
- `@effected/plugin` ^0.16.1 -> ^0.16.2 (peer ^0.16.0)
- `@effected/pnpm` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/sbom` ^0.24.4 -> ^0.24.5 (peer ^0.24.0)
- `@effected/workspaces` ^0.53.4 -> ^0.53.5 (peer ^0.53.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.31.1

### Maintenance

#### Updates 14 catalog:effected versions

- `@effected/bun` ^0.3.8 -> ^0.3.9 (peer ^0.3.0)
- `@effected/bundler` ^0.14.3 -> ^0.14.4 (peer ^0.14.0)
- `@effected/changesets` ^0.23.1 -> ^0.24.0 (peer ^0.24.0)
- `@effected/cli` ^0.38.12 -> ^0.38.13 (peer ^0.38.0)
- `@effected/engine` ^0.28.2 -> ^0.28.3 (peer ^0.28.0)
- `@effected/github-actions` ^0.46.4 -> ^0.46.5 (peer ^0.46.0)
- `@effected/lockfiles` ^0.36.1 -> ^0.37.0 (peer ^0.37.0)
- `@effected/mcp` ^0.21.17 -> ^0.21.18 (peer ^0.21.0)
- `@effected/npm` ^0.40.4 -> ^0.41.0 (peer ^0.41.0)
- `@effected/package-json` ^0.35.10 -> ^0.35.11 (peer ^0.35.0)
- `@effected/plugin` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)
- `@effected/pnpm` ^0.8.1 -> ^0.9.0 (peer ^0.9.0)
- `@effected/sbom` ^0.24.3 -> ^0.24.4 (peer ^0.24.0)
- `@effected/workspaces` ^0.53.3 -> ^0.53.4 (peer ^0.53.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.31.0

### Features

#### Family overrides are scoped to regular dependencies

- The overrides the plugin serves for the Effect family are now written `"@effected/*><member>:prod"`, where they were `"@effected/*><member>"`. Each pins a kit package's regular dependency on the family member and nothing else: a kit package's declared peer range is not rewritten, and a member it lists under `optionalDependencies` or `devDependencies` is not pinned.

- An override of your own for the same owner and member still wins over the generated one, written with or without `:prod`:

```yaml
overrides:
  "@effected/*>effect": 4.2.1
```

- The change comes from `rolldown-pnpm-config` 4.3.0, which builds the plugin. [#1759][#1759]

### Maintenance

#### Updates 32 catalog:effected versions

- `@effected/app` ^0.49.0 -> ^0.49.1 (peer ^0.49.0)
- `@effected/bun` ^0.3.7 -> ^0.3.8 (peer ^0.3.0)
- `@effected/bundler` ^0.14.2 -> ^0.14.3 (peer ^0.14.0)
- `@effected/changesets` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/cli` ^0.38.11 -> ^0.38.12 (peer ^0.38.0)
- `@effected/cli-kit` ^0.42.2 -> ^0.42.3 (peer ^0.42.0)
- `@effected/config-file` ^0.43.0 -> ^0.43.1 (peer ^0.43.0)
- `@effected/engine` ^0.28.1 -> ^0.28.2 (peer ^0.28.0)
- `@effected/facts` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/files` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/git` ^0.49.2 -> ^0.49.3 (peer ^0.49.0)
- `@effected/github` ^0.40.1 -> ^0.41.0 (peer ^0.41.0)
- `@effected/github-actions` ^0.46.3 -> ^0.46.4 (peer ^0.46.0)
- `@effected/glob` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/http` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/jwt` ^0.13.2 -> ^0.13.3 (peer ^0.13.0)
- `@effected/lockfiles` ^0.36.0 -> ^0.36.1 (peer ^0.36.0)
- `@effected/mcp` ^0.21.16 -> ^0.21.17 (peer ^0.21.0)
- `@effected/npm` ^0.40.3 -> ^0.40.4 (peer ^0.40.0)
- `@effected/oidc` ^0.7.2 -> ^0.7.3 (peer ^0.7.0)
- `@effected/package-json` ^0.35.9 -> ^0.35.10 (peer ^0.35.0)
- `@effected/plugin` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/pnpm` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/runtimes` ^0.25.2 -> ^0.25.3 (peer ^0.25.0)
- `@effected/s3` ^0.4.2 -> ^0.4.3 (peer ^0.4.0)
- `@effected/sbom` ^0.24.2 -> ^0.24.3 (peer ^0.24.0)
- `@effected/schemastore` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/templates` ^0.24.2 -> ^0.24.3 (peer ^0.24.0)
- `@effected/tsconfig-json` ^0.31.0 -> ^0.31.1 (peer ^0.31.0)
- `@effected/walker` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/workspaces` ^0.53.2 -> ^0.53.3 (peer ^0.53.0)
- `@effected/xdg` ^0.36.0 -> ^0.36.1 (peer ^0.36.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1759]: https://github.com/spencerbeggs/effected/pull/1759

## 0.30.0

### Features

- The `effected` catalog lists `@effected/facts`, so a workspace on the plugin installs it with `catalog:effected` and peers on it with `catalog:effected:peers`. [#1750][#1750]

### Maintenance

#### Updates 30 catalog:effected versions

- `@effected/app` ^0.48.1 -> ^0.49.0 (peer ^0.49.0)
- `@effected/bun` ^0.3.6 -> ^0.3.7 (peer ^0.3.0)
- `@effected/bundler` ^0.14.1 -> ^0.14.2 (peer ^0.14.0)
- `@effected/changesets` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/cli` ^0.38.10 -> ^0.38.11 (peer ^0.38.0)
- `@effected/cli-kit` ^0.42.1 -> ^0.42.2 (peer ^0.42.0)
- `@effected/commands` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/config-file` ^0.42.0 -> ^0.43.0 (peer ^0.43.0)
- `@effected/engine` ^0.28.0 -> ^0.28.1 (peer ^0.28.0)
- `@effected/files` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/git` ^0.49.1 -> ^0.49.2 (peer ^0.49.0)
- `@effected/github-actions` ^0.46.2 -> ^0.46.3 (peer ^0.46.0)
- `@effected/kit` ^0.24.1 -> ^0.25.0 (peer ^0.25.0)
- `@effected/lockfiles` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/lsp` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/markdown` ^0.42.0 -> ^0.43.0 (peer ^0.43.0)
- `@effected/markdown-lint` ^0.5.6 -> ^0.5.7 (peer ^0.5.0)
- `@effected/mcp` ^0.21.15 -> ^0.21.16 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.25.2 -> ^0.26.0 (peer ^0.26.0)
- `@effected/memfs` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/npm` ^0.40.2 -> ^0.40.3 (peer ^0.40.0)
- `@effected/package-json` ^0.35.8 -> ^0.35.9 (peer ^0.35.0)
- `@effected/plugin` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/pnpm` ^0.7.2 -> ^0.8.0 (peer ^0.8.0)
- `@effected/sbom` ^0.24.1 -> ^0.24.2 (peer ^0.24.0)
- `@effected/schemastore` ^0.37.4 -> ^0.38.0 (peer ^0.38.0)
- `@effected/templates` ^0.24.1 -> ^0.24.2 (peer ^0.24.0)
- `@effected/workspaces` ^0.53.1 -> ^0.53.2 (peer ^0.53.0)
- `@effected/xdg` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/yaml` ^0.34.1 -> ^0.34.2 (peer ^0.34.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.29.17

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.25.1 -> ^0.25.2 (peer ^0.25.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.16

### Maintenance

#### Updates 18 catalog:effected versions

- `@effected/app` ^0.48.0 -> ^0.48.1 (peer ^0.48.0)
- `@effected/bundler` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/changesets` ^0.21.1 -> ^0.22.0 (peer ^0.22.0)
- `@effected/cli` ^0.38.9 -> ^0.38.10 (peer ^0.38.0)
- `@effected/cli-kit` ^0.42.0 -> ^0.42.1 (peer ^0.42.0)
- `@effected/engine` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/git` ^0.49.0 -> ^0.49.1 (peer ^0.49.0)
- `@effected/github` ^0.40.0 -> ^0.40.1 (peer ^0.40.0)
- `@effected/github-actions` ^0.46.1 -> ^0.46.2 (peer ^0.46.0)
- `@effected/kit` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/markdown` ^0.41.0 -> ^0.42.0 (peer ^0.42.0)
- `@effected/markdown-lint` ^0.5.5 -> ^0.5.6 (peer ^0.5.0)
- `@effected/mcp` ^0.21.14 -> ^0.21.15 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.25.1 -> ^0.25.2 (peer ^0.25.0)
- `@effected/plugin` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/runtimes` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/store` ^0.27.1 -> ^0.27.2 (peer ^0.27.0)
- `@effected/workspaces` ^0.53.0 -> ^0.53.1 (peer ^0.53.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.15

### Maintenance

#### Updates 10 catalog:effected versions

- `@effected/bundler` ^0.13.2 -> ^0.14.0 (peer ^0.14.0)
- `@effected/changesets` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/cli` ^0.38.8 -> ^0.38.9 (peer ^0.38.0)
- `@effected/engine` ^0.26.2 -> ^0.27.0 (peer ^0.27.0)
- `@effected/git` ^0.48.0 -> ^0.49.0 (peer ^0.49.0)
- `@effected/github-actions` ^0.46.0 -> ^0.46.1 (peer ^0.46.0)
- `@effected/mcp` ^0.21.13 -> ^0.21.14 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/plugin` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/workspaces` ^0.52.6 -> ^0.53.0 (peer ^0.53.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.14

### Maintenance

#### Updates 37 catalog:effected versions

- `@effected/app` ^0.47.0 -> ^0.48.0 (peer ^0.48.0)
- `@effected/bun` ^0.3.5 -> ^0.3.6 (peer ^0.3.0)
- `@effected/bundler` ^0.13.1 -> ^0.13.2 (peer ^0.13.0)
- `@effected/changesets` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/cli` ^0.38.7 -> ^0.38.8 (peer ^0.38.0)
- `@effected/cli-kit` ^0.41.3 -> ^0.42.0 (peer ^0.42.0)
- `@effected/commands` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/config-file` ^0.41.1 -> ^0.42.0 (peer ^0.42.0)
- `@effected/crypto` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/engine` ^0.26.1 -> ^0.26.2 (peer ^0.26.0)
- `@effected/git` ^0.47.0 -> ^0.48.0 (peer ^0.48.0)
- `@effected/github` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/github-actions` ^0.45.0 -> ^0.46.0 (peer ^0.46.0)
- `@effected/glob` ^0.26.1 -> ^0.27.0 (peer ^0.27.0)
- `@effected/images` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/jwt` ^0.13.1 -> ^0.13.2 (peer ^0.13.0)
- `@effected/kit` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/lockfiles` ^0.34.1 -> ^0.35.0 (peer ^0.35.0)
- `@effected/lsp` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/markdown` ^0.40.0 -> ^0.41.0 (peer ^0.41.0)
- `@effected/markdown-lint` ^0.5.4 -> ^0.5.5 (peer ^0.5.0)
- `@effected/mcp` ^0.21.12 -> ^0.21.13 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/memfs` ^0.34.0 -> ^0.35.0 (peer ^0.35.0)
- `@effected/npm` ^0.40.1 -> ^0.40.2 (peer ^0.40.0)
- `@effected/oidc` ^0.7.1 -> ^0.7.2 (peer ^0.7.0)
- `@effected/package-json` ^0.35.7 -> ^0.35.8 (peer ^0.35.0)
- `@effected/plugin` ^0.11.1 -> ^0.12.0 (peer ^0.12.0)
- `@effected/pnpm` ^0.7.1 -> ^0.7.2 (peer ^0.7.0)
- `@effected/runtimes` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/s3` ^0.4.1 -> ^0.4.2 (peer ^0.4.0)
- `@effected/sbom` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/tsconfig-json` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/walker` ^0.37.1 -> ^0.38.0 (peer ^0.38.0)
- `@effected/webhooks` ^0.8.1 -> ^0.8.2 (peer ^0.8.0)
- `@effected/workspaces` ^0.52.5 -> ^0.52.6 (peer ^0.52.0)
- `@effected/xdg` ^0.34.1 -> ^0.35.0 (peer ^0.35.0) [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.29.13

### Maintenance

#### Updates 26 catalog:effected versions

- `@effected/app` ^0.46.1 -> ^0.47.0 (peer ^0.47.0)
- `@effected/bun` ^0.3.4 -> ^0.3.5 (peer ^0.3.0)
- `@effected/bundler` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/changesets` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/cli` ^0.38.6 -> ^0.38.7 (peer ^0.38.0)
- `@effected/crypto` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/engine` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/github` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/github-actions` ^0.44.0 -> ^0.45.0 (peer ^0.45.0)
- `@effected/images` ^0.12.1 -> ^0.13.0 (peer ^0.13.0)
- `@effected/jwt` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/lockfiles` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/markdown` ^0.39.1 -> ^0.40.0 (peer ^0.40.0)
- `@effected/markdown-lint` ^0.5.3 -> ^0.5.4 (peer ^0.5.0)
- `@effected/mcp` ^0.21.11 -> ^0.21.12 (peer ^0.21.0)
- `@effected/memfs` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/npm` ^0.40.0 -> ^0.40.1 (peer ^0.40.0)
- `@effected/oidc` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/package-json` ^0.35.6 -> ^0.35.7 (peer ^0.35.0)
- `@effected/plugin` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/pnpm` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/runtimes` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/s3` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/sbom` ^0.23.3 -> ^0.24.0 (peer ^0.24.0)
- `@effected/webhooks` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/workspaces` ^0.52.4 -> ^0.52.5 (peer ^0.52.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.12

### Maintenance

#### Updates 33 catalog:effected versions

- `@effected/app` ^0.46.0 -> ^0.46.1 (peer ^0.46.0)
- `@effected/bun` ^0.3.3 -> ^0.3.4 (peer ^0.3.0)
- `@effected/bundler` ^0.12.4 -> ^0.13.0 (peer ^0.13.0)
- `@effected/changesets` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/cli` ^0.38.5 -> ^0.38.6 (peer ^0.38.0)
- `@effected/cli-kit` ^0.41.2 -> ^0.41.3 (peer ^0.41.0)
- `@effected/config-file` ^0.41.0 -> ^0.41.1 (peer ^0.41.0)
- `@effected/engine` ^0.25.5 -> ^0.26.0 (peer ^0.26.0)
- `@effected/env` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/git` ^0.46.0 -> ^0.47.0 (peer ^0.47.0)
- `@effected/github-actions` ^0.43.0 -> ^0.44.0 (peer ^0.44.0)
- `@effected/glob` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/images` ^0.12.0 -> ^0.12.1 (peer ^0.12.0)
- `@effected/kit` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/lockfiles` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/lsp` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/markdown` ^0.39.0 -> ^0.39.1 (peer ^0.39.0)
- `@effected/markdown-lint` ^0.5.2 -> ^0.5.3 (peer ^0.5.0)
- `@effected/mcp` ^0.21.10 -> ^0.21.11 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.23.1 -> ^0.24.0 (peer ^0.24.0)
- `@effected/npm` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/package-json` ^0.35.5 -> ^0.35.6 (peer ^0.35.0)
- `@effected/plugin` ^0.10.2 -> ^0.11.0 (peer ^0.11.0)
- `@effected/pnpm` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/runtimes` ^0.22.1 -> ^0.23.0 (peer ^0.23.0)
- `@effected/sbom` ^0.23.2 -> ^0.23.3 (peer ^0.23.0)
- `@effected/store` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/templates` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/tsconfig-json` ^0.30.0 -> ^0.30.1 (peer ^0.30.0)
- `@effected/walker` ^0.37.0 -> ^0.37.1 (peer ^0.37.0)
- `@effected/workspaces` ^0.52.3 -> ^0.52.4 (peer ^0.52.0)
- `@effected/xdg` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/yaml` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.11

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.22.0 -> ^0.22.1 (peer ^0.22.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.10

### Maintenance

#### Updates 20 catalog:effected versions

- `@effected/bun` ^0.3.2 -> ^0.3.3 (peer ^0.3.0)
- `@effected/bundler` ^0.12.3 -> ^0.12.4 (peer ^0.12.0)
- `@effected/changesets` ^0.17.2 -> ^0.18.0 (peer ^0.18.0)
- `@effected/cli` ^0.38.4 -> ^0.38.5 (peer ^0.38.0)
- `@effected/cli-kit` ^0.41.1 -> ^0.41.2 (peer ^0.41.0)
- `@effected/commands` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/engine` ^0.25.4 -> ^0.25.5 (peer ^0.25.0)
- `@effected/git` ^0.45.0 -> ^0.46.0 (peer ^0.46.0)
- `@effected/github-actions` ^0.42.0 -> ^0.43.0 (peer ^0.43.0)
- `@effected/lockfiles` ^0.32.1 -> ^0.33.0 (peer ^0.33.0)
- `@effected/markdown` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/markdown-lint` ^0.5.1 -> ^0.5.2 (peer ^0.5.0)
- `@effected/mcp` ^0.21.9 -> ^0.21.10 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/npm` ^0.38.1 -> ^0.39.0 (peer ^0.39.0)
- `@effected/package-json` ^0.35.4 -> ^0.35.5 (peer ^0.35.0)
- `@effected/plugin` ^0.10.1 -> ^0.10.2 (peer ^0.10.0)
- `@effected/pnpm` ^0.5.1 -> ^0.6.0 (peer ^0.6.0)
- `@effected/sbom` ^0.23.1 -> ^0.23.2 (peer ^0.23.0)
- `@effected/workspaces` ^0.52.2 -> ^0.52.3 (peer ^0.52.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.9

### Maintenance

#### Updates 15 catalog:effected versions

- `@effected/bun` ^0.3.1 -> ^0.3.2 (peer ^0.3.0)
- `@effected/bundler` ^0.12.2 -> ^0.12.3 (peer ^0.12.0)
- `@effected/changesets` ^0.17.1 -> ^0.17.2 (peer ^0.17.0)
- `@effected/cli` ^0.38.3 -> ^0.38.4 (peer ^0.38.0)
- `@effected/cli-kit` ^0.41.0 -> ^0.41.1 (peer ^0.41.0)
- `@effected/engine` ^0.25.3 -> ^0.25.4 (peer ^0.25.0)
- `@effected/github-actions` ^0.41.0 -> ^0.42.0 (peer ^0.42.0)
- `@effected/github-commands` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/lockfiles` ^0.32.0 -> ^0.32.1 (peer ^0.32.0)
- `@effected/mcp` ^0.21.8 -> ^0.21.9 (peer ^0.21.0)
- `@effected/package-json` ^0.35.3 -> ^0.35.4 (peer ^0.35.0)
- `@effected/plugin` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/runtimes` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/sbom` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/workspaces` ^0.52.1 -> ^0.52.2 (peer ^0.52.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.8

### Maintenance

#### Updates 21 catalog:effected versions

- `@effected/app` ^0.45.0 -> ^0.46.0 (peer ^0.46.0)
- `@effected/bundler` ^0.12.1 -> ^0.12.2 (peer ^0.12.0)
- `@effected/changesets` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)
- `@effected/cli` ^0.38.2 -> ^0.38.3 (peer ^0.38.0)
- `@effected/cli-kit` ^0.40.0 -> ^0.41.0 (peer ^0.41.0)
- `@effected/config-file` ^0.40.0 -> ^0.41.0 (peer ^0.41.0)
- `@effected/engine` ^0.25.2 -> ^0.25.3 (peer ^0.25.0)
- `@effected/git` ^0.44.0 -> ^0.45.0 (peer ^0.45.0)
- `@effected/github-actions` ^0.40.3 -> ^0.41.0 (peer ^0.41.0)
- `@effected/glob` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/lockfiles` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/lsp` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/mcp` ^0.21.7 -> ^0.21.8 (peer ^0.21.0)
- `@effected/npm` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/plugin` ^0.9.2 -> ^0.10.0 (peer ^0.10.0)
- `@effected/pnpm` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/schemastore` ^0.37.3 -> ^0.37.4 (peer ^0.37.0)
- `@effected/tsconfig-json` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/walker` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/workspaces` ^0.52.0 -> ^0.52.1 (peer ^0.52.0)
- `@effected/xdg` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.7

### Maintenance

#### Updates 25 catalog:effected versions

- `@effected/app` ^0.44.0 -> ^0.45.0 (peer ^0.45.0)
- `@effected/bun` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/bundler` ^0.12.0 -> ^0.12.1 (peer ^0.12.0)
- `@effected/changesets` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/cli` ^0.38.1 -> ^0.38.2 (peer ^0.38.0)
- `@effected/cli-kit` ^0.39.1 -> ^0.40.0 (peer ^0.40.0)
- `@effected/config-file` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/engine` ^0.25.1 -> ^0.25.2 (peer ^0.25.0)
- `@effected/files` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/git` ^0.43.0 -> ^0.44.0 (peer ^0.44.0)
- `@effected/github-actions` ^0.40.2 -> ^0.40.3 (peer ^0.40.0)
- `@effected/kit` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/lockfiles` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)
- `@effected/mcp` ^0.21.6 -> ^0.21.7 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/memfs` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/npm` ^0.37.2 -> ^0.38.0 (peer ^0.38.0)
- `@effected/package-json` ^0.35.2 -> ^0.35.3 (peer ^0.35.0)
- `@effected/plugin` ^0.9.1 -> ^0.9.2 (peer ^0.9.0)
- `@effected/pnpm` ^0.4.2 -> ^0.5.0 (peer ^0.5.0)
- `@effected/schemastore` ^0.37.2 -> ^0.37.3 (peer ^0.37.0)
- `@effected/source` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/templates` ^0.23.2 -> ^0.24.0 (peer ^0.24.0)
- `@effected/workspaces` ^0.51.2 -> ^0.52.0 (peer ^0.52.0)
- `@effected/xdg` ^0.32.0 -> ^0.33.0 (peer ^0.33.0) [#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.29.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/opentelemetry | config | updated | 4.2.0 | 4.2.1 |
| @effect/platform-node | config | updated | 4.2.0 | 4.2.1 |
| @effect/sql-sqlite-node | config | updated | 4.2.0 | 4.2.1 |
| @effect/vitest | config | updated | 4.2.0 | 4.2.1 |
| effect | config | updated | 4.2.0 | 4.2.1 |

- The `effected` catalog moves the Effect family to 4.2.1. Every member stays exact at `effect`'s version, with `~4.2.0` peers, and the owner-scoped `@effected/*>` overrides follow. [#1598][#1598]

### Maintenance

#### Updates 8 catalog:effected versions

- `@effected/bundler` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/cli` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/cli-kit` ^0.39.0 -> ^0.39.1 (peer ^0.39.0)
- `@effected/engine` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/kit` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/mcp` ^0.21.5 -> ^0.21.6 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/plugin` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1598]: https://github.com/spencerbeggs/effected/pull/1598

## 0.29.5

### Maintenance

#### Updates 25 catalog:effected versions

- `@effected/app` ^0.43.0 -> ^0.44.0 (peer ^0.44.0)
- `@effected/bundler` ^0.10.1 -> ^0.11.0 (peer ^0.11.0)
- `@effected/changesets` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/cli` ^0.37.1 -> ^0.38.0 (peer ^0.38.0)
- `@effected/cli-kit` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/commands` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/config-file` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/engine` ^0.24.1 -> ^0.25.0 (peer ^0.25.0)
- `@effected/files` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/git` ^0.42.0 -> ^0.43.0 (peer ^0.43.0)
- `@effected/github-actions` ^0.40.1 -> ^0.40.2 (peer ^0.40.0)
- `@effected/kit` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/markdown` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/markdown-lint` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/mcp` ^0.21.4 -> ^0.21.5 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/npm` ^0.37.1 -> ^0.37.2 (peer ^0.37.0)
- `@effected/package-json` ^0.35.1 -> ^0.35.2 (peer ^0.35.0)
- `@effected/plugin` ^0.8.4 -> ^0.9.0 (peer ^0.9.0)
- `@effected/pnpm` ^0.4.1 -> ^0.4.2 (peer ^0.4.0)
- `@effected/schemastore` ^0.37.1 -> ^0.37.2 (peer ^0.37.0)
- `@effected/templates` ^0.23.1 -> ^0.23.2 (peer ^0.23.0)
- `@effected/workspaces` ^0.51.1 -> ^0.51.2 (peer ^0.51.0)
- `@effected/xdg` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/yaml` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.4

### Maintenance

#### Updates 24 catalog:effected versions

- `@effected/app` ^0.42.0 -> ^0.43.0 (peer ^0.43.0)
- `@effected/bundler` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/cli` ^0.37.0 -> ^0.37.1 (peer ^0.37.0)
- `@effected/cli-kit` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/commands` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/config-file` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/engine` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/files` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/git` ^0.41.0 -> ^0.42.0 (peer ^0.42.0)
- `@effected/github` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/github-actions` ^0.40.0 -> ^0.40.1 (peer ^0.40.0)
- `@effected/kit` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/mcp` ^0.21.3 -> ^0.21.4 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/npm` ^0.37.0 -> ^0.37.1 (peer ^0.37.0)
- `@effected/package-json` ^0.35.0 -> ^0.35.1 (peer ^0.35.0)
- `@effected/plugin` ^0.8.3 -> ^0.8.4 (peer ^0.8.0)
- `@effected/pnpm` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/schemastore` ^0.37.0 -> ^0.37.1 (peer ^0.37.0)
- `@effected/templates` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/tsconfig-json` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/walker` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/workspaces` ^0.51.0 -> ^0.51.1 (peer ^0.51.0)
- `@effected/xdg` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.3

### Maintenance

#### Updates 50 catalog:effected versions

- `@effected/app` ^0.41.0 -> ^0.42.0 (peer ^0.42.0)
- `@effected/bun` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/bundler` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/changesets` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/cli` ^0.36.1 -> ^0.37.0 (peer ^0.37.0)
- `@effected/cli-kit` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/commands` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/config-file` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/crypto` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/engine` ^0.23.1 -> ^0.24.0 (peer ^0.24.0)
- `@effected/env` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/files` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/git` ^0.40.0 -> ^0.41.0 (peer ^0.41.0)
- `@effected/github` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/github-actions` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/glob` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/images` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/jsonc` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/jsonl` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/jwt` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/kit` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/lockfiles` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/lsp` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/markdown` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/markdown-lint` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/mcp` ^0.21.2 -> ^0.21.3 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/memfs` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/npm` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/oidc` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/package-json` ^0.34.0 -> ^0.35.0 (peer ^0.35.0)
- `@effected/plugin` ^0.8.2 -> ^0.8.3 (peer ^0.8.0)
- `@effected/pnpm` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/runtimes` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/s3` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/sbom` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/schema-org` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/schemastore` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/semver` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/shell` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/spdx` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/store` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/templates` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/toml` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/tsconfig-json` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/walker` ^0.34.0 -> ^0.35.0 (peer ^0.35.0)
- `@effected/webhooks` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/workspaces` ^0.50.0 -> ^0.51.0 (peer ^0.51.0)
- `@effected/xdg` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/yaml` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.29.2

### Maintenance

#### Updates 7 catalog:effected versions

- `@effected/bundler` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/cli` ^0.36.0 -> ^0.36.1 (peer ^0.36.0)
- `@effected/cli-kit` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/engine` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/env` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/mcp` ^0.21.1 -> ^0.21.2 (peer ^0.21.0)
- `@effected/plugin` ^0.8.1 -> ^0.8.2 (peer ^0.8.0)

## 0.29.1

### Maintenance

#### Updates 5 catalog:effected versions

- `@effected/bundler` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/cli` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/engine` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/mcp` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/plugin` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)

## 0.29.0

### Breaking Changes

- The served Effect family moves to Effect 4.2.0. `catalog:effected` and `catalog:effected:exact` serve `effect` and its 31 `@effect/*` satellites at exactly 4.2.0 (was 4.1.7), `catalog:effected:peers` floors them to `~4.2.0` (was `~4.1.0`), and the owner-scoped `@effected/*><member>` overrides pin the kit's own edges to 4.2.0. A repository on Effect 4.1 moves to 4.2 with this release: the kit packages it serves all require `effect` `~4.2.0`.

### Features

- `publicHoistPattern` now also hoists `@effect/tsgo`, so its `effect-tsgo` bin sits at a consumer's workspace root beside `tsc` and a package's `types:check` of `effect-tsgo tsc --noEmit` runs without declaring it (#1484). The catalog already served `@effect/tsgo` and `typescript` exactly; no catalog entry changed.

### Maintenance

#### Updates 52 catalog:effected versions

- `@effected/app` ^0.40.0 -> ^0.41.0 (peer ^0.41.0)
- `@effected/bun` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/bundler` ^0.7.12 -> ^0.8.0 (peer ^0.8.0)
- `@effected/changesets` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/cli` ^0.34.3 -> ^0.35.0 (peer ^0.35.0)
- `@effected/cli-kit` ^0.34.1 -> ^0.35.0 (peer ^0.35.0)
- `@effected/commands` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/config-file` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/crypto` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/engine` ^0.21.3 -> ^0.22.0 (peer ^0.22.0)
- `@effected/env` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/files` ^0.8.1 -> ^0.9.0 (peer ^0.9.0)
- `@effected/git` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/github` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/github-actions` ^0.38.10 -> ^0.39.0 (peer ^0.39.0)
- `@effected/github-references` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/glob` ^0.23.2 -> ^0.24.0 (peer ^0.24.0)
- `@effected/images` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/jsonc` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/jsonl` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/jwt` ^0.11.1 -> ^0.12.0 (peer ^0.12.0)
- `@effected/kit` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/lockfiles` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/lsp` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/manifest` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/markdown` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/markdown-lint` ^0.3.5 -> ^0.4.0 (peer ^0.4.0)
- `@effected/mcp` ^0.20.3 -> ^0.21.0 (peer ^0.21.0)
- `@effected/mcp-kit` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/memfs` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/npm` ^0.35.1 -> ^0.36.0 (peer ^0.36.0)
- `@effected/oidc` ^0.5.1 -> ^0.6.0 (peer ^0.6.0)
- `@effected/package-json` ^0.33.3 -> ^0.34.0 (peer ^0.34.0)
- `@effected/plugin` ^0.7.3 -> ^0.8.0 (peer ^0.8.0)
- `@effected/pnpm` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/runtimes` ^0.19.5 -> ^0.20.0 (peer ^0.20.0)
- `@effected/s3` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/sbom` ^0.21.1 -> ^0.22.0 (peer ^0.22.0)
- `@effected/schema-org` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/schemastore` ^0.35.1 -> ^0.36.0 (peer ^0.36.0)
- `@effected/semver` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/shell` ^0.3.3 -> ^0.4.0 (peer ^0.4.0)
- `@effected/spdx` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/store` ^0.25.1 -> ^0.26.0 (peer ^0.26.0)
- `@effected/templates` ^0.21.3 -> ^0.22.0 (peer ^0.22.0)
- `@effected/toml` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/tsconfig-json` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/walker` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/webhooks` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/workspaces` ^0.49.9 -> ^0.50.0 (peer ^0.50.0)
- `@effected/xdg` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/yaml` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)

## 0.28.4

### Bug Fixes

- `minimumReleaseAgeExclude` no longer exempts the build chain the catalog serves as a caret range: `tsdown`, `@tsdown/*`, `rolldown`, `rolldown-plugin-dts`, `@rsbuild/*`, `@microsoft/api-extractor`, `tsx`, `@types/node`, `@types/react`, `@types/react-dom`, `react`, `react-dom` and `ink`. Exempt, a fresh resolve took a release only hours old, and the install then refused that release's new transitive dependency, which no exemption covered. `rolldown-plugin-dts` 0.30.4 pulled `yuku` 0.30.0 that way. Under your `minimumReleaseAge`, a fresh resolve now falls back to the newest release past the window. The kit (`@effected/*`), the exactly pinned `effect`, `@effect/*` and `typescript`, and the satellites published with their parents stay exempt.

## 0.28.3

### Maintenance

#### Updates 8 catalog:effected versions

- `@effected/bundler` ^0.7.11 -> ^0.7.12 (peer ^0.7.0)
- `@effected/cli` ^0.34.2 -> ^0.34.3 (peer ^0.34.0)
- `@effected/engine` ^0.21.2 -> ^0.21.3 (peer ^0.21.0)
- `@effected/git` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/github-actions` ^0.38.9 -> ^0.38.10 (peer ^0.38.0)
- `@effected/mcp` ^0.20.2 -> ^0.20.3 (peer ^0.20.0)
- `@effected/plugin` ^0.7.2 -> ^0.7.3 (peer ^0.7.0)
- `@effected/workspaces` ^0.49.8 -> ^0.49.9 (peer ^0.49.0)

## 0.28.2

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.19.4 -> ^0.19.5 (peer ^0.19.0)

## 0.28.1

### Maintenance

#### Updates 11 catalog:effected versions

- `@effected/bundler` ^0.7.10 -> ^0.7.11 (peer ^0.7.0)
- `@effected/cli` ^0.34.1 -> ^0.34.2 (peer ^0.34.0)
- `@effected/engine` ^0.21.1 -> ^0.21.2 (peer ^0.21.0)
- `@effected/files` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/git` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/github` ^0.34.1 -> ^0.35.0 (peer ^0.35.0)
- `@effected/github-actions` ^0.38.8 -> ^0.38.9 (peer ^0.38.0)
- `@effected/glob` ^0.23.1 -> ^0.23.2 (peer ^0.23.0)
- `@effected/mcp` ^0.20.1 -> ^0.20.2 (peer ^0.20.0)
- `@effected/plugin` ^0.7.1 -> ^0.7.2 (peer ^0.7.0)
- `@effected/workspaces` ^0.49.7 -> ^0.49.8 (peer ^0.49.0)

## 0.28.0

### Breaking Changes

#### The Effect family is locked, and its overrides pin only the kit

- The plugin now builds on `rolldown-pnpm-config` 4.1. The Effect family (`effect` and every `@effect/*` package) is a locked family of exact versions, and the overrides the pnpmfile serves change shape.

- **No more graph-wide Effect pins.** The `effect@^4.0.0` and `@effect/<name>@^4.0.0` overrides are gone. In their place is one `@effected/*><member>` override per family member, which pins only the kit's own dependency edges. If another dependency brings its own copy of `effect`, that copy is no longer forced onto the catalog version, so pnpm may install it beside yours. The `@effect/tsgo` override is gone too.

- **The served family versions are exact.** `catalog:effected` names `effect`, every satellite and `@effect/tsgo` at one exact version (for example `effect: 4.1.7`). `catalog:effected:peers` still floors them to the minor (`~4.1.0`).

- **The Effect family no longer moves with a plugin patch.** A new Effect patch or minor arrives only in a plugin release that deliberately advances the family, never through the release PR's catalog sync.

- **The release-candidate overrides are removed.** The two `@effect/platform-node@4.0.0-rc.117>@effect/platform-node-shared` and `…rc.118…` pairings are no longer served. A tool still built on an Effect release candidate can pair its `@effect/platform-node` with a newer `@effect/platform-node-shared` again and crash at startup.

#### The build chain moves into `effected`

- The `effected:build` and `effected:build:peers` catalogs are gone. The build chain and toolchain they held (`tsdown`, `@tsdown/exe`, `rolldown`, `rolldown-plugin-dts`, `@microsoft/api-extractor`, `@microsoft/api-extractor-model`, `@microsoft/tsdoc`, `@microsoft/tsdoc-config`, `typescript`, `@types/node`, `tsx`, `react`, `react-dom`, `@types/react`, `@types/react-dom`, `ink` and `@rsbuild/core`) are now served in `effected`, `effected:peers` and `effected:exact`, at the same versions. A manifest still naming `catalog:effected:build` fails the install.

- The package's `catalogs` export now holds only `effected` and `effected:peers`; the `effected:build` and `effected:build:peers` keys are removed.

- `peerDependencyRules.allowedVersions` serves only the `tsdown>typescript` rule.

#### Migration

- Rewrite every `catalog:effected:build` specifier to `catalog:effected`, and every `catalog:effected:build:peers` to `catalog:effected:peers`, in every `package.json`. Do it after re-exporting the catalogs or updating the plugin, or the next install cannot resolve them.
- If your `pnpm-workspace.yaml` carries exported `effected:build` and `effected:build:peers` blocks, delete them by hand: a re-export keeps catalogs the plugin no longer serves.
- Update the plugin in `configDependencies` and reinstall. Check the lockfile for a second `effect` copy (`grep -c "^  effect@" pnpm-lock.yaml`).
- If a dependency's own `effect` copy meets the kit at runtime, collapse it with your own override, for example `overrides: { "effect@^4.0.0": "4.1.7" }` in `pnpm-workspace.yaml`.
- If you still run a tool built on an Effect release candidate, add its pairing back yourself: `"@effect/platform-node@4.0.0-rc.117>@effect/platform-node-shared": "4.0.0-rc.117"`.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| rolldown-pnpm-config | devDependency | updated | 3.2.1 | 4.1.0 |

### Maintenance

#### Updates 23 catalog:effected versions

- `@effected/app` ^0.39.0 -> ^0.40.0 (peer ^0.40.0)
- `@effected/bundler` ^0.7.9 -> ^0.7.10 (peer ^0.7.0)
- `@effected/changesets` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/cli` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/cli-kit` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/config-file` ^0.34.0 -> ^0.35.0 (peer ^0.35.0)
- `@effected/engine` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/files` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/git` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/github-actions` ^0.38.7 -> ^0.38.8 (peer ^0.38.0)
- `@effected/kit` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/markdown` ^0.34.0 -> ^0.35.0 (peer ^0.35.0)
- `@effected/markdown-lint` ^0.3.4 -> ^0.3.5 (peer ^0.3.0)
- `@effected/mcp` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/mcp-kit` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/memfs` ^0.30.0 -> ^0.30.1 (peer ^0.30.0)
- `@effected/package-json` ^0.33.2 -> ^0.33.3 (peer ^0.33.0)
- `@effected/plugin` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/schemastore` ^0.35.0 -> ^0.35.1 (peer ^0.35.0)
- `@effected/templates` ^0.21.2 -> ^0.21.3 (peer ^0.21.0)
- `@effected/toml` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/workspaces` ^0.49.6 -> ^0.49.7 (peer ^0.49.0)
- `@effected/xdg` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)

## 0.27.11

### Maintenance

#### Updates 22 catalog:effected versions

- `@effected/app` ^0.38.0 -> ^0.39.0 (peer ^0.39.0)
- `@effected/bundler` ^0.7.8 -> ^0.7.9 (peer ^0.7.0)
- `@effected/changesets` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/cli` ^0.33.8 -> ^0.34.0 (peer ^0.34.0)
- `@effected/config-file` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/engine` ^0.20.8 -> ^0.21.0 (peer ^0.21.0)
- `@effected/files` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/git` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/github-actions` ^0.38.6 -> ^0.38.7 (peer ^0.38.0)
- `@effected/lockfiles` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/markdown` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/markdown-lint` ^0.3.3 -> ^0.3.4 (peer ^0.3.0)
- `@effected/mcp` ^0.19.9 -> ^0.20.0 (peer ^0.20.0)
- `@effected/memfs` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/package-json` ^0.33.1 -> ^0.33.2 (peer ^0.33.0)
- `@effected/plugin` ^0.6.14 -> ^0.7.0 (peer ^0.7.0)
- `@effected/pnpm` ^0.1.4 -> ^0.2.0 (peer ^0.2.0)
- `@effected/schemastore` ^0.34.1 -> ^0.35.0 (peer ^0.35.0)
- `@effected/templates` ^0.21.1 -> ^0.21.2 (peer ^0.21.0)
- `@effected/toml` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/workspaces` ^0.49.5 -> ^0.49.6 (peer ^0.49.0)
- `@effected/xdg` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)

## 0.27.10

### Maintenance

#### Updates 21 catalog:effected versions

- `@effected/app` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/bundler` ^0.7.7 -> ^0.7.8 (peer ^0.7.0)
- `@effected/changesets` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/cli` ^0.33.7 -> ^0.33.8 (peer ^0.33.0)
- `@effected/cli-kit` ^0.33.1 -> ^0.34.0 (peer ^0.34.0)
- `@effected/config-file` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/engine` ^0.20.7 -> ^0.20.8 (peer ^0.20.0)
- `@effected/files` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/git` ^0.34.1 -> ^0.35.0 (peer ^0.35.0)
- `@effected/github-actions` ^0.38.5 -> ^0.38.6 (peer ^0.38.0)
- `@effected/mcp` ^0.19.8 -> ^0.19.9 (peer ^0.19.0)
- `@effected/memfs` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/package-json` ^0.33.0 -> ^0.33.1 (peer ^0.33.0)
- `@effected/plugin` ^0.6.13 -> ^0.6.14 (peer ^0.6.0)
- `@effected/pnpm` ^0.1.3 -> ^0.1.4 (peer ^0.1.0)
- `@effected/schemastore` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/templates` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/tsconfig-json` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/walker` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/workspaces` ^0.49.4 -> ^0.49.5 (peer ^0.49.0)
- `@effected/xdg` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)

## 0.27.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| rolldown-pnpm-config | devDependency | updated | ^3.0.7 | ^3.1.0 |

- The published `pnpmfile.mjs` bundles the `rolldown-pnpm-config` runtime, so this release ships the 3.1.0 runtime. Its merge of a consumer's settings behaves as before.

### Maintenance

#### Updates 24 catalog:effected versions

- `@effected/app` ^0.36.0 -> ^0.37.0 (peer ^0.37.0)
- `@effected/bundler` ^0.7.6 -> ^0.7.7 (peer ^0.7.0)
- `@effected/changesets` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/cli` ^0.33.6 -> ^0.33.7 (peer ^0.33.0)
- `@effected/cli-kit` ^0.33.0 -> ^0.33.1 (peer ^0.33.0)
- `@effected/config-file` ^0.31.1 -> ^0.32.0 (peer ^0.32.0)
- `@effected/engine` ^0.20.6 -> ^0.20.7 (peer ^0.20.0)
- `@effected/files` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/git` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/github-actions` ^0.38.4 -> ^0.38.5 (peer ^0.38.0)
- `@effected/kit` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/lsp` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/markdown` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/markdown-lint` ^0.3.2 -> ^0.3.3 (peer ^0.3.0)
- `@effected/mcp` ^0.19.7 -> ^0.19.8 (peer ^0.19.0)
- `@effected/mcp-kit` ^0.15.2 -> ^0.16.0 (peer ^0.16.0)
- `@effected/package-json` ^0.32.3 -> ^0.33.0 (peer ^0.33.0)
- `@effected/plugin` ^0.6.12 -> ^0.6.13 (peer ^0.6.0)
- `@effected/sbom` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/schemastore` ^0.33.2 -> ^0.34.0 (peer ^0.34.0)
- `@effected/shell` ^0.3.2 -> ^0.3.3 (peer ^0.3.0)
- `@effected/templates` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)
- `@effected/workspaces` ^0.49.3 -> ^0.49.4 (peer ^0.49.0)
- `@effected/xdg` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)

## 0.27.8

### Maintenance

#### Updates 16 catalog:effected versions

- `@effected/bundler` ^0.7.5 -> ^0.7.6 (peer ^0.7.0)
- `@effected/changesets` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/cli` ^0.33.5 -> ^0.33.6 (peer ^0.33.0)
- `@effected/cli-kit` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/config-file` ^0.31.0 -> ^0.31.1 (peer ^0.31.0)
- `@effected/engine` ^0.20.5 -> ^0.20.6 (peer ^0.20.0)
- `@effected/files` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/github-actions` ^0.38.3 -> ^0.38.4 (peer ^0.38.0)
- `@effected/markdown` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/markdown-lint` ^0.3.1 -> ^0.3.2 (peer ^0.3.0)
- `@effected/mcp` ^0.19.6 -> ^0.19.7 (peer ^0.19.0)
- `@effected/package-json` ^0.32.2 -> ^0.32.3 (peer ^0.32.0)
- `@effected/plugin` ^0.6.11 -> ^0.6.12 (peer ^0.6.0)
- `@effected/schemastore` ^0.33.1 -> ^0.33.2 (peer ^0.33.0)
- `@effected/shell` ^0.3.1 -> ^0.3.2 (peer ^0.3.0)
- `@effected/templates` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)

## 0.27.7

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/mcp` ^0.19.5 -> ^0.19.6 (peer ^0.19.0)
- `@effected/mcp-kit` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/plugin` ^0.6.10 -> ^0.6.11 (peer ^0.6.0)

#### Updates the toolchain catalog entries

- `@effect/tsgo` ^0.73.7 -> ^0.74.1 (peer ^0.74.0)
- `@microsoft/api-extractor` ^7.60.1 -> ^7.60.2
- `@microsoft/api-extractor-model` ^7.33.16 -> ^7.33.17
- `@rsbuild/core` ^2.3.4 -> ^2.3.5
- `rolldown` ^1.3.3 -> ^1.3.4

## 0.27.6

### Maintenance

#### Updates 52 catalog:effected versions

- `@effect/ai-anthropic` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/ai-openai` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/ai-openai-compat` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/ai-openrouter` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/atom-react` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/atom-solid` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/atom-vue` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/chat-discord` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/chat-slack` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/chat-teams` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/chat-telegram` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/chat-whatsapp` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/openapi-generator` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/opentelemetry` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/platform-browser` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/platform-bun` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/platform-node` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/platform-node-shared` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-clickhouse` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-d1` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-libsql` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-mssql` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-mysql2` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-pg` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-pglite` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-sqlite-bun` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-sqlite-do` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-sqlite-node` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-sqlite-react-native` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/sql-sqlite-wasm` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effect/tsgo` ^0.73.4 -> ^0.73.7 (peer ^0.73.0)
- `@effect/vitest` \~4.1.6 -> \~4.1.7 (peer \~4.1.0)
- `@effected/app` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/bundler` ^0.7.4 -> ^0.7.5 (peer ^0.7.0)
- `@effected/changesets` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/cli` ^0.33.4 -> ^0.33.5 (peer ^0.33.0)
- `@effected/cli-kit` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/config-file` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)
- `@effected/engine` ^0.20.4 -> ^0.20.5 (peer ^0.20.0)
- `@effected/github-actions` ^0.38.2 -> ^0.38.3 (peer ^0.38.0)
- `@effected/markdown` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)
- `@effected/markdown-lint` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/mcp` ^0.19.4 -> ^0.19.5 (peer ^0.19.0)
- `@effected/memfs` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/plugin` ^0.6.9 -> ^0.6.10 (peer ^0.6.0)
- `@effected/pnpm` ^0.1.2 -> ^0.1.3 (peer ^0.1.0)
- `@effected/runtimes` ^0.19.3 -> ^0.19.4 (peer ^0.19.0)
- `@effected/tsconfig-json` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/walker` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/workspaces` ^0.49.2 -> ^0.49.3 (peer ^0.49.0)
- `@effected/xdg` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/yaml` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)

## 0.27.5

### Maintenance

#### Updates 18 catalog:effected versions

- `@effected/app` ^0.34.0 -> ^0.35.0 (peer ^0.35.0)
- `@effected/bundler` ^0.7.3 -> ^0.7.4 (peer ^0.7.0)
- `@effected/cli` ^0.33.3 -> ^0.33.4 (peer ^0.33.0)
- `@effected/cli-kit` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/config-file` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/engine` ^0.20.3 -> ^0.20.4 (peer ^0.20.0)
- `@effected/github-actions` ^0.38.1 -> ^0.38.2 (peer ^0.38.0)
- `@effected/jwt` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/lsp` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/mcp` ^0.19.3 -> ^0.19.4 (peer ^0.19.0)
- `@effected/memfs` ^0.26.2 -> ^0.27.0 (peer ^0.27.0)
- `@effected/plugin` ^0.6.8 -> ^0.6.9 (peer ^0.6.0)
- `@effected/pnpm` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/store` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/tsconfig-json` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/walker` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)
- `@effected/workspaces` ^0.49.1 -> ^0.49.2 (peer ^0.49.0)
- `@effected/xdg` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- The Effect family moves to 4.1.6 (`~4.1.6`, peer `~4.1.0`), and the derived graph-wide pins follow it

## 0.27.4

### Maintenance

#### Updates 11 catalog:effected versions

- `@effect/tsgo` ^0.73.2 -> ^0.73.4 (peer ^0.73.0)
- `@effected/bundler` ^0.7.2 -> ^0.7.3 (peer ^0.7.0)
- `@effected/changesets` ^0.6.2 -> ^0.7.0 (peer ^0.7.0)
- `@effected/cli` ^0.33.2 -> ^0.33.3 (peer ^0.33.0)
- `@effected/engine` ^0.20.2 -> ^0.20.3 (peer ^0.20.0)
- `@effected/github-actions` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/glob` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/markdown` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/markdown-lint` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/mcp` ^0.19.2 -> ^0.19.3 (peer ^0.19.0)
- `@effected/plugin` ^0.6.7 -> ^0.6.8 (peer ^0.6.0)

## 0.27.3

### Maintenance

#### Updates 12 catalog:effected versions

- `@effected/bundler` ^0.7.1 -> ^0.7.2 (peer ^0.7.0)
- `@effected/cli` ^0.33.1 -> ^0.33.2 (peer ^0.33.0)
- `@effected/engine` ^0.20.1 -> ^0.20.2 (peer ^0.20.0)
- `@effected/github` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/github-actions` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/jsonl` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/jwt` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/mcp` ^0.19.1 -> ^0.19.2 (peer ^0.19.0)
- `@effected/oidc` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/plugin` ^0.6.6 -> ^0.6.7 (peer ^0.6.0)
- `@effected/shell` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/workspaces` ^0.49.0 -> ^0.49.1 (peer ^0.49.0)

## 0.27.2

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/github-actions` ^0.36.1 -> ^0.37.0 (peer ^0.37.0)

## 0.27.1

### Maintenance

#### Updates 10 catalog:effected versions

- `@effected/bundler` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/changesets` ^0.6.1 -> ^0.6.2 (peer ^0.6.0)
- `@effected/cli` ^0.33.0 -> ^0.33.1 (peer ^0.33.0)
- `@effected/engine` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/git` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/github` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/github-actions` ^0.36.0 -> ^0.36.1 (peer ^0.36.0)
- `@effected/mcp` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/plugin` ^0.6.5 -> ^0.6.6 (peer ^0.6.0)
- `@effected/workspaces` ^0.48.2 -> ^0.49.0 (peer ^0.49.0)

## 0.27.0

### Features

- The `effected` catalog serves the Effect chat adapters `@effect/chat-discord`, `@effect/chat-slack`, `@effect/chat-teams`, `@effect/chat-telegram` and `@effect/chat-whatsapp`, held to the family's minor like every other satellite and pinned graph-wide by the derived overrides

### Maintenance

- The Effect family moves to 4.1.5 (`~4.1.5`, peer `~4.1.0`)

#### Updates 10 catalog:effected versions

- `@effected/bundler` ^0.6.2 -> ^0.7.0 (peer ^0.7.0)
- `@effected/cli` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/cli-kit` ^0.30.0 -> ^0.30.1 (peer ^0.30.0)
- `@effected/engine` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/git` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/github-actions` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/mcp` ^0.18.6 -> ^0.19.0 (peer ^0.19.0)
- `@effected/mcp-kit` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/plugin` ^0.6.4 -> ^0.6.5 (peer ^0.6.0)
- `@effected/workspaces` ^0.48.1 -> ^0.48.2 (peer ^0.48.0)

## 0.26.9

### Maintenance

#### Updates 4 catalog:effected versions

- `@effected/cli` ^0.31.5 -> ^0.32.0 (peer ^0.32.0)
- `@effected/engine` ^0.18.2 -> ^0.19.0 (peer ^0.19.0)
- `@effected/mcp` ^0.18.5 -> ^0.18.6 (peer ^0.18.0)
- `@effected/plugin` ^0.6.3 -> ^0.6.4 (peer ^0.6.0)

## 0.26.8

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.19.2 -> ^0.19.3 (peer ^0.19.0)

## 0.26.7

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.19.1 -> ^0.19.2 (peer ^0.19.0)

## 0.26.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| rolldown-pnpm-config | devDependency | updated | ^2.5.2 | ^3.0.0 |

### Maintenance

#### Updates 15 catalog:effected versions

- `@effected/app` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/bundler` ^0.6.1 -> ^0.6.2 (peer ^0.6.0)
- `@effected/changesets` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/cli-kit` ^0.29.2 -> ^0.30.0 (peer ^0.30.0)
- `@effected/config-file` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/engine` ^0.18.1 -> ^0.18.2 (peer ^0.18.0)
- `@effected/glob` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/lockfiles` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/mcp` ^0.18.4 -> ^0.18.5 (peer ^0.18.0)
- `@effected/npm` ^0.35.0 -> ^0.35.1 (peer ^0.35.0)
- `@effected/pnpm` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/tsconfig-json` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/walker` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/workspaces` ^0.48.0 -> ^0.48.1 (peer ^0.48.0)
- `@effected/xdg` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)

## 0.26.5

### Maintenance

#### Updates 9 catalog:effected versions

- `@effected/bundler` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/changesets` ^0.5.1 -> ^0.6.0 (peer ^0.6.0)
- `@effected/cli-kit` ^0.29.0 -> ^0.29.1 (peer ^0.29.0)
- `@effected/commands` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/github-actions` ^0.33.2 -> ^0.34.0 (peer ^0.34.0)
- `@effected/lockfiles` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/npm` ^0.34.1 -> ^0.35.0 (peer ^0.35.0)
- `@effected/package-json` ^0.32.1 -> ^0.32.2 (peer ^0.32.0)
- `@effected/workspaces` ^0.47.1 -> ^0.48.0 (peer ^0.48.0)

## 0.26.4

### Maintenance

#### Updates 18 catalog:effected versions

- `@effected/app` ^0.32.1 -> ^0.33.0 (peer ^0.33.0)
- `@effected/bundler` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/changesets` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/cli` ^0.31.2 -> ^0.31.3 (peer ^0.31.0)
- `@effected/cli-kit` ^0.28.2 -> ^0.29.0 (peer ^0.29.0)
- `@effected/config-file` ^0.27.1 -> ^0.28.0 (peer ^0.28.0)
- `@effected/engine` ^0.17.2 -> ^0.18.0 (peer ^0.18.0)
- `@effected/github-actions` ^0.33.1 -> ^0.33.2 (peer ^0.33.0)
- `@effected/glob` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/lockfiles` ^0.24.1 -> ^0.25.0 (peer ^0.25.0)
- `@effected/mcp` ^0.18.2 -> ^0.18.3 (peer ^0.18.0)
- `@effected/npm` ^0.34.0 -> ^0.34.1 (peer ^0.34.0)
- `@effected/plugin` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/schemastore` ^0.32.0 -> ^0.33.0 (peer ^0.33.0)
- `@effected/tsconfig-json` ^0.21.1 -> ^0.22.0 (peer ^0.22.0)
- `@effected/walker` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/workspaces` ^0.47.0 -> ^0.47.1 (peer ^0.47.0)
- `@effected/xdg` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)

## 0.26.3

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)

## 0.26.2

### Features

- Serves a third runtime catalog, `effected:exact`: every `effected` entry with its operator stripped, following the frozen Effect-family versions. A tool package writes `catalog:effected:exact` to pin the kit exactly while still moving with every plugin release; libraries keep `catalog:effected` and `catalog:effected:peers`. It derives no override.
- The `effected:build` catalog now carries `ink`, beside React, with its `:peers` twin. It is the renderer the CLI layer's UI runs on, so a repository building on `@effected/cli-kit` takes it from `catalog:effected:build` (dependencies) and `catalog:effected:build:peers` (peers) instead of silk's catalog. `ink` is also exempt from the release-age quarantine, like every other build-catalog member.

### Maintenance

#### Updates 36 catalog:effected versions

- `@effect/ai-anthropic` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/ai-openai` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/ai-openai-compat` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/ai-openrouter` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/atom-react` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/atom-solid` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/atom-vue` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/openapi-generator` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/opentelemetry` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/platform-browser` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/platform-bun` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/platform-node` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/platform-node-shared` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-clickhouse` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-d1` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-libsql` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-mssql` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-mysql2` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-pg` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-pglite` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-sqlite-bun` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-sqlite-do` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-sqlite-node` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-sqlite-react-native` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/sql-sqlite-wasm` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effect/vitest` \~4.1.3 -> \~4.1.4 (peer \~4.1.0)
- `@effected/bundler` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/changesets` ^0.4.1 -> ^0.5.0 (peer ^0.5.0)
- `@effected/cli` ^0.31.0 -> ^0.31.1 (peer ^0.31.0)
- `@effected/cli-kit` ^0.28.1 -> ^0.28.2 (peer ^0.28.0)
- `@effected/engine` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)
- `@effected/mcp` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/memfs` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/plugin` ^0.5.1 -> ^0.5.2 (peer ^0.5.0)
- `@effected/workspaces` ^0.46.0 -> ^0.47.0 (peer ^0.47.0)
- `effect` \~4.1.3 -> \~4.1.4

## 0.26.1

### Bug Fixes

- `@rspack/*` is excluded from `minimumReleaseAge`. The rspack packages publish in lockstep with `@rsbuild/core`, so a fresh rsbuild release no longer fails to resolve while its rspack dependencies are still quarantined.

### Maintenance

#### Updates 20 catalog:effected versions

- `@effected/app` ^0.32.0 -> ^0.32.1 (peer ^0.32.0)
- `@effected/bundler` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/changesets` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/cli` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)
- `@effected/cli-kit` ^0.28.0 -> ^0.28.1 (peer ^0.28.0)
- `@effected/config-file` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/engine` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/github` ^0.32.0 -> ^0.32.1 (peer ^0.32.0)
- `@effected/github-actions` ^0.33.0 -> ^0.33.1 (peer ^0.33.0)
- `@effected/lockfiles` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/mcp` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/memfs` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/npm` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/package-json` ^0.32.0 -> ^0.32.1 (peer ^0.32.0)
- `@effected/plugin` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/shell` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/tsconfig-json` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/walker` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/workspaces` ^0.45.0 -> ^0.46.0 (peer ^0.46.0)
- `@effected/xdg` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)

## 0.26.0

### Bug Fixes

- The `effected` catalog now serves each Effect-family member the plugin pins graph-wide at its exact override version, for example `effect: 4.1.3`, instead of the `~` range it is authored with. pnpm never applies a version-selector override such as `effect@^4.0.0` to a `catalog:` specifier (pnpm/pnpm#17922), so a consumer whose manifests write `catalog:effected` resolved a second, newer `effect` beside the pinned one as soon as Effect published a patch. The authored `~` literal is unchanged, so the catalog sync and the derived peers behave as before, and the `effected:peers` twin keeps its floored `~4.1.0`.
- A repository whose own `pnpm-workspace.yaml` still carries a `catalogs.effected` block from an earlier export keeps its local ranges, because a local entry wins over the plugin's. Re-export the catalogs, or delete that block, to pick up the exact pins.
- The `effected:peers` and `effected:build:peers` catalogs are now visible to consumers. Spell every peer through them (`catalog:effected:peers`, `catalog:effected:build:peers`) and keep `catalog:effected` for `dependencies` and `devDependencies`: `pnpm pack` writes a `catalog:` peer as the served value, so a peer spelled `catalog:effected` would now publish an exact Effect version. Each peers twin floors its ranges to the minor, for example `~4.1.0`.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | config | updated | ~4.1.2 | ~4.1.3 |
| rolldown-pnpm-config | devDependency | updated | ^2.4.5 | ^2.4.6 |

- The `effected` catalog moves the Effect family to 4.1.3, and the derived graph-wide pins follow it. [#1320][#1320]

### Maintenance

- Force release all packages to pin new effect versions.

#### Updates 53 catalog:effected versions

- `@effect/tsgo` ^0.67.5 -> ^0.67.7 (peer ^0.67.0)
- `@effected/app` ^0.31.3 -> ^0.32.0 (peer ^0.32.0)
- `@effected/bundler` ^0.2.1 -> ^0.3.0 (peer ^0.3.0)
- `@effected/changesets` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/cli` ^0.29.1 -> ^0.30.0 (peer ^0.30.0)
- `@effected/cli-kit` ^0.27.2 -> ^0.28.0 (peer ^0.28.0)
- `@effected/commands` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)
- `@effected/config-file` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/crypto` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/engine` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/env` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/files` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/git` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/github` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/github-actions` ^0.32.3 -> ^0.33.0 (peer ^0.33.0)
- `@effected/github-commands` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/github-references` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/glob` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/images` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/jsonc` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/jsonl` ^0.18.1 -> ^0.19.0 (peer ^0.19.0)
- `@effected/jwt` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/kit` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/lockfiles` ^0.23.2 -> ^0.24.0 (peer ^0.24.0)
- `@effected/lsp` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/manifest` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/markdown` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/markdown-lint` ^0.1.1 -> ^0.2.0 (peer ^0.2.0)
- `@effected/mcp` ^0.16.1 -> ^0.17.0 (peer ^0.17.0)
- `@effected/mcp-kit` ^0.14.1 -> ^0.15.0 (peer ^0.15.0)
- `@effected/memfs` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/npm` ^0.32.1 -> ^0.33.0 (peer ^0.33.0)
- `@effected/oidc` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/package-json` ^0.31.2 -> ^0.32.0 (peer ^0.32.0)
- `@effected/plugin` ^0.4.1 -> ^0.5.0 (peer ^0.5.0)
- `@effected/runtimes` ^0.18.3 -> ^0.19.0 (peer ^0.19.0)
- `@effected/s3` ^0.1.1 -> ^0.2.0 (peer ^0.2.0)
- `@effected/sbom` ^0.20.2 -> ^0.21.0 (peer ^0.21.0)
- `@effected/schema-org` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/schemastore` ^0.31.1 -> ^0.32.0 (peer ^0.32.0)
- `@effected/semver` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/shell` ^0.1.1 -> ^0.2.0 (peer ^0.2.0)
- `@effected/source` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/spdx` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/store` ^0.24.1 -> ^0.25.0 (peer ^0.25.0)
- `@effected/templates` ^0.19.1 -> ^0.20.0 (peer ^0.20.0)
- `@effected/toml` ^0.19.1 -> ^0.20.0 (peer ^0.20.0)
- `@effected/tsconfig-json` ^0.20.2 -> ^0.21.0 (peer ^0.21.0)
- `@effected/walker` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/webhooks` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/workspaces` ^0.44.2 -> ^0.45.0 (peer ^0.45.0)
- `@effected/xdg` ^0.19.2 -> ^0.20.0 (peer ^0.20.0)
- `@effected/yaml` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1320]: https://github.com/spencerbeggs/effected/pull/1320

## 0.25.0

### Features

- The plugin now carries the pnpm settings the `effected:build` chain needs. Until now they came only from `@savvy-web/pnpm-plugin-silk`, so a repository that builds with the kit keeps them even if it runs a silk release that drops them, or no silk at all.
  - `minimumReleaseAgeExclude` adds `@effected/*`, so a kit release installs the day it ships. It also adds `@rolldown/*`, `@oxc-project/*` and `@typescript/*`, the platform bindings and type packages that rolldown and TypeScript publish alongside each release and pin exactly.
  - `minimumReleaseAgeExclude` also covers every package the `effected:build` catalog names (`tsdown`, `rolldown`, `rolldown-plugin-dts`, `@tsdown/*`, `@rsbuild/*`, `typescript`, `tsx`, `@types/node`, React and its types). The catalog pins them and moves them only through a deliberate upgrade, so a quarantine there only blocks the upgrade it was chosen for.
  - `publicHoistPattern` hoists `typescript`, `tsx`, `@types/node`, `@types/react` and `@types/react-dom` beside the carrier. The plugin installs the toolchain and keeps it reachable from every workspace package.
  - `allowBuilds` allows `esbuild`, whose postinstall is the only install script in the build chain; tsx pulls it in. Without the entry, `strictDepBuilds` fails the install.
- Each value is silk's for the same key. A repository running both plugins gets lists that union to one copy of each entry and maps that agree, so the merge warns about nothing. A repository's own value for a key still wins.
- The release-age quarantine itself, `strictDepBuilds` and `blockExoticSubdeps` stay with silk. They are repository security policy, not part of the build chain. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/tsgo | config | updated | ^0.63.0 | ^0.67.5 |
| @rsbuild/core | config | updated | ^2.3.0 | ^2.3.1 |
| @tsdown/exe | config | updated | ^0.23.4 | ^0.23.7 |
| rolldown | config | updated | ^1.2.16 | ^1.3.1 |
| tsdown | config | updated | ^0.23.4 | ^0.23.7 |

### Maintenance

#### Updates 23 catalog:effected versions

- `@effected/app` ^0.31.2 -> ^0.31.3 (peer ^0.31.0)
- `@effected/bundler` ^0.2.0 -> ^0.2.1 (peer ^0.2.0)
- `@effected/changesets` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/cli` ^0.29.0 -> ^0.29.1 (peer ^0.29.0)
- `@effected/cli-kit` ^0.27.1 -> ^0.27.2 (peer ^0.27.0)
- `@effected/commands` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/engine` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/git` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)
- `@effected/github` ^0.30.0 -> ^0.31.0 (peer ^0.31.0)
- `@effected/github-actions` ^0.32.2 -> ^0.32.3 (peer ^0.32.0)
- `@effected/jsonl` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/lockfiles` ^0.23.1 -> ^0.23.2 (peer ^0.23.0)
- `@effected/mcp` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)
- `@effected/mcp-kit` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/npm` ^0.32.0 -> ^0.32.1 (peer ^0.32.0)
- `@effected/package-json` ^0.31.1 -> ^0.31.2 (peer ^0.31.0)
- `@effected/plugin` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/runtimes` ^0.18.2 -> ^0.18.3 (peer ^0.18.0)
- `@effected/schemastore` ^0.31.0 -> ^0.31.1 (peer ^0.31.0)
- `@effected/semver` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/store` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/templates` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/workspaces` ^0.44.1 -> ^0.44.2 (peer ^0.44.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.24.0

### Features

- The `effected` catalog adds `@effected/manifest` [#1310][#1310]

#### The `effected:build` catalog

- A second catalog, `effected:build`, holds the build chain `effected package build` runs and the toolchain a package builds against. A repository that builds with the kit takes these from the kit rather than from `@savvy-web/pnpm-plugin-silk`'s `build` catalog:

- `tsdown`, `@tsdown/exe`, `rolldown` and `rolldown-plugin-dts`

- `@microsoft/api-extractor`, `@microsoft/api-extractor-model`, `@microsoft/tsdoc` and `@microsoft/tsdoc-config`

- `typescript`, `@types/node` and `tsx`

- `react`, `react-dom`, `@types/react`, `@types/react-dom` and `@rsbuild/core`

```json
{
  "devDependencies": {
    "typescript": "catalog:effected:build",
    "@types/node": "catalog:effected:build"
  }
}
```

- `rolldown-plugin-dts` sits on `^0.30.0`, the line `tsdown` asks for itself, and the plugin adds no override for it
- No graph-wide override is derived from the catalog
- The pnpmfile admits a TypeScript 7.1 prerelease under `tsdown`, whose own `typescript` peer admits none
- A consumer's own `effected:build` entry wins over the plugin's, and the `:peers` twin stays hidden [#1310][#1310]

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/markdown-lint` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/s3` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/shell` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.23.0

### Features

- The published `effected` catalog gains `@effected/markdown-lint`, `@effected/s3` and `@effected/shell`, each at `^0.1.0`, so consumers can depend on them through `catalog:effected` [#1250][#1250]

### Build System

- The catalog literal moved from `savvy.build.ts` to `lib/build/pnpm-config.plugin.ts`, built by `effected package build`
- The `effected` catalog gains entries for the new `@effected/bundler` and `@effected/changesets` packages [#1249][#1249]

### Maintenance

#### Updates 5 catalog:effected versions

- `@effected/config-file` ^0.25.1 -> ^0.26.0 (peer ^0.26.0)
- `@effected/package-json` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/sbom` ^0.20.1 -> ^0.20.2 (peer ^0.20.0)
- `@effected/schemastore` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/templates` ^0.18.1 -> ^0.19.0 (peer ^0.19.0) [#1249][#1249]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1249]: https://github.com/spencerbeggs/effected/pull/1249

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

## 0.22.0

### Features

- The published `effected` catalog now names `@effected/files` at `^0.1.0`, so consumers resolve it through `catalog:effected`. [#1237][#1237]

### Maintenance

#### Updates 32 catalog:effected versions

- `@effected/app` ^0.31.0 -> ^0.31.1 (peer ^0.31.0)
- `@effected/cli` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/cli-kit` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/config-file` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/engine` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/env` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/github` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/github-actions` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/glob` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/jsonc` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/kit` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/lockfiles` ^0.22.0 -> ^0.22.1 (peer ^0.22.0)
- `@effected/markdown` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/mcp` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/mcp-kit` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/memfs` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/npm` ^0.30.0 -> ^0.30.1 (peer ^0.30.0)
- `@effected/package-json` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/plugin` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/runtimes` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/sbom` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/schemastore` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/semver` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/source` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/store` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/templates` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/toml` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/tsconfig-json` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/walker` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/workspaces` ^0.42.0 -> ^0.43.0 (peer ^0.43.0)
- `@effected/xdg` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/yaml` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

## 0.21.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Features

- The `effected` catalog lists the effected tool's packages: `@effected/plugin`, `@effected/cli`, `@effected/mcp` and `@effected/engine`.
- `publicHoistPattern` now hoists `@effected/plugin`, so its `effected` and `effected-mcp` bins reach every package of a consumer's pnpm workspace even when only one leaf package declares it. [#1229][#1229]

### Documentation

- Four new `effected-renovate` ledger entries for Effect 4.1.2: refs compare by their contents again, `McpServer` JSON-encodes declared tool failures, core fixes that change a tested result, and SQL transaction spans plus idle OTLP exporters.
- `effect-v4-idioms` now says `Ref` and `MutableRef` compare by their current contents, and `effect-v4-module-index` lists core's `Jsonc` and `Json5` parsers.
- The `pnpm-plugin-effected` README and the `effected-packages` skill describe the Effect catalog range without naming a patch release, so they no longer go stale on each Effect patch. [#1229][#1229]

### Refactoring

- The plugin now declares a single `effected` catalog instead of declaring `effect` and `effected` separately and folding them in its `updateConfig` hook. What a consumer installs is unchanged: one `effected` catalog holding the Effect family and the kit, and the same graph-wide Effect pins.
- The graph-wide pins are selected with `overridesFromCatalogs` `include: ["effect", "@effect/*"]`, so a kit package added to the catalog never gains an override. [#1229][#1229]
- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | config | updated | 4.1.1 | 4.1.2 |
| rolldown-pnpm-config | devDependency | updated | ^2.2.1 | ^2.4.0 |

- The `effected` catalog moves the Effect family to 4.1.2, and the derived graph-wide pins follow it.

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

#### Updates 39 catalog:effected versions

- `@effected/app` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/commands` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/config-file` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/crypto` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/env` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/git` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/github` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/github-actions` ^0.30.1 -> ^0.31.0 (peer ^0.31.0)
- `@effected/github-commands` ^0.8.1 -> ^0.9.0 (peer ^0.9.0)
- `@effected/github-references` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/glob` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/images` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/jsonc` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/jsonl` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/jwt` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/lockfiles` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/lsp` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/markdown` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/memfs` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/npm` ^0.29.0 -> ^0.30.0 (peer ^0.30.0)
- `@effected/oidc` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/package-json` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/runtimes` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/sbom` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/schema-org` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/schemastore` ^0.28.1 -> ^0.29.0 (peer ^0.29.0)
- `@effected/schemastore-cli` ^0.28.1 -> ^0.29.0 (peer ^0.29.0)
- `@effected/semver` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/source` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/spdx` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/store` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/templates` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/toml` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/tsconfig-json` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/walker` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/webhooks` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/workspaces` ^0.41.1 -> ^0.42.0 (peer ^0.42.0)
- `@effected/xdg` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/yaml` ^0.27.0 -> ^0.28.0 (peer ^0.28.0) [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.20.0

### Breaking Changes

#### Renamed from @effected/pnpm-plugin-effect

- This package replaces `@effected/pnpm-plugin-effect` and continues its version line. The old name is deprecated and gets no further releases. Before installing, rename `@effected/pnpm-plugin-effect` to `@effected/pnpm-plugin-effected` in `minimumReleaseAgeExclude` if you exempt it there, so the release-age gate admits the new package. Then swap the entry in `configDependencies` for `@effected/pnpm-plugin-effected` at a plain version (no integrity suffix) and reinstall from scratch.

#### One catalog, `effected`

- Consumers see a single catalog, `effected`, with `effect` folded in. The `effect`, `effect:peers` and `effected:peers` catalogs are removed, so every `catalog:effect`, `catalog:effect:peers` and `catalog:effected:peers` reference becomes `catalog:effected`. Peers written `catalog:effected` publish the catalog's install range (for example `effect: ~4.1.1`) rather than a floored one.

#### Effect held to one minor

- The Effect family is held at `~4.1.1` under `lock-minor`, not a caret, and the plugin derives one override per family member so `effect` and every satellite resolve to the catalog version across the whole graph. A caret had let the unattended catalog sync carry consumers onto Effect 4.1 while the published kit was still built on 4.0.x. Rebuilt on Effect 4.1.1: every `@effected/*` peer on `effect` is now `~4.1.0`.

### Bug Fixes

- Releases 0.19.1–0.19.3 of the old name moved the catalog to Effect 4.1 under a kit built on 4.0.7, and crashed consumers at import with `does not provide an export named 'Crypto'`. Do not install them; move to this package. Closes #1146. [#1168][#1168]

### Maintenance

#### Updates 42 catalog:effected versions

- `@effected/app` ^0.29.1 -> ^0.30.0 (peer ^0.30.0)
- `@effected/cli` ^0.24.1 -> ^0.25.0 (peer ^0.25.0)
- `@effected/commands` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/config-file` ^0.22.1 -> ^0.23.0 (peer ^0.23.0)
- `@effected/crypto` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/engine` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/env` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/git` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/github` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/github-actions` ^0.29.1 -> ^0.30.0 (peer ^0.30.0)
- `@effected/github-commands` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/github-references` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/glob` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/images` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/jsonc` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/jsonl` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/jwt` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/lockfiles` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/lsp` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/markdown` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/mcp` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/memfs` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/npm` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/oidc` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/package-json` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/runtimes` ^0.16.2 -> ^0.17.0 (peer ^0.17.0)
- `@effected/sbom` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/schema-org` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/schemastore` ^0.27.1 -> ^0.28.0 (peer ^0.28.0)
- `@effected/schemastore-cli` ^0.27.1 -> ^0.28.0 (peer ^0.28.0)
- `@effected/semver` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/source` ^0.1.1 -> ^0.2.0 (peer ^0.2.0)
- `@effected/spdx` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/store` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/templates` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/toml` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/tsconfig-json` ^0.18.1 -> ^0.19.0 (peer ^0.19.0)
- `@effected/walker` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/webhooks` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/workspaces` ^0.40.1 -> ^0.41.0 (peer ^0.41.0)
- `@effected/xdg` ^0.17.1 -> ^0.18.0 (peer ^0.18.0)
- `@effected/yaml` ^0.26.0 -> ^0.27.0 (peer ^0.27.0) [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.19.3

### Maintenance

#### Updates 27 catalog:effect versions

- `@effect/ai-anthropic` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/ai-openai` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/ai-openai-compat` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/ai-openrouter` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/atom-react` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/atom-solid` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/atom-vue` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/openapi-generator` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/opentelemetry` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/platform-browser` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/platform-bun` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/platform-node` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/platform-node-shared` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-clickhouse` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-d1` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-libsql` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-mssql` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-mysql2` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-pg` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-pglite` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-sqlite-bun` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-sqlite-do` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-sqlite-node` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-sqlite-react-native` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/sql-sqlite-wasm` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `@effect/vitest` ^4.1.0 -> ^4.1.1 (peer ^4.1.0)
- `effect` ^4.1.0 -> ^4.1.1

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.16.1 -> ^0.16.2 (peer ^0.16.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.19.2

### Maintenance

#### Updates 13 catalog:effected versions

- `@effected/app` ^0.29.0 -> ^0.29.1 (peer ^0.29.0)
- `@effected/cli` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/config-file` ^0.22.0 -> ^0.22.1 (peer ^0.22.0)
- `@effected/env` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/git` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/github-actions` ^0.29.0 -> ^0.29.1 (peer ^0.29.0)
- `@effected/schemastore` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/schemastore-cli` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/source` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/tsconfig-json` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/walker` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/workspaces` ^0.40.0 -> ^0.40.1 (peer ^0.40.0)
- `@effected/xdg` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.19.1

### Maintenance

#### Updates 27 catalog:effect versions

- `@effect/ai-anthropic` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/ai-openai` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/ai-openai-compat` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/ai-openrouter` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/atom-react` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/atom-solid` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/atom-vue` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/openapi-generator` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/opentelemetry` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/platform-browser` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/platform-bun` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/platform-node` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/platform-node-shared` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-clickhouse` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-d1` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-libsql` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-mssql` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-mysql2` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-pg` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-pglite` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-sqlite-bun` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-sqlite-do` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-sqlite-node` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-sqlite-react-native` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/sql-sqlite-wasm` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `@effect/vitest` ^4.0.7 -> ^4.1.0 (peer ^4.1.0)
- `effect` ^4.0.7 -> ^4.1.0

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.19.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

#### Updates 41 catalog:effected versions

- `@effected/app` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)
- `@effected/cli` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/commands` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/config-file` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/crypto` ^0.2.1 -> ^0.3.0 (peer ^0.3.0)
- `@effected/engine` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/env` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/git` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/github` ^0.25.1 -> ^0.26.0 (peer ^0.26.0)
- `@effected/github-actions` ^0.28.2 -> ^0.29.0 (peer ^0.29.0)
- `@effected/github-commands` ^0.6.2 -> ^0.7.0 (peer ^0.7.0)
- `@effected/github-references` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/glob` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/images` ^0.6.2 -> ^0.7.0 (peer ^0.7.0)
- `@effected/jsonc` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)
- `@effected/jsonl` ^0.15.4 -> ^0.16.0 (peer ^0.16.0)
- `@effected/jwt` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/lockfiles` ^0.19.5 -> ^0.20.0 (peer ^0.20.0)
- `@effected/lsp` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/markdown` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/mcp` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/memfs` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/npm` ^0.27.1 -> ^0.28.0 (peer ^0.28.0)
- `@effected/oidc` ^0.1.2 -> ^0.2.0 (peer ^0.2.0)
- `@effected/package-json` ^0.26.1 -> ^0.27.0 (peer ^0.27.0)
- `@effected/runtimes` ^0.15.2 -> ^0.16.0 (peer ^0.16.0)
- `@effected/sbom` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/schema-org` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/schemastore` ^0.26.3 -> ^0.27.0 (peer ^0.27.0)
- `@effected/schemastore-cli` ^0.26.3 -> ^0.27.0 (peer ^0.27.0)
- `@effected/semver` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/spdx` ^0.16.1 -> ^0.17.0 (peer ^0.17.0)
- `@effected/store` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/templates` ^0.14.1 -> ^0.15.0 (peer ^0.15.0)
- `@effected/toml` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/tsconfig-json` ^0.17.4 -> ^0.18.0 (peer ^0.18.0)
- `@effected/walker` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/webhooks` ^0.1.3 -> ^0.2.0 (peer ^0.2.0)
- `@effected/workspaces` ^0.39.1 -> ^0.40.0 (peer ^0.40.0)
- `@effected/xdg` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/yaml` ^0.25.1 -> ^0.26.0 (peer ^0.26.0) [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.18.8

### Maintenance

#### Updates 23 catalog:effected versions

- `@effected/app` ^0.27.1 -> ^0.28.0 (peer ^0.28.0)
- `@effected/cli` ^0.22.2 -> ^0.23.0 (peer ^0.23.0)
- `@effected/commands` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/config-file` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)
- `@effected/engine` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/env` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/git` ^0.25.1 -> ^0.26.0 (peer ^0.26.0)
- `@effected/github-actions` ^0.28.1 -> ^0.28.2 (peer ^0.28.0)
- `@effected/glob` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/images` ^0.6.1 -> ^0.6.2 (peer ^0.6.0)
- `@effected/jsonc` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/jsonl` ^0.15.3 -> ^0.15.4 (peer ^0.15.0)
- `@effected/mcp` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/memfs` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/npm` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/package-json` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/schemastore` ^0.26.2 -> ^0.26.3 (peer ^0.26.0)
- `@effected/schemastore-cli` ^0.26.2 -> ^0.26.3 (peer ^0.26.0)
- `@effected/store` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/tsconfig-json` ^0.17.3 -> ^0.17.4 (peer ^0.17.0)
- `@effected/walker` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)
- `@effected/workspaces` ^0.39.0 -> ^0.39.1 (peer ^0.39.0)
- `@effected/xdg` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.18.7

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/github` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.18.6

### Maintenance

#### Updates 18 catalog:effected versions

- `@effected/app` ^0.27.0 -> ^0.27.1 (peer ^0.27.0)
- `@effected/cli` ^0.22.1 -> ^0.22.2 (peer ^0.22.0)
- `@effected/commands` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/config-file` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/crypto` ^0.2.0 -> ^0.2.1 (peer ^0.2.0)
- `@effected/git` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/github-actions` ^0.28.0 -> ^0.28.1 (peer ^0.28.0)
- `@effected/jsonl` ^0.15.2 -> ^0.15.3 (peer ^0.15.0)
- `@effected/lockfiles` ^0.19.4 -> ^0.19.5 (peer ^0.19.0)
- `@effected/npm` ^0.26.2 -> ^0.27.0 (peer ^0.27.0)
- `@effected/package-json` ^0.25.2 -> ^0.26.0 (peer ^0.26.0)
- `@effected/sbom` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/spdx` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)
- `@effected/tsconfig-json` ^0.17.2 -> ^0.17.3 (peer ^0.17.0)
- `@effected/walker` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/webhooks` ^0.1.2 -> ^0.1.3 (peer ^0.1.0)
- `@effected/workspaces` ^0.38.1 -> ^0.39.0 (peer ^0.39.0)
- `@effected/xdg` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.18.5

### Maintenance

#### Updates 1 catalog:effect version

- `@effect/tsgo` ^0.56.0 -> ^0.56.1 (peer ^0.56.0)

#### Updates 22 catalog:effected versions

- `@effected/app` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/cli` ^0.22.0 -> ^0.22.1 (peer ^0.22.0)
- `@effected/config-file` ^0.19.1 -> ^0.20.0 (peer ^0.20.0)
- `@effected/crypto` ^0.1.1 -> ^0.2.0 (peer ^0.2.0)
- `@effected/github` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/github-actions` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)
- `@effected/lockfiles` ^0.19.3 -> ^0.19.4 (peer ^0.19.0)
- `@effected/markdown` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/memfs` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/npm` ^0.26.1 -> ^0.26.2 (peer ^0.26.0)
- `@effected/package-json` ^0.25.1 -> ^0.25.2 (peer ^0.25.0)
- `@effected/runtimes` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/schemastore` ^0.26.1 -> ^0.26.2 (peer ^0.26.0)
- `@effected/schemastore-cli` ^0.26.1 -> ^0.26.2 (peer ^0.26.0)
- `@effected/semver` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/store` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/tsconfig-json` ^0.17.1 -> ^0.17.2 (peer ^0.17.0)
- `@effected/walker` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/webhooks` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/workspaces` ^0.38.0 -> ^0.38.1 (peer ^0.38.0)
- `@effected/xdg` ^0.14.1 -> ^0.15.0 (peer ^0.15.0)
- `@effected/yaml` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.18.4

### Maintenance

#### Updates 21 catalog:effected versions

- `@effected/app` ^0.25.1 -> ^0.26.0 (peer ^0.26.0)
- `@effected/cli` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/config-file` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/github` ^0.23.1 -> ^0.24.0 (peer ^0.24.0)
- `@effected/github-actions` ^0.26.0 -> ^0.27.0 (peer ^0.27.0)
- `@effected/github-commands` ^0.6.1 -> ^0.6.2 (peer ^0.6.0)
- `@effected/images` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/jsonl` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/lockfiles` ^0.19.2 -> ^0.19.3 (peer ^0.19.0)
- `@effected/markdown` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/npm` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/package-json` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/runtimes` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/sbom` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/schemastore` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/schemastore-cli` ^0.26.0 -> ^0.26.1 (peer ^0.26.0)
- `@effected/semver` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/store` ^0.17.1 -> ^0.18.0 (peer ^0.18.0)
- `@effected/workspaces` ^0.37.0 -> ^0.38.0 (peer ^0.38.0)
- `@effected/xdg` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/yaml` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.18.3

### Maintenance

#### Updates 29 catalog:effected versions

- `@effected/app` ^0.25.0 -> ^0.25.1 (peer ^0.25.0)
- `@effected/cli` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/commands` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/config-file` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/git` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/github` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/github-actions` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/github-commands` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/images` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/jsonc` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/jsonl` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/jwt` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/lockfiles` ^0.19.1 -> ^0.19.2 (peer ^0.19.0)
- `@effected/markdown` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/npm` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/oidc` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/package-json` ^0.24.1 -> ^0.25.0 (peer ^0.25.0)
- `@effected/runtimes` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/sbom` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/schemastore` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/schemastore-cli` ^0.25.0 -> ^0.26.0 (peer ^0.26.0)
- `@effected/semver` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/store` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)
- `@effected/templates` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/toml` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/tsconfig-json` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)
- `@effected/workspaces` ^0.36.1 -> ^0.37.0 (peer ^0.37.0)
- `@effected/xdg` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/yaml` ^0.23.0 -> ^0.24.0 (peer ^0.24.0) [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.18.2

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/crypto` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/oidc` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/webhooks` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.18.1

### Maintenance

#### Updates 7 catalog:effected versions

- `@effected/github` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/github-actions` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/lockfiles` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/npm` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/package-json` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/sbom` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/workspaces` ^0.36.0 -> ^0.36.1 (peer ^0.36.0) [#1051][#1051]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1051]: https://github.com/spencerbeggs/effected/pull/1051

## 0.18.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

#### Updates 38 catalog:effected versions

- `@effected/app` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/cli` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/commands` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/config-file` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/engine` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/env` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/git` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/github` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/github-actions` ^0.23.1 -> ^0.24.0 (peer ^0.24.0)
- `@effected/github-commands` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/github-references` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/glob` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/images` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/jsonc` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/jsonl` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/jwt` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/lockfiles` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/lsp` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/markdown` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/mcp` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/memfs` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/npm` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/package-json` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/runtimes` ^0.13.1 -> ^0.14.0 (peer ^0.14.0)
- `@effected/sbom` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/schema-org` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/schemastore` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/schemastore-cli` ^0.24.0 -> ^0.25.0 (peer ^0.25.0)
- `@effected/semver` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/spdx` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/store` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/templates` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/toml` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/tsconfig-json` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/walker` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/workspaces` ^0.35.0 -> ^0.36.0 (peer ^0.36.0)
- `@effected/xdg` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/yaml` ^0.22.0 -> ^0.23.0 (peer ^0.23.0) [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.17.2

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/github-actions` ^0.23.0 -> ^0.23.1 (peer ^0.23.0)
- `@effected/markdown` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.17.1

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.17.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

#### Updates 38 catalog:effected versions

- `@effected/app` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/cli` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/commands` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/config-file` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/engine` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/env` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/git` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/github` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/github-actions` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/github-commands` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/github-references` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/glob` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/images` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/jsonc` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/jsonl` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/jwt` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/lockfiles` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/lsp` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/markdown` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/mcp` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/memfs` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/npm` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/package-json` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/runtimes` ^0.12.1 -> ^0.13.0 (peer ^0.13.0)
- `@effected/sbom` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/schema-org` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/schemastore` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/schemastore-cli` ^0.23.0 -> ^0.24.0 (peer ^0.24.0)
- `@effected/semver` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/spdx` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/store` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/templates` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/toml` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/tsconfig-json` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/walker` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/workspaces` ^0.34.1 -> ^0.35.0 (peer ^0.35.0)
- `@effected/xdg` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/yaml` ^0.21.0 -> ^0.22.0 (peer ^0.22.0) [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.16.1

### Maintenance

#### Updates 27 catalog:effect versions

- `@effect/ai-anthropic` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/ai-openai` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/ai-openai-compat` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/ai-openrouter` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/atom-react` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/atom-solid` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/atom-vue` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/openapi-generator` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/opentelemetry` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/platform-browser` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/platform-bun` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/platform-node` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/platform-node-shared` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-clickhouse` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-d1` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-libsql` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-mssql` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-mysql2` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-pg` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-pglite` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-sqlite-bun` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-sqlite-do` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-sqlite-node` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-sqlite-react-native` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/sql-sqlite-wasm` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `@effect/vitest` ^4.0.4 -> ^4.0.5 (peer ^4.0.0)
- `effect` ^4.0.4 -> ^4.0.5

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.12.0 -> ^0.12.1 (peer ^0.12.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.16.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

#### Updates 38 catalog:effected versions

- `@effected/app` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/cli` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/commands` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/config-file` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/engine` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/env` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/git` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/github` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/github-actions` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/github-commands` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/github-references` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/glob` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/images` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/jsonc` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/jsonl` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/jwt` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/lockfiles` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/lsp` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/markdown` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/mcp` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/memfs` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/npm` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/package-json` ^0.21.0 -> ^0.22.0 (peer ^0.22.0)
- `@effected/runtimes` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/sbom` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/schema-org` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/schemastore` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/schemastore-cli` ^0.22.0 -> ^0.23.0 (peer ^0.23.0)
- `@effected/semver` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/spdx` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/store` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/templates` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/toml` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/tsconfig-json` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/walker` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/workspaces` ^0.33.0 -> ^0.34.0 (peer ^0.34.0)
- `@effected/xdg` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/yaml` ^0.20.0 -> ^0.21.0 (peer ^0.21.0) [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.15.0

### Features

#### Catalog-derived Effect overrides

- The hand-written 27-entry hold override block is replaced by `overridesFromCatalogs: { catalog: "effect" }`. At build time it derives one line-scoped `"<name>@^4.0.0": "<catalog version>"` override per family member, and `"@effect/tsgo@^0.51.0": "0.51.1"` for tsgo on its own 0.x line, so the pins move with the catalog. The whole 4.x graph, devDependencies and their closures included, resolves to the catalog's `effect`, and a missing core now fails the install loudly.

- The `effect` catalog returns to carets under `lock-minor` (`@effect/tsgo` stays exact), now at `^4.0.3`. The two platform-node-shared bridge entries stay. [#1000][#1000]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| rolldown-pnpm-config | devDependency | updated | ^2.0.3 | ^2.1.0 |

### Maintenance

#### Updates 38 catalog:effected versions

- `@effected/app` ^0.21.3 -> ^0.22.0 (peer ^0.22.0)
- `@effected/cli` ^0.16.2 -> ^0.17.0 (peer ^0.17.0)
- `@effected/commands` ^0.11.1 -> ^0.12.0 (peer ^0.12.0)
- `@effected/config-file` ^0.14.3 -> ^0.15.0 (peer ^0.15.0)
- `@effected/engine` ^0.4.1 -> ^0.5.0 (peer ^0.5.0)
- `@effected/env` ^0.1.2 -> ^0.2.0 (peer ^0.2.0)
- `@effected/git` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)
- `@effected/github` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/github-actions` ^0.20.4 -> ^0.21.0 (peer ^0.21.0)
- `@effected/github-commands` ^0.2.2 -> ^0.3.0 (peer ^0.3.0)
- `@effected/github-references` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/glob` ^0.10.1 -> ^0.11.0 (peer ^0.11.0)
- `@effected/images` ^0.1.2 -> ^0.2.0 (peer ^0.2.0)
- `@effected/jsonc` ^0.15.2 -> ^0.16.0 (peer ^0.16.0)
- `@effected/jsonl` ^0.11.1 -> ^0.12.0 (peer ^0.12.0)
- `@effected/jwt` ^0.1.1 -> ^0.2.0 (peer ^0.2.0)
- `@effected/lockfiles` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/lsp` ^0.1.2 -> ^0.2.0 (peer ^0.2.0)
- `@effected/markdown` ^0.15.2 -> ^0.16.0 (peer ^0.16.0)
- `@effected/mcp` ^0.5.1 -> ^0.6.0 (peer ^0.6.0)
- `@effected/memfs` ^0.14.1 -> ^0.15.0 (peer ^0.15.0)
- `@effected/npm` ^0.20.1 -> ^0.21.0 (peer ^0.21.0)
- `@effected/package-json` ^0.20.2 -> ^0.21.0 (peer ^0.21.0)
- `@effected/runtimes` ^0.10.3 -> ^0.11.0 (peer ^0.11.0)
- `@effected/sbom` ^0.10.2 -> ^0.11.0 (peer ^0.11.0)
- `@effected/schema-org` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/schemastore` ^0.21.5 -> ^0.22.0 (peer ^0.22.0)
- `@effected/schemastore-cli` ^0.21.5 -> ^0.22.0 (peer ^0.22.0)
- `@effected/semver` ^0.11.1 -> ^0.12.0 (peer ^0.12.0)
- `@effected/spdx` ^0.12.1 -> ^0.13.0 (peer ^0.13.0)
- `@effected/store` ^0.13.2 -> ^0.14.0 (peer ^0.14.0)
- `@effected/templates` ^0.10.1 -> ^0.11.0 (peer ^0.11.0)
- `@effected/toml` ^0.11.2 -> ^0.12.0 (peer ^0.12.0)
- `@effected/tsconfig-json` ^0.13.1 -> ^0.14.0 (peer ^0.14.0)
- `@effected/walker` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/workspaces` ^0.32.1 -> ^0.33.0 (peer ^0.33.0)
- `@effected/xdg` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/yaml` ^0.19.2 -> ^0.20.0 (peer ^0.20.0) [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.14.0

### Bug Fixes

#### Hold every Effect package at exactly 4.0.2

- 0\.13.15 catalogued the `@effect/*` packages at `^4.0.3` while `effect` stayed at `^4.0.2`. `effect@4.0.3` never reached npm (Effect-TS/effect#8994), so a project that adopted 0.13.15 resolved 4.0.3 packages next to `effect@4.0.2`, and the program crashed when it imported them.

- Every entry in the `effect` catalog is now an exact version (`4.0.2`, and `0.51.1` for `@effect/tsgo`) with `strategy: "lock"`, so `catalog:effect` and `catalog:effect:peers` both resolve exactly that version.

- New `overrides` pin `effect` and all 26 `@effect/*` packages to `4.0.2` for any `^4.0.0` request anywhere in the dependency graph. They also cover packages pulled in by other packages, which a catalog cannot reach. They are scoped to the 4.x line, so a tool still built on an Effect release candidate keeps its own version.

- The overrides will be removed once `effect@4.0.3` is on npm. [#997][#997]

### Maintenance

#### Updates 38 catalog:effected versions

- `@effected/app` ^0.21.2 -> ^0.21.3 (peer ^0.21.0)
- `@effected/cli` ^0.16.1 -> ^0.16.2 (peer ^0.16.0)
- `@effected/commands` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/config-file` ^0.14.2 -> ^0.14.3 (peer ^0.14.0)
- `@effected/engine` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/env` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/git` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/github` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/github-actions` ^0.20.3 -> ^0.20.4 (peer ^0.20.0)
- `@effected/github-commands` ^0.2.1 -> ^0.2.2 (peer ^0.2.0)
- `@effected/github-references` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/glob` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/images` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/jsonc` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/jsonl` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/jwt` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/lockfiles` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/lsp` ^0.1.1 -> ^0.1.2 (peer ^0.1.0)
- `@effected/markdown` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/mcp` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/memfs` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/npm` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/package-json` ^0.20.1 -> ^0.20.2 (peer ^0.20.0)
- `@effected/runtimes` ^0.10.2 -> ^0.10.3 (peer ^0.10.0)
- `@effected/sbom` ^0.10.1 -> ^0.10.2 (peer ^0.10.0)
- `@effected/schema-org` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/schemastore` ^0.21.4 -> ^0.21.5 (peer ^0.21.0)
- `@effected/schemastore-cli` ^0.21.4 -> ^0.21.5 (peer ^0.21.0)
- `@effected/semver` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/spdx` ^0.12.0 -> ^0.12.1 (peer ^0.12.0)
- `@effected/store` ^0.13.1 -> ^0.13.2 (peer ^0.13.0)
- `@effected/templates` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/toml` ^0.11.1 -> ^0.11.2 (peer ^0.11.0)
- `@effected/tsconfig-json` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/walker` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/workspaces` ^0.32.0 -> ^0.32.1 (peer ^0.32.0)
- `@effected/xdg` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/yaml` ^0.19.1 -> ^0.19.2 (peer ^0.19.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.13.15

### Maintenance

#### Updates 26 catalog:effect versions

- `@effect/ai-anthropic` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/ai-openai` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/ai-openai-compat` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/ai-openrouter` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/atom-react` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/atom-solid` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/atom-vue` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/openapi-generator` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/opentelemetry` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/platform-browser` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/platform-bun` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/platform-node` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/platform-node-shared` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-clickhouse` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-d1` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-libsql` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-mssql` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-mysql2` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-pg` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-pglite` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-sqlite-bun` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-sqlite-do` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-sqlite-node` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-sqlite-react-native` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/sql-sqlite-wasm` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)
- `@effect/vitest` ^4.0.2 -> ^4.0.3 (peer ^4.0.0)

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.10.1 -> ^0.10.2 (peer ^0.10.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.14

### Maintenance

#### Updates 7 catalog:effected versions

- `@effected/cli` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)
- `@effected/env` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/github` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/github-actions` ^0.20.2 -> ^0.20.3 (peer ^0.20.0)
- `@effected/github-commands` ^0.2.0 -> ^0.2.1 (peer ^0.2.0)
- `@effected/images` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)
- `@effected/lsp` ^0.1.0 -> ^0.1.1 (peer ^0.1.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.13

### Features

- The `effected` catalog lists `@effected/jwt` at `^0.1.0`. [#984][#984]

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/github` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/github-actions` ^0.20.1 -> ^0.20.2 (peer ^0.20.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#984]: https://github.com/spencerbeggs/effected/pull/984

## 0.13.12

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/cli` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/schemastore` ^0.21.3 -> ^0.21.4 (peer ^0.21.0)
- `@effected/schemastore-cli` ^0.21.3 -> ^0.21.4 (peer ^0.21.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.11

### Features

- The `effected` catalog lists `@effected/images` at `^0.1.0`. [#977][#977]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#977]: https://github.com/spencerbeggs/effected/pull/977

## 0.13.10

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.9

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/jsonl` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.8

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/cli` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/schemastore` ^0.21.2 -> ^0.21.3 (peer ^0.21.0)
- `@effected/schemastore-cli` ^0.21.2 -> ^0.21.3 (peer ^0.21.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.7

### Maintenance

- The `effect` catalog ranges move from `^4.0.1` to `^4.0.2`, tracking the Effect 4.0.2 patch release. [#959][#959]

#### Updates 7 catalog:effected versions

- `@effected/cli` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/github-commands` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/package-json` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/sbom` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/schemastore` ^0.21.1 -> ^0.21.2 (peer ^0.21.0)
- `@effected/schemastore-cli` ^0.21.1 -> ^0.21.2 (peer ^0.21.0)
- `@effected/spdx` ^0.11.0 -> ^0.12.0 (peer ^0.12.0) [#959][#959]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#959]: https://github.com/spencerbeggs/effected/pull/959

## 0.13.6

### Features

- The `effected` catalog lists `@effected/lsp` at `^0.1.0`.

### Maintenance

#### Updates 11 catalog:effected versions

- `@effected/app` ^0.21.1 -> ^0.21.2 (peer ^0.21.0)
- `@effected/cli` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/engine` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/jsonc` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/markdown` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/mcp` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/schemastore` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/schemastore-cli` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/store` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/workspaces` ^0.31.0 -> ^0.32.0 (peer ^0.32.0)
- `@effected/yaml` ^0.19.0 -> ^0.19.1 (peer ^0.19.0) [#944][#944]
- The `effect` catalog moves `@effect/tsgo` to `0.48.1` (peer `0.48.0`). [#944][#944]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.13.5

### Maintenance

#### Updates 27 catalog:effect versions

- `@effect/ai-anthropic` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/ai-openai` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/ai-openai-compat` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/ai-openrouter` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/atom-react` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/atom-solid` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/atom-vue` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/openapi-generator` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/opentelemetry` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/platform-browser` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/platform-bun` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/platform-node` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/platform-node-shared` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-clickhouse` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-d1` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-libsql` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-mssql` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-mysql2` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-pg` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-pglite` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-sqlite-bun` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-sqlite-do` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-sqlite-node` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-sqlite-react-native` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/sql-sqlite-wasm` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `@effect/vitest` ^4.0.0 -> ^4.0.1 (peer ^4.0.0)
- `effect` ^4.0.0 -> ^4.0.1

#### Updates 1 catalog:effected version

- `@effected/toml` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.4

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/app` ^0.21.0 -> ^0.21.1 (peer ^0.21.0)
- `@effected/config-file` ^0.14.1 -> ^0.14.2 (peer ^0.14.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.3

### Maintenance

#### Updates 7 catalog:effected versions

- `@effected/app` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/cli` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/config-file` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/github` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/schemastore` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/schemastore-cli` ^0.20.0 -> ^0.21.0 (peer ^0.21.0)
- `@effected/store` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.2

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/schemastore` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/schemastore-cli` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.1

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/schemastore` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)
- `@effected/schemastore-cli` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.13.0

### Breaking Changes

- The `effect` and `effect:peers` catalogs give `effect` and every `@effect/*` package the range `^4.0.0` under the `lock-minor` strategy, in place of an exact release-candidate pin. Your lockfile now holds the exact `effect` version, so a fresh resolve can pick up a newer `4.x`. `@effect/tsgo` is `0.47.2` (peer `0.47.0`).
- `catalog:effected` names every `@effected` package at its new minor. Bump the `configDependencies` pin (version and integrity together), then reinstall without the old lockfile, or the previous catalog versions keep resolving.

### Features

- The managed `catalog:effected` now covers the kit's two new packages, each at `^0.1.0` (peer `^0.1.0`, `lock-minor`): `@effected/env`, environment and audience detection, and `@effected/github-commands`, the GitHub Actions workflow-command grammar. [#905][#905]

### Bug Fixes

- The scoped `@effect/platform-node-shared` override now also covers the `4.0.0-rc.118` parent. Tools still built on that release candidate take `@effect/platform-node-shared` with a caret, which a fresh resolve would pair with the stable `4.0.0` package built for a different `effect`. The override keeps it at `4.0.0-rc.118` under that parent only, so a stable install is never touched. [#910][#910]

### Maintenance

#### Updates 33 catalog:effected versions

- `@effected/app` ^0.19.1 -> ^0.20.0 (peer ^0.20.0)
- `@effected/cli` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/commands` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/config-file` ^0.13.1 -> ^0.14.0 (peer ^0.14.0)
- `@effected/engine` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/git` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/github` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/github-actions` ^0.19.1 -> ^0.20.0 (peer ^0.20.0)
- `@effected/github-references` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/glob` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/jsonc` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/jsonl` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/lockfiles` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/markdown` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/mcp` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/memfs` ^0.13.1 -> ^0.14.0 (peer ^0.14.0)
- `@effected/npm` ^0.19.1 -> ^0.20.0 (peer ^0.20.0)
- `@effected/package-json` ^0.19.1 -> ^0.20.0 (peer ^0.20.0)
- `@effected/runtimes` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/sbom` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/schema-org` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/schemastore` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/schemastore-cli` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/semver` ^0.10.1 -> ^0.11.0 (peer ^0.11.0)
- `@effected/spdx` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/store` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/templates` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/toml` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/tsconfig-json` ^0.12.2 -> ^0.13.0 (peer ^0.13.0)
- `@effected/walker` ^0.14.1 -> ^0.15.0 (peer ^0.15.0)
- `@effected/workspaces` ^0.30.4 -> ^0.31.0 (peer ^0.31.0)
- `@effected/xdg` ^0.8.2 -> ^0.9.0 (peer ^0.9.0)
- `@effected/yaml` ^0.18.0 -> ^0.19.0 (peer ^0.19.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.12.8

### Maintenance

#### Updates 6 catalog:effected versions

- `@effected/app` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/memfs` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/npm` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/tsconfig-json` ^0.12.1 -> ^0.12.2 (peer ^0.12.0)
- `@effected/walker` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/workspaces` ^0.30.3 -> ^0.30.4 (peer ^0.30.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.12.7

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/workspaces` ^0.30.2 -> ^0.30.3 (peer ^0.30.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.12.6

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/memfs` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/xdg` ^0.8.1 -> ^0.8.2 (peer ^0.8.0) [#890][#890]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#890]: https://github.com/spencerbeggs/effected/pull/890

## 0.12.5

### Maintenance

#### Updates 8 catalog:effected versions

- `@effected/config-file` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/git` ^0.18.1 -> ^0.19.0 (peer ^0.19.0)
- `@effected/github-actions` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/memfs` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/tsconfig-json` ^0.12.0 -> ^0.12.1 (peer ^0.12.0)
- `@effected/walker` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/workspaces` ^0.30.1 -> ^0.30.2 (peer ^0.30.0)
- `@effected/xdg` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.12.4

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/github-actions` ^0.18.1 -> ^0.19.0 (peer ^0.19.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.12.3

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/schemastore` ^0.16.1 -> ^0.17.0 (peer ^0.17.0)
- `@effected/schemastore-cli` ^0.16.1 -> ^0.17.0 (peer ^0.17.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.12.2

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/schemastore` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)
- `@effected/schemastore-cli` ^0.16.0 -> ^0.16.1 (peer ^0.16.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.12.1

### Bug Fixes

- Consumers get a scoped override that keeps tools still built on effect rc.117 from crashing at startup. `@effect/platform-node@4.0.0-rc.117` takes `@effect/platform-node-shared` with a caret, so a fresh resolve paired it with the rc.118 shared package. That package imports `effect/process/ChildProcess`, which rc.117 does not ship. The override pins the shared package to `4.0.0-rc.117` under that parent only, so no install on rc.118 is touched, and a consumer's own `overrides` are kept alongside it; a consumer value for the same selector wins. [#866][#866]

### Maintenance

#### Updates 7 catalog:effected versions

- `@effected/git` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/github-actions` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/package-json` ^0.19.0 -> ^0.19.1 (peer ^0.19.0)
- `@effected/sbom` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/semver` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/templates` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/workspaces` ^0.30.0 -> ^0.30.1 (peer ^0.30.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#866]: https://github.com/spencerbeggs/effected/pull/866

## 0.12.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Features

- The `effect` and `effect:peers` catalogs pin `effect` and every `@effect/*` package to exactly `4.0.0-rc.118`, and `catalog:effected` names every `@effected` package at its new minor (for example `@effected/workspaces ^0.30.0`). Bump the `configDependencies` pin (version and integrity together), then reinstall without the old lockfile, or the previous catalog versions keep resolving. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.11.4

### Maintenance

#### Updates 6 catalog:effected versions

- `@effected/github-actions` ^0.17.0 -> ^0.17.1 (peer ^0.17.0)
- `@effected/lockfiles` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/markdown` ^0.12.1 -> ^0.13.0 (peer ^0.13.0)
- `@effected/npm` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/package-json` ^0.18.0 -> ^0.18.1 (peer ^0.18.0)
- `@effected/workspaces` ^0.28.0 -> ^0.29.0 (peer ^0.29.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.11.3

### Maintenance

#### Updates 6 catalog:effected versions

- `@effected/github-actions` ^0.16.1 -> ^0.17.0 (peer ^0.17.0)
- `@effected/lockfiles` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/npm` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/package-json` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/sbom` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/workspaces` ^0.27.0 -> ^0.28.0 (peer ^0.28.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.11.2

### Maintenance

#### Updates 6 catalog:effected versions

- `@effected/cli` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/mcp` ^0.1.1 -> ^0.2.0 (peer ^0.2.0)
- `@effected/memfs` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/schemastore` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/schemastore-cli` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/workspaces` ^0.26.0 -> ^0.27.0 (peer ^0.27.0) [#840][#840]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#840]: https://github.com/spencerbeggs/effected/pull/840

## 0.11.1

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/github` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/github-actions` ^0.16.0 -> ^0.16.1 (peer ^0.16.0) [#824][#824]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#824]: https://github.com/spencerbeggs/effected/pull/824

## 0.11.0

### Features

- The managed `catalog:effected` now covers the kit's two new packages, each at `^0.1.0` (peer `^0.1.0`, `lock-minor`): `@effected/engine`, the platform-free primitives shared across a tool's front ends, and `@effected/mcp`, the MCP server boundary. [#821][#821]

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/schemastore-cli` ^0.15.0 -> ^0.15.1 (peer ^0.15.0) [#821][#821]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#821]: https://github.com/spencerbeggs/effected/pull/821

## 0.10.1

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.10.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Maintenance

#### Updates 31 catalog:effected versions

- `@effected/app` ^0.17.0 -> ^0.18.0 (peer ^0.18.0)
- `@effected/cli` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/commands` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/config-file` ^0.11.1 -> ^0.12.0 (peer ^0.12.0)
- `@effected/git` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/github` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/github-actions` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/github-references` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/glob` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/jsonc` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/jsonl` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/lockfiles` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/markdown` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/memfs` ^0.8.1 -> ^0.9.0 (peer ^0.9.0)
- `@effected/npm` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/package-json` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)
- `@effected/runtimes` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/sbom` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/schema-org` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/schemastore` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/schemastore-cli` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/semver` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/spdx` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/store` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/templates` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/toml` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/tsconfig-json` ^0.10.1 -> ^0.11.0 (peer ^0.11.0)
- `@effected/walker` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/workspaces` ^0.24.1 -> ^0.25.0 (peer ^0.25.0)
- `@effected/xdg` ^0.6.1 -> ^0.7.0 (peer ^0.7.0)
- `@effected/yaml` ^0.16.0 -> ^0.17.0 (peer ^0.17.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.9.3

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.9.2

### Maintenance

#### Updates 7 catalog:effected versions

- `@effected/config-file` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/github-actions` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/memfs` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/tsconfig-json` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/walker` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/workspaces` ^0.24.0 -> ^0.24.1 (peer ^0.24.0)
- `@effected/xdg` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.9.1

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/workspaces` ^0.23.0 -> ^0.24.0 (peer ^0.24.0) [#797][#797]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#797]: https://github.com/spencerbeggs/effected/pull/797

## 0.9.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

#### Updates 31 catalog:effected versions

- `@effected/app` ^0.16.3 -> ^0.17.0 (peer ^0.17.0)
- `@effected/cli` ^0.5.2 -> ^0.6.0 (peer ^0.6.0)
- `@effected/commands` ^0.7.2 -> ^0.8.0 (peer ^0.8.0)
- `@effected/config-file` ^0.10.1 -> ^0.11.0 (peer ^0.11.0)
- `@effected/git` ^0.15.2 -> ^0.16.0 (peer ^0.16.0)
- `@effected/github` ^0.10.2 -> ^0.11.0 (peer ^0.11.0)
- `@effected/github-actions` ^0.13.4 -> ^0.14.0 (peer ^0.14.0)
- `@effected/github-references` ^0.3.1 -> ^0.4.0 (peer ^0.4.0)
- `@effected/glob` ^0.6.1 -> ^0.7.0 (peer ^0.7.0)
- `@effected/jsonc` ^0.11.1 -> ^0.12.0 (peer ^0.12.0)
- `@effected/jsonl` ^0.5.1 -> ^0.6.0 (peer ^0.6.0)
- `@effected/lockfiles` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/markdown` ^0.10.1 -> ^0.11.0 (peer ^0.11.0)
- `@effected/memfs` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/npm` ^0.14.2 -> ^0.15.0 (peer ^0.15.0)
- `@effected/package-json` ^0.15.1 -> ^0.16.0 (peer ^0.16.0)
- `@effected/runtimes` ^0.6.2 -> ^0.7.0 (peer ^0.7.0)
- `@effected/sbom` ^0.6.2 -> ^0.7.0 (peer ^0.7.0)
- `@effected/schema-org` ^0.3.1 -> ^0.4.0 (peer ^0.4.0)
- `@effected/schemastore` ^0.13.1 -> ^0.14.0 (peer ^0.14.0)
- `@effected/schemastore-cli` ^0.13.1 -> ^0.14.0 (peer ^0.14.0)
- `@effected/semver` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/spdx` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/store` ^0.8.1 -> ^0.9.0 (peer ^0.9.0)
- `@effected/templates` ^0.6.1 -> ^0.7.0 (peer ^0.7.0)
- `@effected/toml` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/tsconfig-json` ^0.9.2 -> ^0.10.0 (peer ^0.10.0)
- `@effected/walker` ^0.9.1 -> ^0.10.0 (peer ^0.10.0)
- `@effected/workspaces` ^0.22.1 -> ^0.23.0 (peer ^0.23.0)
- `@effected/xdg` ^0.5.3 -> ^0.6.0 (peer ^0.6.0)
- `@effected/yaml` ^0.15.2 -> ^0.16.0 (peer ^0.16.0) [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.8.15

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/github-actions` ^0.13.3 -> ^0.13.4 (peer ^0.13.0)
- `@effected/npm` ^0.14.1 -> ^0.14.2 (peer ^0.14.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.14

### Bug Fixes

- Fixes closure issues in all packages.

### Maintenance

#### Updates 31 catalog:effected versions

- `@effected/app` ^0.16.2 -> ^0.16.3 (peer ^0.16.0)
- `@effected/cli` ^0.5.1 -> ^0.5.2 (peer ^0.5.0)
- `@effected/commands` ^0.7.1 -> ^0.7.2 (peer ^0.7.0)
- `@effected/config-file` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/git` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)
- `@effected/github` ^0.10.1 -> ^0.10.2 (peer ^0.10.0)
- `@effected/github-actions` ^0.13.2 -> ^0.13.3 (peer ^0.13.0)
- `@effected/github-references` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/glob` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/jsonc` ^0.11.0 -> ^0.11.1 (peer ^0.11.0)
- `@effected/jsonl` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/lockfiles` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/markdown` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)
- `@effected/memfs` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/npm` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/package-json` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/runtimes` ^0.6.1 -> ^0.6.2 (peer ^0.6.0)
- `@effected/sbom` ^0.6.1 -> ^0.6.2 (peer ^0.6.0)
- `@effected/schema-org` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/schemastore` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/schemastore-cli` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)
- `@effected/semver` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/spdx` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/store` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/templates` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/toml` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/tsconfig-json` ^0.9.1 -> ^0.9.2 (peer ^0.9.0)
- `@effected/walker` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/workspaces` ^0.22.0 -> ^0.22.1 (peer ^0.22.0)
- `@effected/xdg` ^0.5.2 -> ^0.5.3 (peer ^0.5.0)
- `@effected/yaml` ^0.15.1 -> ^0.15.2 (peer ^0.15.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.13

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/github-actions` ^0.13.1 -> ^0.13.2 (peer ^0.13.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.12

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/github-actions` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.11

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.10

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/schemastore` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/schemastore-cli` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.9

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/schemastore` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/schemastore-cli` ^0.11.0 -> ^0.12.0 (peer ^0.12.0) [#746][#746]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#746]: https://github.com/spencerbeggs/effected/pull/746

## 0.8.8

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/schemastore` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/schemastore-cli` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.7

### Maintenance

#### Updates 4 catalog:effected versions

- `@effected/app` ^0.16.1 -> ^0.16.2 (peer ^0.16.0)
- `@effected/cli` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/config-file` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/xdg` ^0.5.1 -> ^0.5.2 (peer ^0.5.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.6

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/cli` ^0.4.1 -> ^0.5.0 (peer ^0.5.0)
- `@effected/schemastore` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/schemastore-cli` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.5

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/commands` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.4

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/github-actions` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/workspaces` ^0.21.1 -> ^0.22.0 (peer ^0.22.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.3

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/github` ^0.10.0 -> ^0.10.1 (peer ^0.10.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.2

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/git` ^0.15.0 -> ^0.15.1 (peer ^0.15.0)
- `@effected/yaml` ^0.15.0 -> ^0.15.1 (peer ^0.15.0) [#693][#693]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#693]: https://github.com/spencerbeggs/effected/pull/693

## 0.8.1

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/schemastore` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.8.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Maintenance

#### Updates 30 catalog:effected versions

- `@effected/app` ^0.15.0 -> ^0.16.0 (peer ^0.16.0)
- `@effected/cli` ^0.3.1 -> ^0.4.0 (peer ^0.4.0)
- `@effected/commands` ^0.6.1 -> ^0.7.0 (peer ^0.7.0)
- `@effected/config-file` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/git` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/github` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/github-actions` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/github-references` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/glob` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/jsonc` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/jsonl` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/lockfiles` ^0.8.2 -> ^0.9.0 (peer ^0.9.0)
- `@effected/markdown` ^0.9.2 -> ^0.10.0 (peer ^0.10.0)
- `@effected/memfs` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/npm` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/package-json` ^0.14.1 -> ^0.15.0 (peer ^0.15.0)
- `@effected/runtimes` ^0.5.2 -> ^0.6.0 (peer ^0.6.0)
- `@effected/sbom` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/schema-org` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/schemastore` ^0.6.1 -> ^0.7.0 (peer ^0.7.0)
- `@effected/semver` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/spdx` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/store` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/templates` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/toml` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/tsconfig-json` ^0.8.2 -> ^0.9.0 (peer ^0.9.0)
- `@effected/walker` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/workspaces` ^0.20.3 -> ^0.21.0 (peer ^0.21.0)
- `@effected/xdg` ^0.4.1 -> ^0.5.0 (peer ^0.5.0)
- `@effected/yaml` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.7.7

### Maintenance

#### Updates 6 catalog:effected versions

- `@effected/config-file` ^0.7.0 -> ^0.7.1 (peer ^0.7.0)
- `@effected/jsonc` ^0.9.0 -> ^0.10.0 (peer ^0.10.0)
- `@effected/lockfiles` ^0.8.1 -> ^0.8.2 (peer ^0.8.0)
- `@effected/markdown` ^0.9.1 -> ^0.9.2 (peer ^0.9.0)
- `@effected/package-json` ^0.14.0 -> ^0.14.1 (peer ^0.14.0)
- `@effected/tsconfig-json` ^0.8.1 -> ^0.8.2 (peer ^0.8.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.7.6

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/schemastore` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.7.5

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.5.1 -> ^0.5.2 (peer ^0.5.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.7.4

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/git` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/workspaces` ^0.20.2 -> ^0.20.3 (peer ^0.20.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.7.3

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/git` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)
- `@effected/workspaces` ^0.20.1 -> ^0.20.2 (peer ^0.20.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.7.2

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.7.1

### Maintenance

#### Updates 12 catalog:effected versions

- `@effected/app` ^0.14.0 -> ^0.15.0 (peer ^0.15.0)
- `@effected/cli` ^0.3.0 -> ^0.3.1 (peer ^0.3.0)
- `@effected/commands` ^0.6.0 -> ^0.6.1 (peer ^0.6.0)
- `@effected/config-file` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/git` ^0.11.0 -> ^0.12.0 (peer ^0.12.0)
- `@effected/lockfiles` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/markdown` ^0.9.0 -> ^0.9.1 (peer ^0.9.0)
- `@effected/tsconfig-json` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/walker` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/workspaces` ^0.20.0 -> ^0.20.1 (peer ^0.20.0)
- `@effected/xdg` ^0.4.0 -> ^0.4.1 (peer ^0.4.0)
- `@effected/yaml` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.7.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Maintenance

#### Updates 30 catalog:effected versions

- `@effected/app` ^0.13.2 -> ^0.14.0 (peer ^0.14.0)
- `@effected/cli` ^0.2.0 -> ^0.3.0 (peer ^0.3.0)
- `@effected/commands` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/config-file` ^0.5.2 -> ^0.6.0 (peer ^0.6.0)
- `@effected/git` ^0.10.0 -> ^0.11.0 (peer ^0.11.0)
- `@effected/github` ^0.8.0 -> ^0.9.0 (peer ^0.9.0)
- `@effected/github-actions` ^0.10.2 -> ^0.11.0 (peer ^0.11.0)
- `@effected/github-references` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/glob` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/jsonc` ^0.8.1 -> ^0.9.0 (peer ^0.9.0)
- `@effected/jsonl` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/lockfiles` ^0.7.1 -> ^0.8.0 (peer ^0.8.0)
- `@effected/markdown` ^0.8.1 -> ^0.9.0 (peer ^0.9.0)
- `@effected/memfs` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/npm` ^0.12.1 -> ^0.13.0 (peer ^0.13.0)
- `@effected/package-json` ^0.13.0 -> ^0.14.0 (peer ^0.14.0)
- `@effected/runtimes` ^0.4.7 -> ^0.5.0 (peer ^0.5.0)
- `@effected/sbom` ^0.4.4 -> ^0.5.0 (peer ^0.5.0)
- `@effected/schema-org` ^0.1.0 -> ^0.2.0 (peer ^0.2.0)
- `@effected/schemastore` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/semver` ^0.5.1 -> ^0.6.0 (peer ^0.6.0)
- `@effected/spdx` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/store` ^0.6.0 -> ^0.7.0 (peer ^0.7.0)
- `@effected/templates` ^0.4.0 -> ^0.5.0 (peer ^0.5.0)
- `@effected/toml` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/tsconfig-json` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)
- `@effected/walker` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/workspaces` ^0.19.0 -> ^0.20.0 (peer ^0.20.0)
- `@effected/xdg` ^0.3.0 -> ^0.4.0 (peer ^0.4.0)
- `@effected/yaml` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) and [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.6.20

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.4.6 -> ^0.4.7 (peer ^0.4.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.19

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/markdown` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)
- `@effected/semver` ^0.5.0 -> ^0.5.1 (peer ^0.5.0)
- `@effected/workspaces` ^0.18.3 -> ^0.19.0 (peer ^0.19.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.18

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.4.5 -> ^0.4.6 (peer ^0.4.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.17

### Maintenance

#### Updates 2 catalog:effected versions

- `@effected/github-actions` ^0.10.1 -> ^0.10.2 (peer ^0.10.0)
- `@effected/markdown` ^0.7.0 -> ^0.8.0 (peer ^0.8.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.16

### Maintenance

#### Updates 3 catalog:effected versions

- `@effected/app` ^0.13.1 -> ^0.13.2 (peer ^0.13.0)
- `@effected/store` ^0.5.0 -> ^0.6.0 (peer ^0.6.0)
- `@effected/tsconfig-json` ^0.6.1 -> ^0.7.0 (peer ^0.7.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.15

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.4.4 -> ^0.4.5 (peer ^0.4.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.14

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/jsonc` ^0.8.0 -> ^0.8.1 (peer ^0.8.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.13

### Maintenance

#### Updates 1 catalog:effected version

- `@effected/runtimes` ^0.4.3 -> ^0.4.4 (peer ^0.4.0)

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.12

### Documentation

#### `pnpm add --config` destroys integrity pinning

- The README told you the command "fills in the version and the required
  integrity hash for you." Reproduced on pnpm 11.24.0, it does neither: the
  entry it adds is written with no `+sha512-…` suffix, and every **other**
  `configDependencies` entry loses its suffix too.

```text
BEFORE: "@savvy-web/pnpm-plugin-silk": 0.30.0+sha512-B3vQOdaC…
AFTER:  "@effected/pnpm-plugin-effect": 0.6.11     ← added without integrity
        "@savvy-web/pnpm-plugin-silk": 0.30.0      ← stripped, untouched entry
```

- A subsequent plain `pnpm install` does not restore them; a hand-written hash
  is accepted and preserved. Config dependencies install ahead of the tree and
  can run hooks, so this silently removes the guard on the packages with the
  most reach.

- The README now documents the hazard and the remediation — recover a hash with
  `npm view <pkg> dist.integrity` and write it in by hand — beside the install
  step that causes it. Found by a consumer following that step. [#543][#543]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#543]: https://github.com/spencerbeggs/effected/pull/543

## 0.6.11

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/schema-org | workspace | added | — | ^0.1.0 |

- `@effected/schema-org` added to the `effected` and `effected:peers` catalogs
  at `^0.1.0`. [#539][#539]

### Maintenance

#### Updates 4 catalog:effected versions

- `@effected/app` ^0.13.0 -> ^0.13.1 (peer ^0.13.0)

- `@effected/package-json` ^0.12.0 -> ^0.13.0 (peer ^0.13.0)

- `@effected/schema-org` ^0.0.0 -> ^0.1.0 (peer ^0.1.0)

- `@effected/spdx` ^0.4.0 -> ^0.5.0 (peer ^0.5.0) [#539][#539]

- `catalog:check` and `catalog:sync` now verify catalog **membership**, not only
  the versions of packages the catalog already names.

- The upgrade CLI they delegate to walks the catalog literal, so a publishable
  package absent from it was invisible: `catalog:check` reported "Catalogs are in
  sync" on a tree whose catalog was incomplete, and the only thing that noticed
  was a test computing membership separately. `check` now exits non-zero and
  `sync` refuses before writing, both naming the missing packages and how to add
  them.

- The membership test stays, pinning the same rule independently: the gate and
  the test live in different TypeScript projects, so sharing one function would
  mean widening a tsconfig to buy less than two independent checks already give. [#539][#539]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#539]: https://github.com/spencerbeggs/effected/pull/539

## 0.6.10

### Maintenance

- Synced the `effected` catalog to the current kit release versions

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.9

### Maintenance

- Synced the `effected` catalog to the current kit release versions

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.8

### Maintenance

- Synced the `effected` catalog to the current kit release versions

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.7

### Maintenance

- Synced the `effected` catalog to the current kit release versions

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.6

### Maintenance

- Synced the `effected` catalog to the current kit release versions

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.5

### Maintenance

- Synced the `effected` catalog to the current kit release versions

### Thanks

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.4

### Maintenance

- Synced the `effected` catalog to the current kit release versions [#487][#487]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#487]: https://github.com/spencerbeggs/effected/pull/487

## 0.6.3

### Maintenance

- Synced the `effected` catalog to the current kit release versions

### Patch Changes

Thanks to [@spencerbeggs\[bot\]](<[@spencerbeggs[bot]](https://github.com/spencerbeggs%5Bbot%5D)>) for their contributions!

## 0.6.2

### Maintenance

- Synced the `effected` catalog to the current kit release versions [#479][#479]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#479]: https://github.com/spencerbeggs/effected/pull/479

## 0.6.1

### Maintenance

- Synced the `effected` catalog to the current kit release versions [#471][#471]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/apps/spencerbeggs) for their contributions!

[#471]: https://github.com/spencerbeggs/effected/pull/471

## 0.6.0

### Features

- ### `catalog:effected` and `catalog:effected:peers`
  The plugin now ships two additional pnpm catalogs alongside the existing `effect` pair, covering every published `@effected/*` kit package (`@effected/pnpm-plugin-effect` itself excluded). Reference a kit package by catalog name instead of a hand-written range:
  ```json
  {
    "dependencies": {
      "@effected/workspaces": "catalog:effected"
    },
    "peerDependencies": {
      "@effected/workspaces": "catalog:effected:peers"
    }
  }
  ```
  On `0.x`, a caret does not cross a minor, so a hand-written range like `^0.14.0` silently stops resolving once that package cuts `0.15.0`. `catalog:effected` replaces the range with a name and moves the whole kit surface in one step when the config dependency is upgraded. `catalog:effected:peers` carries the same package set at a minor-floored peer range, computed the same way the existing `effect:peers` catalog is.

  The `effected` catalogs are rebuilt automatically as kit packages release, so each new version of this package carries the kit's current versions — upgrading the config dependency is how a consumer picks them up:
  ````bash
  pnpm update --config @effected/pnpm-plugin-effect
  pnpm install
  ``` [#463](https://github.com/spencerbeggs/effected/pull/463) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!
  ````

## 0.5.0

### Breaking Changes

- ### The legacy `effectPeers` catalog name is removed
  The distributed catalog set no longer includes `effectPeers`, the camelCase compatibility duplicate of `effect:peers`. Both names carried the identical package set; only the colon-form survives. A workspace still referencing the old name fails resolution at install time with an unknown-catalog error rather than silently resolving elsewhere.

  Migration is a rename per specifier — replace `catalog:effectPeers` with `catalog:effect:peers` wherever it appears (typically `peerDependencies`), then reinstall:
  ```diff
   "peerDependencies": {
  -  "effect": "catalog:effectPeers"
  +  "effect": "catalog:effect:peers"
   }
  ```
  Nothing about resolved versions changes — only the name. The surviving `effect:peers` catalog carries the same 28 packages the removed name did, pinned under the `lock` strategy (all at `4.0.0-rc.109` except `@effect/tsgo` at `0.36.5`):
  - `effect` itself, `@effect/vitest`, `@effect/tsgo`, `@effect/opentelemetry` and `@effect/openapi-generator`
  - the four `@effect/ai-*` providers: `ai-anthropic`, `ai-openai`, `ai-openai-compat`, `ai-openrouter`
  - the three `@effect/atom-*` bindings: `atom-react`, `atom-solid`, `atom-vue`
  - the four platform packages: `platform-browser`, `platform-bun`, `platform-node`, `platform-node-shared`
  - the twelve `@effect/sql-*` drivers: `sql-clickhouse`, `sql-d1`, `sql-libsql`, `sql-mssql`, `sql-mysql2`, `sql-pg`, `sql-pglite`, `sql-sqlite-bun`, `sql-sqlite-do`, `sql-sqlite-node`, `sql-sqlite-react-native`, `sql-sqlite-wasm`

  ### The Effect v3 interop catalogs are removed
  The `effect3` and `effect3:peers` catalogs (and the legacy `effect3Peers` duplicate) are no longer distributed. They tracked the latest Effect **v3** releases for dual-version testing during the v3→v4 transition; no consumer references them anymore, so they leave ahead of the `1.0.0` originally slated to drop them. A workspace still referencing `catalog:effect3` or `catalog:effect3:peers` fails resolution at install time with an unknown-catalog error. There is no replacement — a repo that still needs v3 interop pins should declare them directly.

### Features

- The distributed `effect` and `effect:peers` catalogs advance from `4.0.0-beta.107` to `4.0.0-rc.109` (Effect's release line renamed beta → rc at rc.108), and `@effect/tsgo` from `0.36.4` to `0.36.5`, still under the `lock` strategy — exact pins, never a caret.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| rolldown-pnpm-config | devDependency | updated | 0.5.10 | 0.6.0 |

- The legacy name was synthesized by the catalog generator, not declared here — `rolldown-pnpm-config` emitted every peers catalog under both spellings through `0.5.x` and emits only the colon form as of `0.6.0`. [#389][#389]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.4.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | config | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Maintenance

- Advances every generated `effect` satellite entry (`@effect/ai-*`, `@effect/atom-*`, `@effect/platform-*`, `@effect/sql-*`, `@effect/opentelemetry`, `@effect/openapi-generator`, and peers) in the plugin's catalog table from `4.0.0-beta.101` to `4.0.0-beta.107`, keeping the generated `peerDependencyRules.allowedVersions` table in sync with the kit's pinned beta. [#322][#322]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.3.2

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.3.1

### Documentation

- Catalog notes follow the `.repos/effect` rename and record the current pin [#162][#162]

### Maintenance

- Advanced every `catalog:effect` and `catalog:effectPeers` entry from `4.0.0-beta.99` to `4.0.0-beta.101`, keeping the `lock` strategy's exact pins on both the range and the peer side
- Regenerated the version-qualified `peerDependencyRules.allowedVersions` table from the advanced lock catalog

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.3.0

### Features

- Adds `catalog:effect:peers` with generated peerDependency rules.

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.0

### Features

- ### Generated peer allowed-versions table
  The plugin now generates a `peerDependencyRules.allowedVersions` table from
  the lock catalog, with every rule keyed by a version-qualified parent
  selector:
  ```jsonc
  {
  	"peerDependencyRules": {
  		"allowedVersions": {
  			"@effect/platform-node@4.0.0-beta.99>effect": "4.0.0-beta.99"
  		}
  	}
  }
  ```
  Because each key names the exact satellite version it covers, an `@effect`
  satellite one beta ahead of or behind the pinned `effect` no longer raises a
  peer warning, while a same-named Effect v3 satellite's genuinely unmet peer
  still does. The table is materialized into the plugin's config between
  sentinel comments and regenerated by the package's `pnpm:export` flow, so
  advancing the Effect catalogs refreshes the rules in the same motion. The
  rules are scoped to the effect satellite family only — nothing outside it is
  silenced. [#122][#122]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.1

### Bug Fixes

- Added a direct `effect` devDependency (pinned to the workspace's `catalog:effect`) so pnpm binds `@savvy-web/bundler` 2.0's published `@effected/*` peers to Effect v4 instead of the v3 version `rolldown-pnpm-config` carries. Without this, the package failed to build. [#85][#85]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#85]: https://github.com/spencerbeggs/effected/pull/85

## 0.1.0

### Features

- A pnpm config dependency that centralizes Effect-ecosystem versioning through pnpm catalogs. It ships catalogs and a pnpmfile — there is no code API to import. Install it once and every package in the workspace can reference the catalogs by name in place of a version range.
  ### What it ships
  - `catalog:effect` — every `effect` and `@effect/*` package pinned to one Effect v4 beta release. Use it in `dependencies` for applications and `devDependencies` for libraries.
  - `catalog:effectPeers` — the same package set at the computed shared peer floor, the widest range a library can safely advertise in `peerDependencies` without over-constraining the applications that install it.
  - `catalog:effect3` / `catalog:effect3Peers` — the same package set tracking the latest Effect v3 releases (a few excluded), for verifying code against both Effect majors in one monorepo during the v3 → v4 transition. Removed at this plugin's own `1.0.0`, once Effect `4.0.0` has shipped.

  ### Installing and using it
  Add it as a config dependency — not a regular dependency — so pnpm installs it ahead of the rest of the tree and lets it contribute the catalogs to the install that follows:
  ```bash
  pnpm add --config @effected/pnpm-plugin-effect
  ```
  The command writes the package and its integrity hash into `pnpm-workspace.yaml`, and both catalogs become available workspace-wide. Reference them by name in `package.json`:
  ```json
  {
    "devDependencies": {
      "effect": "catalog:effect",
      "@effect/ai-openai": "catalog:effect"
    },
    "peerDependencies": {
      "effect": "catalog:effectPeers",
      "@effect/ai-openai": "catalog:effectPeers"
    }
  }
  ```
  pnpm rewrites `catalog:` specifiers to concrete ranges when it publishes, so what lands on the registry is an ordinary manifest — nothing downstream needs this plugin, or pnpm. Requires pnpm 11 or newer. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
