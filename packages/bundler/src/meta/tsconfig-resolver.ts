// packages/tsdown-plugins/src/meta/tsconfig-resolver.ts
import { PortableTsconfig, TsconfigLoader } from "@effected/tsconfig-json";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { existsLikeNode } from "../internal/exists.js";
import { TsconfigResolveError } from "../TsconfigResolveError.js";

/**
 * JSON schema URL for tsconfig.json files.
 * @internal
 */
const TSCONFIG_SCHEMA_URL = "https://json.schemastore.org/tsconfig";

/**
 * Resolves the package's effective compiler options (following `extends`) into a
 * portable, JSON-serializable tsconfig for the meta release bundle.
 *
 * @remarks
 * Resolves the package's own `<cwd>/tsconfig.json` (which extends the shared
 * `@effected/plugin/tsconfig/ecma.json` base) via `@effected/tsconfig-json`'s
 * `TsconfigLoader` (tsc-parity `extends` resolution) so the
 * result carries the full effective options (target/module/strict/jsx/lib),
 * then projects them through the kit's `PortableTsconfig.make` allow-list
 * filter to a portable, compilerOptions-only shape with no absolute paths or
 * emit/file-selection options.
 *
 * When the package has no own `tsconfig.json` (e.g. a minimal test fixture),
 * falls back to `fallbackConfigPath` — the build's already-resolved dts tsconfig,
 * which always exists during a build. If neither is present, returns a minimal
 * portable config carrying only the virtual-environment flags.
 *
 * @param cwd - Absolute package root.
 * @param fallbackConfigPath - Optional resolved tsconfig to use when the package has no own one.
 * @returns The portable tsconfig object.
 *
 * @public
 */
export const resolvePortableTsconfig: (
	cwd: string,
	fallbackConfigPath?: string,
) => Effect.Effect<PortableTsconfig, TsconfigResolveError, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(
	function* (cwd: string, fallbackConfigPath?: string) {
		const path = yield* Path.Path;
		const ownConfig = path.join(cwd, "tsconfig.json");
		const configPath = (yield* existsLikeNode(ownConfig))
			? ownConfig
			: fallbackConfigPath !== undefined && (yield* existsLikeNode(fallbackConfigPath))
				? fallbackConfigPath
				: undefined;
		if (configPath === undefined) {
			// No tsconfig to resolve from — emit a minimal portable config with just the virtual-env flags.
			return { $schema: TSCONFIG_SCHEMA_URL, compilerOptions: { composite: false, noEmit: true } };
		}
		return yield* TsconfigLoader.resolve(configPath).pipe(
			// `includeTypes: true` keeps `types` on the portable shape: it names `@types/*` packages
			// a downstream virtual TypeScript environment (shiki/Twoslash, API Extractor) must load,
			// not a filesystem path. `typeRoots` stays dropped because its entries are machine-specific
			// or relative to the config they came from, so they do not survive relocation.
			Effect.map((resolved) => PortableTsconfig.make(resolved, { includeTypes: true })),
			Effect.mapError((error) => TsconfigResolveError.from(configPath, error)),
		);
	},
);
