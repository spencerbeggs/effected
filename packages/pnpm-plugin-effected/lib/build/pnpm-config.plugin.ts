import { PnpmConfigPlugin } from "rolldown-pnpm-config";

// The annotation names the return type, which inference would have to reach through rolldown, not a dependency here.
const plugin: ReturnType<typeof PnpmConfigPlugin> = PnpmConfigPlugin({
	name: "@effected/pnpm-plugin-effected",
	catalogs: {
		/**
		 * The one catalog: the Effect family (`effect`, `@effect/*`), the kit's own version surface
		 * and the kit's build chain, consumed across the ecosystem as `catalog:effected` and
		 * `catalog:effected:peers`. Only the Effect family is locked: the `effect` family below
		 * selects it by pattern and pins it exactly, with overrides scoped to the kit's own edges
		 * (`@effected/*>effect`), so a kit package added here gains no override and an unrelated
		 * package's own `effect` copy is left alone.
		 *
		 * `@effected/pnpm-plugin-effected` is deliberately ABSENT and must stay absent. It is
		 * the package this catalog ships inside: catalogue it, and every catalog rewrite
		 * bumps the plugin, which invalidates the catalog, which writes another changeset —
		 * an infinite release loop. The omission is the termination condition, not an
		 * oversight.
		 */
		effected: {
			// Also serve `effected:exact`: every range with its operator stripped, so a tool package
			// can pin the kit exactly through the catalog and still move with it (the carrier
			// closure). Libraries keep `catalog:effected` and `catalog:effected:peers`.
			exact: true,
			// Locked release lines. Members are exact versions and move only through
			// `rolldown-pnpm-config upgrade --family <name>` (the user's `pnpm:up`), never on the
			// release PR's sync. Overrides are generated per owner edge, never graph-wide: pnpm never
			// applies an override to a peer edge, and every kit package peers `effect`, so the lock a
			// consumer runs against is its own exact `catalog:effected` value. `@effect/tsgo` versions
			// on its own 0.x line, so it is its own one-member family rather than part of `effect`.
			families: [
				{ name: "effect", members: ["effect", "@effect/*"], exclude: ["@effect/tsgo"], owners: ["@effected/*"] },
				{ name: "tsgo", members: ["@effect/tsgo"] },
			],
			packages: {
				"@effect/ai-anthropic": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/ai-openai": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/ai-openai-compat": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/ai-openrouter": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/atom-react": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/atom-solid": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/atom-vue": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/chat-discord": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/chat-slack": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/chat-teams": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/chat-telegram": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/chat-whatsapp": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/openapi-generator": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/opentelemetry": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/platform-browser": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/platform-bun": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/platform-node": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/platform-node-shared": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-clickhouse": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-d1": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-libsql": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-mssql": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-mysql2": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-pg": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-pglite": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-sqlite-bun": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-sqlite-do": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-sqlite-node": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-sqlite-react-native": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/sql-sqlite-wasm": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/vitest": {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effect/tsgo": {
					dependency: "0.79.0",
					peer: { value: "^0.79.0", strategy: "lock-minor" },
				},
				effect: {
					dependency: "4.2.2",
					peer: { value: "~4.2.0", strategy: "lock-minor" },
				},
				"@effected/app": {
					dependency: "^0.53.2",
					peer: { value: "^0.53.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/manifest": {
					dependency: "^0.3.2",
					peer: { value: "^0.3.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/bun": {
					dependency: "^0.4.2",
					peer: { value: "^0.4.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/bundler": {
					dependency: "^0.17.0",
					peer: { value: "^0.17.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/changesets": {
					dependency: "^0.27.2",
					peer: { value: "^0.27.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/markdown-lint": {
					dependency: "^0.6.2",
					peer: { value: "^0.6.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/s3": {
					dependency: "^0.5.2",
					peer: { value: "^0.5.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/shell": {
					dependency: "^0.8.2",
					peer: { value: "^0.8.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/cli": {
					dependency: "^0.41.2",
					peer: { value: "^0.41.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/cli-kit": {
					dependency: "^0.45.2",
					peer: { value: "^0.45.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/commands": {
					dependency: "^0.31.2",
					peer: { value: "^0.31.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/config-file": {
					dependency: "^0.47.2",
					peer: { value: "^0.47.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/crypto": {
					dependency: "^0.12.2",
					peer: { value: "^0.12.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/http": {
					dependency: "^0.1.5",
					peer: { value: "^0.1.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/kit": {
					dependency: "^0.26.2",
					peer: { value: "^0.26.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/files": {
					dependency: "^0.18.2",
					peer: { value: "^0.18.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/engine": {
					dependency: "^0.30.2",
					peer: { value: "^0.30.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/env": {
					dependency: "^0.16.2",
					peer: { value: "^0.16.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/facts": {
					dependency: "^0.2.4",
					peer: { value: "^0.2.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/git": {
					dependency: "^0.51.2",
					peer: { value: "^0.51.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/github": {
					dependency: "^0.47.2",
					peer: { value: "^0.47.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/github-actions": {
					dependency: "^0.47.2",
					peer: { value: "^0.47.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/github-commands": {
					dependency: "^0.11.3",
					peer: { value: "^0.11.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/github-references": {
					dependency: "^0.17.2",
					peer: { value: "^0.17.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/glob": {
					dependency: "^0.28.2",
					peer: { value: "^0.28.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/jsonc": {
					dependency: "^0.28.2",
					peer: { value: "^0.28.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/images": {
					dependency: "^0.14.2",
					peer: { value: "^0.14.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/jwt": {
					dependency: "^0.14.2",
					peer: { value: "^0.14.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/jsonl": {
					dependency: "^0.23.2",
					peer: { value: "^0.23.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/lockfiles": {
					dependency: "^0.39.2",
					peer: { value: "^0.39.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/lsp": {
					dependency: "^0.17.2",
					peer: { value: "^0.17.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/markdown": {
					dependency: "^0.46.2",
					peer: { value: "^0.46.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/mcp": {
					dependency: "^0.22.2",
					peer: { value: "^0.22.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/mcp-kit": {
					dependency: "^0.27.2",
					peer: { value: "^0.27.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/memfs": {
					dependency: "^0.38.2",
					peer: { value: "^0.38.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/npm": {
					dependency: "^0.42.2",
					peer: { value: "^0.42.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/oauth": {
					dependency: "^0.3.2",
					peer: { value: "^0.3.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/oidc": {
					dependency: "^0.8.2",
					peer: { value: "^0.8.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/package-json": {
					dependency: "^0.38.2",
					peer: { value: "^0.38.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/plugin": {
					dependency: "^0.20.2",
					peer: { value: "^0.20.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/pnpm": {
					dependency: "^0.11.2",
					peer: { value: "^0.11.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/runtimes": {
					dependency: "^0.26.2",
					peer: { value: "^0.26.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/sbom": {
					dependency: "^0.26.0",
					peer: { value: "^0.26.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/schema-org": {
					dependency: "^0.18.2",
					peer: { value: "^0.18.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/schemastore": {
					dependency: "^0.39.2",
					peer: { value: "^0.39.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/semver": {
					dependency: "^0.27.2",
					peer: { value: "^0.27.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/telemetry": {
					dependency: "^0.1.2",
					peer: { value: "^0.1.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/source": {
					dependency: "^0.7.0",
					peer: { value: "^0.7.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/spdx": {
					dependency: "^0.23.2",
					peer: { value: "^0.23.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/store": {
					dependency: "^0.28.2",
					peer: { value: "^0.28.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/templates": {
					dependency: "^0.25.2",
					peer: { value: "^0.25.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/toml": {
					dependency: "^0.26.2",
					peer: { value: "^0.26.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/tsconfig-json": {
					dependency: "^0.34.2",
					peer: { value: "^0.34.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/walker": {
					dependency: "^0.41.2",
					peer: { value: "^0.41.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/webhooks": {
					dependency: "^0.9.2",
					peer: { value: "^0.9.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/workspaces": {
					dependency: "^0.54.2",
					peer: { value: "^0.54.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/xdg": {
					dependency: "^0.40.2",
					peer: { value: "^0.40.0", strategy: "lock-minor" },
					source: "workspace",
				},
				"@effected/yaml": {
					dependency: "^0.36.2",
					peer: { value: "^0.36.0", strategy: "lock-minor" },
					source: "workspace",
				},
				// The kit's build chain: what `effected package build` runs (tsdown, rolldown, the
				// declaration pass, API Extractor and TSDoc) and the toolchain a package builds and
				// typechecks against (TypeScript, Node and React types, tsx, React, ink). They are npm
				// entries in no family: `upgrade` moves them through the user-run `pnpm:up`, the sync never
				// does, and no override is generated for them.
				"@microsoft/api-extractor": {
					dependency: "^7.61.2",
					peer: { value: "^7.61.2", strategy: "lock" },
				},
				"@microsoft/api-extractor-model": {
					dependency: "^7.33.20",
					peer: { value: "^7.33.20", strategy: "lock" },
				},
				// 0.17.0 dropped the line break before an inline node (microsoft/tsdoc#493); 0.17.1
				// carries the fix, so the floor stays at 0.17.1 even though api-extractor accepts ~0.17.0.
				"@microsoft/tsdoc": {
					dependency: "~0.17.1",
					peer: { value: "~0.17.1", strategy: "lock" },
				},
				"@microsoft/tsdoc-config": {
					dependency: "~0.18.3",
					peer: { value: "~0.18.3", strategy: "lock" },
				},
				"@rsbuild/core": {
					dependency: "^2.3.10",
					peer: { value: "^2.3.0", strategy: "lock-minor" },
				},
				"@tsdown/exe": {
					dependency: "^0.23.11",
					peer: { value: "^0.23.0", strategy: "lock-minor" },
				},
				"@types/node": {
					dependency: "^26.6.12",
					peer: { value: "^26.6.0", strategy: "lock-minor" },
				},
				"@types/react": {
					dependency: "^19.3.4",
					peer: { value: "^19.3.0", strategy: "lock-minor" },
				},
				"@types/react-dom": {
					dependency: "^19.3.0",
					peer: { value: "^19.3.0", strategy: "lock-minor" },
				},
				// The React renderer the CLI layer's UI runs on: `@effected/cli-kit` peers it and every
				// front end built on cli-kit installs it, so it versions with React here, beside the
				// build chain, rather than in silk's catalog.
				ink: {
					dependency: "^8.0.0",
					peer: { value: "^8.0.0", strategy: "lock-minor" },
				},
				react: {
					dependency: "^19.3.1",
					peer: { value: "^19.3.0", strategy: "lock-minor" },
				},
				"react-dom": {
					dependency: "^19.3.1",
					peer: { value: "^19.3.0", strategy: "lock-minor" },
				},
				rolldown: {
					dependency: "^1.5.1",
					peer: { value: "^1.5.0", strategy: "lock-minor" },
				},
				// The declaration pass tsdown runs. tsdown asks for this line itself; the entry is here so a
				// consumer sees the version the bundler's declarations are built with, and so no override
				// is needed to hold it there.
				"rolldown-plugin-dts": {
					dependency: "^0.31.3",
					peer: { value: "^0.31.0", strategy: "lock-minor" },
				},
				tsdown: {
					dependency: "^0.23.11",
					peer: { value: "^0.23.0", strategy: "lock-minor" },
				},
				tsx: {
					dependency: "^4.23.16",
					peer: { value: "^4.23.16", strategy: "lock" },
				},
				typescript: {
					dependency: "7.1.2",
					peer: { value: "7.1.2", strategy: "lock" },
				},
			},
		},
	},
	// `rolldown-pnpm-config sync` (the root `catalog:sync` / `catalog:check`) reads this block; it
	// never reaches the pnpmfile. It moves the `effected` catalog to the kit's next release versions
	// and keeps `.changeset/catalog-sync.md` as the release's running list of those moves.
	sync: {
		catalog: "effected",
		members: {
			// Membership counts the kit's own scope only: the Effect family shares the catalog but is
			// not a workspace package. Discovery is narrowed to `packages/*`, so the private
			// `@effected/ai-plugins` under `plugin/` and the scratchpad are never candidates.
			scope: "@effected/*",
			packages: ["packages/*"],
		},
		// The commit headline names this package, as the release's other plugin commits do.
		commit: { scope: "pnpm-plugin-effected" },
		// Raise a release whose published peer floor crosses a dependency's breaking line
		// (effected#1333), as `.changeset/breaking-floor-<pkg>.md`, before the plan is read.
		floors: true,
		// No `local` block: the pre-push `sync --local` gate's default compares every served catalog
		// except the synced one and its `:peers` and `:exact` twins, whose exported copy in
		// pnpm-workspace.yaml lags by design (only the user-run `pnpm:export` writes the yaml). With
		// the build chain folded into `effected`, that leaves no catalog to compare, and naming
		// `effected` here would fail every push between a release and the next export. The gate still
		// runs its membership section.
	},
	local: {
		// A catalog for this repository alone. `local` is applied by `export` only, so `effected:local`
		// is written to this workspace's pnpm-workspace.yaml and never reaches the built plugin or a
		// consumer. It holds what the workspace root needs and no package uses: esbuild is the second
		// bundler the bundle budgets measure (`lib/scripts/bundle-budgets.ts`).
		//
		// The value is the plain map `export` lays over the file, package to range. The type asks for
		// the served catalogs' `{ packages }` declaration, which `export` writes through verbatim and
		// pnpm then refuses to parse. `export` reads this file statically and takes literals only, so
		// the map cannot be asserted: the two type errors are expected until the type and the export
		// agree.
		catalogs: {
			value: {
				// @ts-expect-error -- the plain map is what `export` reads; see above.
				"effected:local": {
					esbuild: "^0.28.2",
				},
			},
			// @ts-expect-error -- with a plain map as the value, the type reads this as a catalog name.
			strategy: "union",
		},
		minimumReleaseAgeExclude: {
			value: [
				"@savvy-web/pnpm-plugin-silk",
				"@tsdoctor/pnpm-plugin-tsdoctor",
				"@vitest-agent/pnpm-plugin-vitest-agent",
				"@okfit/pnpm-plugin-okfit",
			],
			strategy: "union",
		},
	},
	// The carrier is a consumer's root devDependency; hoisting it publicly puts it, and so its
	// `effected` and `effected-mcp` bins, at the workspace root for every package to reach.
	//
	// The build-chain toolchain the effected catalog carries is hoisted to the consumer's root, as silk
	// hoists it, so a repository that drops silk keeps `tsc`, `tsx` and the `@types` packages
	// reachable from every workspace package, including one that declares none of them itself.
	// The kit's own build does not need the hoist (the bundler resolves typescript from its peer
	// link); the owner ruled the consumer-side reach worth carrying here.
	//
	// `@effect/tsgo` is hoisted with them: a package's `types:check` is `effect-tsgo tsc --noEmit`, the typecheck
	// with the Effect language service's rules, and the carrier peers it. The catalog serves it and `typescript`
	// exactly, as a pair one release of it ships a build for; a pair it does not ship runs an older compiler without
	// a word, which the root `__test__/effect-tsgo-compiler.test.ts` refuses here before a catalog can publish it.
	publicHoistPattern: [
		"@effected/plugin",
		"typescript",
		"@effect/tsgo",
		"@types/node",
		"@types/react",
		"@types/react-dom",
		"tsx",
	],
	// The kit's own releases, the exactly pinned entries and the build chain's lockstep satellites
	// install the day they ship. The quarantine itself (`minimumReleaseAge`) is repository policy,
	// and stays with silk.
	// - `@effected/*`: a kit release; its changesets and the catalog sync assume it installs at once.
	// - `effect`, `@effect/*`, `@effect/tsgo-*` and `typescript`: served exactly, so a consumer
	//   resolves the one version this catalog chose and never an unannounced newer one.
	// - Satellites a parent publishes with itself and pins exactly (`@rspack/core` holds to
	//   `@rsbuild/core`'s patch line instead), whose own dependencies stay inside these same scopes,
	//   so a parent past the quarantine never resolves onto a quarantined satellite: `@rolldown/*`
	//   (rolldown's platform bindings), `@oxc-project/*` (`@oxc-project/types`), `@typescript/*`
	//   (TypeScript 7's native platform packages), `@rspack/*` (`@rspack/core` and its bindings,
	//   under `@rsbuild/core`), and `@microsoft/api-extractor-model` with the three `@rushstack/*`
	//   packages (under `@microsoft/api-extractor`).
	// The build chain the catalog serves as a caret range (tsdown, `@tsdown/*`, rolldown,
	// rolldown-plugin-dts, `@rsbuild/*`, `@microsoft/api-extractor`, tsx, `@types/node`, React, its
	// types and ink) is deliberately NOT exempt (effected#1525). Exempt, a consumer's fresh resolve
	// took a release hours old, and the install then refused that release's new transitive
	// dependency, which no exemption covers: rolldown-plugin-dts 0.30.4 pulled yuku 0.30.0 that way.
	// Quarantined, the resolve falls back to the newest release past the window, as it does for every
	// other dependency. The cost is that a `pnpm:up` of the build chain waits out the window too.
	// Lists union across plugins, so an entry silk also declares collapses to one.
	minimumReleaseAgeExclude: [
		"effect",
		"@effect/*",
		"@effect/tsgo-*",
		"@effected/*",
		"@microsoft/api-extractor-model",
		"@oxc-project/*",
		"@rolldown/*",
		"@rushstack/node-core-library",
		"@rushstack/terminal",
		"@rushstack/ts-command-line",
		"@rspack/*",
		"@typescript/*",
		"typescript",
	],
	// tsx depends on esbuild, whose postinstall (`node install.js`) checks its platform binary.
	// Under `strictDepBuilds` an unlisted build script fails the install, so the chain's one
	// build script is allowed here. It is the only install script in the build chain's closure.
	// The value is silk's for the same key, so the two plugins never disagree on it.
	allowBuilds: { esbuild: true },
});

export default plugin;
