# @effected/plugin

Install this one package to get the `effected` command and the `effected-mcp` server. It depends on `@effected/cli` and `@effected/mcp` and adds a bin shim for each, so both report that they came through this package.

```sh
pnpm add -D @effected/plugin
pnpm exec effected --version
# effected <version> via @effected/plugin <version>
```

npm and pnpm install the `typescript` peer for you. bun does not: it puts the `typescript@6` that `@microsoft/api-extractor` depends on at the top of `node_modules`, warns that the peer is incorrect, and the bins then fail to start with `ERR_MODULE_NOT_FOUND` for `typescript/ast`. Under bun, declare `typescript` yourself beside the carrier:

```sh
bun add -d @effected/plugin typescript@"7.1.0-beta || 7.1.1-rc || >=7.1.0 <8"
bunx effected --version
```

The `effected` catalog in `@effected/pnpm-plugin-effected` lists this package, so a consumer writes `"@effected/plugin": "catalog:effected"`. That plugin also hoists this package publicly, so its bins reach every package of a pnpm workspace, even when only one leaf package declares it.

The package also exports `defineSchemastore`, the typed helper for a `schemastore.config.ts` that `effected schema build|check|validate` loads.

The published package bundles the tool packages (`@effected/bundler`, `@effected/engine`, `@effected/cli`, `@effected/mcp`) and names none of them as a dependency. To try an unreleased tool change from a checkout of this repository, rebuild with `pnpm build --filter @effected/plugin` and link `@effected/plugin` alone (`packages/plugin/dist/prod/npm/pkg`); linking the tool packages changes nothing. `pnpm carrier:check` fails when that build is older than what it bundles. A tool change also releases `@effected/plugin`, so it needs a changeset of its own.

> **Pre-`1.0.0`.** Part of the `@effected/*` kit; unstable across `0.x` releases. Pin an exact version.
