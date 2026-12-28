// The per-manager default-cache-directory facts table.
//
// "Where does manager X cache on platform Y by default" is a set of documented
// facts, not policy, and it belongs low in the graph: a pure function of
// (manager, platform, home) that a CI action, a workspace tool or a doctor
// command can all read without a runner, a filesystem or a subprocess. Asking
// the manager (`npm config get cache` / `pnpm store path`) would cost a
// subprocess for a value that, on any freshly provisioned machine, is always
// the default.
//
// Every row is verified against the manager's own authority (cited on the
// member), not lifted from folklore (pnpm's macOS store is NOT the Linux XDG
// path).

import * as Schema from "effect/Schema";

/**
 * The package managers the default-cache table has a row for.
 *
 * @remarks
 * The same three managers as `PackageManagerPinName`, kept as its own literal
 * because a cache lookup is a different question from a pin: one row per
 * documented cache location, with no version to ask.
 *
 * @public
 */
export const CachingPackageManager = Schema.Literals(["npm", "pnpm", "bun"]);

/**
 * The union of managers the default-cache table covers.
 *
 * @public
 */
export type CachingPackageManager = typeof CachingPackageManager.Type;

/**
 * What {@link PackageManagerCache.defaultDirectory} derives the answer from.
 *
 * @public
 */
export interface DefaultCacheDirectoryOptions {
	/**
	 * The platform the manager runs on, `process.platform`-shaped: `win32` is
	 * the Windows family, `darwin` the macOS family, and anything else falls to
	 * the Linux/XDG family — so a BSD caller gets the XDG answer rather than a
	 * refusal.
	 */
	readonly platform: string;
	/** The user's home directory, e.g. `os.homedir()` or `$HOME`. */
	readonly home: string;
}

/** Join under `home` with the platform family's separator — no IO, no `node:path`. */
const under = (home: string, windows: boolean, ...parts: ReadonlyArray<string>): string =>
	[home, ...parts].join(windows ? "\\" : "/");

/**
 * Where each package manager caches by default — a facts table, one
 * documented authority per row.
 *
 * @remarks
 * **Defaults only, deliberately.** Each manager also reads environment
 * variables and config files that move its store, which this table does not
 * model; {@link PackageManagerCache.defaultDirectory} lists the variables. A
 * runner image can set one (`XDG_DATA_HOME` moves pnpm's store), so a caller
 * that caches the store should not assume the default: set the variables
 * {@link PackageManagerCache.environment} answers to the directory it
 * caches, so the path cached is the path the manager writes, or ask the
 * manager (`npm config get cache`, `pnpm store path`).
 *
 * @example
 * ```ts
 * import { PackageManagerCache } from "@effected/npm";
 *
 * PackageManagerCache.defaultDirectory("pnpm", { platform: "darwin", home: "/Users/ci" });
 * // => "/Users/ci/Library/pnpm/store"
 * ```
 *
 * @public
 */
export class PackageManagerCache {
	private constructor() {}

	/** The literal schema of managers the table covers. */
	static readonly Manager = CachingPackageManager;

	/**
	 * The default cache directory for a manager on a platform.
	 *
	 * @remarks
	 * Row authorities, each the manager's own documentation or source, and the
	 * environment variables that move each directory away from the default:
	 *
	 * - **npm** — the `cache` config default (`@npmcli/config`'s definitions,
	 *   npm 11): `%LocalAppData%\npm-cache` on Windows, `~/.npm` on Posix. The
	 *   content-addressable store lives in `_cacache` beneath it. Moved by
	 *   `npm_config_cache` (npm reads any `npm_config_*` variable, in any case,
	 *   above every `.npmrc`) and by `--cache`. On Windows the root is the
	 *   `LOCALAPPDATA` variable when it is set, and `~` (so `~\npm-cache`)
	 *   when it is not; this table assumes the runner's usual
	 *   `LOCALAPPDATA` of `~\AppData\Local`.
	 * - **pnpm** — the `storeDir` default chain (pnpm 12's `default_store_dir`):
	 *   `~/AppData/Local/pnpm/store` on Windows, `~/Library/pnpm/store` on
	 *   macOS, `~/.local/share/pnpm/store` on Linux. In order, `storeDir` from
	 *   `PNPM_CONFIG_STORE_DIR` (or `pnpm_config_store_dir`, read after
	 *   `pnpm-workspace.yaml`) or a config file wins; else `PNPM_HOME` gives
	 *   `$PNPM_HOME/store`; else `XDG_DATA_HOME` gives
	 *   `$XDG_DATA_HOME/pnpm/store`; else the default here. Two cases move it
	 *   without a variable: on Windows, a project on another drive than the
	 *   home directory stores at that drive's `\.pnpm-store`, and elsewhere a
	 *   project on a volume the default store cannot hard-link to stores at
	 *   that volume's `.pnpm-store`. `pnpm store path` reports a versioned
	 *   subdirectory of the answer (`…/v11` on pnpm 12).
	 * - **bun** — the global install cache (bun's docs, "Global cache"):
	 *   `~/.bun/install/cache` on **every** platform — bun documents no Windows
	 *   divergence, so the Windows answer is under the user profile, not
	 *   `AppData`. Moved by `BUN_INSTALL_CACHE_DIR` and by `bunfig.toml`'s
	 *   `install.cache.dir`; bun's `pm cache` documentation also names
	 *   `BUN_INSTALL` as a source of the cache directory. Which of the variable
	 *   and `bunfig.toml` wins is not documented.
	 */
	static defaultDirectory(manager: CachingPackageManager, options: DefaultCacheDirectoryOptions): string {
		const windows = options.platform === "win32";
		const darwin = options.platform === "darwin";
		switch (manager) {
			case "npm":
				return windows
					? under(options.home, windows, "AppData", "Local", "npm-cache")
					: under(options.home, windows, ".npm");
			case "pnpm":
				return windows
					? under(options.home, windows, "AppData", "Local", "pnpm", "store")
					: darwin
						? under(options.home, windows, "Library", "pnpm", "store")
						: under(options.home, windows, ".local", "share", "pnpm", "store");
			case "bun":
				return under(options.home, windows, ".bun", "install", "cache");
		}
	}

	/**
	 * The environment that makes a manager keep its store or cache in
	 * `directory`: every spelling of the variable the manager reads, each set
	 * to `directory`.
	 *
	 * @remarks
	 * An environment variable wins over a repository's own configuration
	 * (`.npmrc`, `pnpm-workspace.yaml`), so the path a caller caches is the
	 * path the manager writes. Per manager:
	 *
	 * - **npm** — `npm_config_cache` and `NPM_CONFIG_CACHE`. npm reads both
	 *   and the uppercase one wins.
	 * - **pnpm** — `pnpm_config_store_dir` and `PNPM_CONFIG_STORE_DIR`. pnpm
	 *   reads both and the uppercase one wins. `pnpm store path` then reports
	 *   a versioned subdirectory of `directory`.
	 * - **bun** — `BUN_INSTALL_CACHE_DIR`, the one spelling bun reads.
	 *
	 * Both spellings are set where a manager reads two, so a workflow's own
	 * value in either spelling cannot move the store away from `directory`.
	 * `directory` is passed through as given: no IO, no normalisation.
	 *
	 * @example
	 * ```ts
	 * import { PackageManagerCache } from "@effected/npm";
	 *
	 * PackageManagerCache.environment("pnpm", "/home/ci/.pnpm-store");
	 * // => { pnpm_config_store_dir: "/home/ci/.pnpm-store", PNPM_CONFIG_STORE_DIR: "/home/ci/.pnpm-store" }
	 * ```
	 *
	 * @param manager - the manager whose store or cache moves
	 * @param directory - the directory it should use
	 * @returns a fresh record of the variables to set
	 */
	static environment(manager: CachingPackageManager, directory: string): Readonly<Record<string, string>> {
		switch (manager) {
			case "npm":
				return { npm_config_cache: directory, NPM_CONFIG_CACHE: directory };
			case "pnpm":
				return { pnpm_config_store_dir: directory, PNPM_CONFIG_STORE_DIR: directory };
			case "bun":
				return { BUN_INSTALL_CACHE_DIR: directory };
		}
	}
}
