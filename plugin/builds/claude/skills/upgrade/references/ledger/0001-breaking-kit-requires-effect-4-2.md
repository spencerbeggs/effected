---
id: "0001"
title: "Every kit package requires effect ~4.2.0: move effect and every @effect/* package to 4.2 in the same install"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
  "@effected/app": ">=0.41.0"
  "@effected/bun": ">=0.2.0"
  "@effected/bundler": ">=0.8.0"
  "@effected/changesets": ">=0.14.0"
  "@effected/cli": ">=0.35.0"
  "@effected/cli-kit": ">=0.35.0"
  "@effected/commands": ">=0.23.0"
  "@effected/config-file": ">=0.36.0"
  "@effected/crypto": ">=0.8.0"
  "@effected/engine": ">=0.22.0"
  "@effected/env": ">=0.13.0"
  "@effected/files": ">=0.9.0"
  "@effected/git": ">=0.40.0"
  "@effected/github": ">=0.36.0"
  "@effected/github-actions": ">=0.39.0"
  "@effected/github-references": ">=0.16.0"
  "@effected/glob": ">=0.24.0"
  "@effected/images": ">=0.11.0"
  "@effected/jsonc": ">=0.26.0"
  "@effected/jsonl": ">=0.21.0"
  "@effected/jwt": ">=0.12.0"
  "@effected/kit": ">=0.17.0"
  "@effected/lockfiles": ">=0.29.0"
  "@effected/lsp": ">=0.11.0"
  "@effected/manifest": ">=0.3.0"
  "@effected/markdown": ">=0.36.0"
  "@effected/markdown-lint": ">=0.4.0"
  "@effected/mcp": ">=0.21.0"
  "@effected/mcp-kit": ">=0.18.0"
  "@effected/memfs": ">=0.31.0"
  "@effected/npm": ">=0.36.0"
  "@effected/oidc": ">=0.6.0"
  "@effected/package-json": ">=0.34.0"
  "@effected/plugin": ">=0.8.0"
  "@effected/pnpm": ">=0.3.0"
  "@effected/runtimes": ">=0.20.0"
  "@effected/s3": ">=0.3.0"
  "@effected/sbom": ">=0.22.0"
  "@effected/schema-org": ">=0.16.0"
  "@effected/schemastore": ">=0.36.0"
  "@effected/semver": ">=0.25.0"
  "@effected/shell": ">=0.4.0"
  "@effected/spdx": ">=0.21.0"
  "@effected/store": ">=0.26.0"
  "@effected/templates": ">=0.22.0"
  "@effected/toml": ">=0.23.0"
  "@effected/tsconfig-json": ">=0.27.0"
  "@effected/walker": ">=0.34.0"
  "@effected/webhooks": ">=0.7.0"
  "@effected/workspaces": ">=0.50.0"
  "@effected/xdg": ">=0.29.0"
  "@effected/yaml": ">=0.32.0"
detect: ["\"effect\": *\"[~^]?4\\.1\\.", "effect@4\\.1\\.", "@effect/[a-z0-9-]+\": *\"[~^]?4\\.1\\."]
changesets: ["effect-4-2-app", "effect-4-2-bun", "effect-4-2-bundler", "effect-4-2-changesets", "effect-4-2-cli", "effect-4-2-cli-kit", "effect-4-2-commands", "effect-4-2-config-file", "effect-4-2-crypto", "effect-4-2-engine", "effect-4-2-env", "effect-4-2-files", "effect-4-2-git", "effect-4-2-github", "effect-4-2-github-actions", "effect-4-2-github-references", "effect-4-2-glob", "effect-4-2-images", "effect-4-2-jsonc", "effect-4-2-jsonl", "effect-4-2-jwt", "effect-4-2-kit", "effect-4-2-lockfiles", "effect-4-2-lsp", "effect-4-2-manifest", "effect-4-2-markdown", "effect-4-2-markdown-lint", "effect-4-2-mcp", "effect-4-2-mcp-kit", "effect-4-2-memfs", "effect-4-2-npm", "effect-4-2-oidc", "effect-4-2-package-json", "effect-4-2-plugin", "effect-4-2-pnpm", "effect-4-2-runtimes", "effect-4-2-s3", "effect-4-2-sbom", "effect-4-2-schema-org", "effect-4-2-schemastore", "effect-4-2-semver", "effect-4-2-shell", "effect-4-2-spdx", "effect-4-2-store", "effect-4-2-templates", "effect-4-2-toml", "effect-4-2-tsconfig-json", "effect-4-2-walker", "effect-4-2-webhooks", "effect-4-2-workspaces", "effect-4-2-xdg", "effect-4-2-yaml"]
---

Every kit package in this release is rebuilt on Effect 4.2.0: its `effect` peer (and any `@effect/*` peer) is `~4.2.0`, and the tool packages (`@effected/cli`, `@effected/mcp`, `@effected/engine`) depend on `effect` 4.2.0 exactly. An Effect 4.1 install no longer satisfies any of them.

- Move `effect` and every `@effect/*` package to the same 4.2 release as the kit, in one install. The catalog plugin's `catalog:effected` serves them exact, so a manifest on `catalog:effected` moves with the plugin bump; a hand-written `4.1` range does not.
- After the install, count the resolved `effect` copies in the lockfile's `packages:` section and run `pnpm peers check`. A 4.1 copy that only a published tool on the previous kit release brings (its own closure, never your code) can stay; one that meets your code at runtime (a shared `Context.Service`, a `Schema` passed across) must be collapsed.
- Then work through the other Effect 4.2 entries in this round: the compiler finds most of them.
