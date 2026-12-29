import type { PeerDependencyRules, PnpmSettings, PnpmSettingsError, VersioningConfig } from "@effected/pnpm";
import type * as SemVer from "@effected/semver/SemVer";
import type * as Option from "effect/Option";
import type * as Result from "effect/Result";
import { build } from "./internal/build.js";
import { cli } from "./internal/cli.js";
import { convertDeprecated } from "./internal/convert.js";
import { dependencyResolution } from "./internal/dependency-resolution.js";
import { ecosystems } from "./internal/ecosystems.js";
import { init } from "./internal/init.js";
import { network } from "./internal/network.js";
import { nodeModules } from "./internal/node-modules.js";
import { other } from "./internal/other.js";
import { peerDependencies } from "./internal/peer-dependencies.js";
import { entriesOn13 } from "./internal/pnpm13.js";
import { publish } from "./internal/publish.js";
import { readThrough } from "./internal/read.js";
import { store } from "./internal/store.js";
import { tasks } from "./internal/tasks.js";
import { versioning } from "./internal/versioning.js";
import { workspace } from "./internal/workspace.js";
import type { PnpmMajor, PnpmSetting } from "./PnpmSetting.js";
import type { PnpmSettingsConversion } from "./PnpmSettingsConversion.js";

/**
 * Every setting pnpm 12 reads, as data, and a typed read of one setting from
 * `PnpmSettings`.
 *
 * @remarks
 * {@link PnpmSettingsCatalog.entries} holds one {@link PnpmSetting} per setting
 * pnpm 12's config crate deserializes from `pnpm-workspace.yaml`, the global
 * `config.yaml` and the machine-level sources, plus every setting pnpm's
 * settings docs document. It leaves out the five build settings pnpm 12
 * recognises but never applies (`onlyBuiltDependencies`,
 * `onlyBuiltDependenciesFile`, `neverBuiltDependencies`,
 * `ignoredBuiltDependencies`, `executionEnv`; use `allowBuilds`) and settings
 * of other pnpm majors.
 *
 * The entries hold a few hundred schemas in one value a bundler cannot
 * tree-shake, which is why the catalog ships from `@effected/pnpm/settings`
 * and never from the package root. An entry carries facts about pnpm only; a
 * consumer's merge or enforcement policy is laid over it, never stored in it.
 *
 * @example
 * ```ts
 * import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
 *
 * const linker = PnpmSettingsCatalog.entries.nodeLinker;
 * console.log(linker.kind, linker.locations);
 * // => union [ 'workspace', 'env' ]
 * ```
 *
 * @public
 */
export class PnpmSettingsCatalog {
	private constructor() {}

	/** Every pnpm 12 setting, keyed by its camelCase name; frozen. */
	static readonly entries = Object.freeze({
		...cli,
		...network,
		...dependencyResolution,
		...peerDependencies,
		...nodeModules,
		...store,
		...build,
		...other,
		...init,
		...ecosystems,
		...versioning,
		...workspace,
		...publish,
		...tasks,
		// The two settings whose values are the package's own classes. Naming them here
		// also lets the declarations refer to the root's classes through
		// `@effected/pnpm` instead of carrying copies of them.
	} satisfies {
		readonly peerDependencyRules: PnpmSetting<PeerDependencyRules>;
		readonly versioning: PnpmSetting<VersioningConfig>;
	});

	/**
	 * The settings of each pnpm major, keyed by the major: `12` is
	 * {@link PnpmSettingsCatalog.entries}, and `13` holds the settings pnpm 13
	 * reads, described as pnpm 13 reads them.
	 *
	 * @remarks
	 * pnpm 13 is in prerelease and its entries follow 13.0.0-alpha.0, so they
	 * change as pnpm 13 does. A setting pnpm 13 removed has no entry under `13`:
	 * its entry under `12` carries pnpm 13's advice in `deprecation`.
	 *
	 * Where pnpm 12 took a change after that prerelease was cut
	 * (`patchedDependencies` with its `rules` section, `skills.gitignore`), the
	 * pnpm 13 entry describes the pnpm 12 form, which 13.0.0-alpha.0 itself does
	 * not read yet.
	 *
	 * @example
	 * ```ts
	 * import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
	 * import { Schema } from "effect";
	 *
	 * const catalogs = { react: { entries: { react: "^19.0.0" }, unused: "prune" } };
	 * const accepts = (major: 12 | 13) =>
	 *   Schema.is(PnpmSettingsCatalog.byMajor[major].catalogs.schema)(catalogs);
	 * console.log(accepts(12), accepts(13));
	 * // => false true
	 * ```
	 */
	static readonly byMajor: {
		readonly 12: typeof PnpmSettingsCatalog.entries;
		readonly 13: Pnpm13SettingEntries;
	} = Object.freeze({
		12: PnpmSettingsCatalog.entries,
		13: entriesOn13(PnpmSettingsCatalog.entries) as Pnpm13SettingEntries,
	});

	/**
	 * The settings pnpm 12 reads from `pnpm-workspace.yaml`: every entry whose
	 * `locations` holds `"workspace"`, derived from them.
	 *
	 * @remarks
	 * A setting outside the set is one a project's workspace file cannot set:
	 * a machine-level setting such as `stateDir` (the global `config.yaml` and
	 * the environment only), `_auth` (the global file only), or `npmPath` (no
	 * source at all). To test a key read from a file, use
	 * {@link PnpmSettingsCatalog.isWorkspaceFileSetting}.
	 *
	 * @example
	 * ```ts
	 * import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
	 *
	 * console.log(PnpmSettingsCatalog.workspaceFileSettings.has("nodeLinker"));
	 * // => true
	 * console.log(PnpmSettingsCatalog.workspaceFileSettings.has("stateDir"));
	 * // => false
	 * ```
	 */
	static readonly workspaceFileSettings: ReadonlySet<PnpmSettingName> = new Set(
		(Object.keys(PnpmSettingsCatalog.entries) as Array<PnpmSettingName>).filter((name) =>
			PnpmSettingsCatalog.entries[name].locations.includes("workspace"),
		),
	);

	/**
	 * Whether `name` is a setting pnpm 12 reads from `pnpm-workspace.yaml`; see
	 * {@link PnpmSettingsCatalog.workspaceFileSettings}.
	 *
	 * @example
	 * ```ts
	 * import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
	 *
	 * const keys = ["nodeLinker", "stateDir", "notASetting"];
	 * console.log(keys.filter(PnpmSettingsCatalog.isWorkspaceFileSetting));
	 * // => [ 'nodeLinker' ]
	 * ```
	 *
	 * @param name - A key, as written in a settings file.
	 */
	static isWorkspaceFileSetting(name: string): name is PnpmSettingName {
		return (PnpmSettingsCatalog.workspaceFileSettings as ReadonlySet<string>).has(name);
	}

	/**
	 * Rewrite the deprecated settings of one settings document to their
	 * successors, wherever that keeps what pnpm does, and report the rest.
	 *
	 * @remarks
	 * Pure and total: `settings` is the parsed document (`pnpm-workspace.yaml`
	 * or a hook's return) and is not changed. A deprecated setting is moved to
	 * its successor, left out when the document's own successor already wins
	 * over it, or left out when its value says what pnpm does anyway
	 * (`dedupePeers: false`). Anything else stays in the result and is listed in
	 * `unconverted`: `peerDependencyRules`, for one, is never converted, because
	 * a `:peer` override replaces the range a package declares and `"-"` removes
	 * the peer, where a rule only silences a report.
	 *
	 * `target` is the pnpm that will read the result: its major, or its full
	 * version. The major matters for `catalogPrune`: pnpm 12 prunes every catalog by `catalog.unused`, while
	 * pnpm 13 prunes each catalog by its own `unused`, a form pnpm 12 refuses. The
	 * result for every other setting reads the same on both.
	 *
	 * Pass the version whenever you know it. Under `12` the result is for a
	 * current pnpm 12, and an older one may fail on it or ignore it: 12.23.0
	 * fails on `overrides` with `rules`, and 12.12.0 ignores `nodePackageMap`.
	 * For a version, a setting whose successor that pnpm does not read stays as
	 * it is, with the reason `"TargetTooOld"`. The first version of each
	 * successor is `deprecation.successorSince` on the deprecated setting's
	 * entry. For a range, pass the lowest version it allows.
	 *
	 * The document is converted on its own. A value left out because it is
	 * pnpm's default no longer overrides the same deprecated setting in a lower
	 * source, such as the global `config.yaml`.
	 *
	 * Values are checked only as far as a move needs. Decode the result with the
	 * entries' schemas to hold it to pnpm's rules.
	 *
	 * @example
	 * ```ts
	 * import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
	 *
	 * const result = PnpmSettingsCatalog.convertDeprecated(
	 *   { auditLevel: "high", peerDependencyRules: { ignoreMissing: ["react"] } },
	 *   13,
	 * );
	 * console.log(result.settings.audit);
	 * // => { level: "high" }
	 * console.log(result.unconverted.map((entry) => `${entry.setting}: ${entry.reason}`));
	 * // => [ "peerDependencyRules: BehaviorDiffers" ]
	 * ```
	 *
	 * @param settings - One parsed settings document.
	 * @param target - The pnpm that will read the result: a major or a full version.
	 */
	static convertDeprecated(
		settings: Readonly<Record<string, unknown>>,
		target: PnpmMajor | SemVer.SemVer,
	): PnpmSettingsConversion {
		return convertDeprecated(settings, target);
	}

	/**
	 * One setting from `settings`, decoded through its entry: the highest
	 * source pnpm 12 reads the setting from that sets it, or `None`.
	 *
	 * @remarks
	 * Only the sources in the entry's `locations` are consulted, in pnpm's
	 * order: the environment, then `pnpm-workspace.yaml`, then the global
	 * `config.yaml`. A `nodeLinker` in the global file is not read, as pnpm
	 * does not read it; neither is a `stateDir` in the workspace file. The
	 * `npmrc` location is never read: `PnpmSettings` carries no `.npmrc`
	 * values, which `@effected/npm`'s `NpmConfig` reads.
	 *
	 * An environment value is parsed by the entry's `envFormat`, as pnpm 12
	 * parses it: a `json` boolean is `true` or `false` exactly (`yes` and
	 * `TRUE` are ignored), a `text` setting is the value as written, a
	 * `jsonOrText` setting reads `hoisted` and `"hoisted"` alike. A value
	 * pnpm would ignore is skipped to the next source, and a `subkeys` section
	 * is not read from the environment at all. A file value that does not
	 * decode fails `"shape"` naming the setting, with the schema issue as the
	 * `cause`: pnpm 12 refuses such a file. A file's `null` is the value of a
	 * setting that accepts `null` (`scriptShell: null` clears an inherited
	 * shell) and unset for any other.
	 *
	 * @example
	 * ```ts
	 * import { PnpmSettings } from "@effected/pnpm";
	 * import { PnpmSettingsCatalog } from "@effected/pnpm/settings";
	 * import { Result } from "effect";
	 *
	 * const settings = Result.getOrThrow(
	 *   PnpmSettings.fromSourcesResult({ workspace: { text: "nodeLinker: hoisted\n" } }),
	 * );
	 * console.log(PnpmSettingsCatalog.read(settings, "nodeLinker"));
	 * // => a success holding Option.some("hoisted")
	 * ```
	 *
	 * @param settings - The merged settings sources.
	 * @param key - The setting.
	 */
	static read<K extends PnpmSettingName>(
		settings: PnpmSettings,
		key: K,
	): Result.Result<Option.Option<PnpmSettingType<K>>, PnpmSettingsError> {
		return readThrough(settings, PnpmSettingsCatalog.entries[key] as PnpmSetting<unknown>) as Result.Result<
			Option.Option<PnpmSettingType<K>>,
			PnpmSettingsError
		>;
	}
}

/**
 * The name of a setting in `PnpmSettingsCatalog.entries`.
 *
 * @public
 */
export type PnpmSettingName = keyof typeof PnpmSettingsCatalog.entries;

/**
 * The decoded type of a setting in `PnpmSettingsCatalog.entries`.
 *
 * @typeParam K - The setting.
 * @public
 */
export type PnpmSettingType<K extends PnpmSettingName> = (typeof PnpmSettingsCatalog.entries)[K]["schema"]["Type"];

/**
 * The name of a setting pnpm 13 reads, in `PnpmSettingsCatalog.byMajor[13]`.
 *
 * @public
 */
export type Pnpm13SettingName = Exclude<
	PnpmSettingName,
	| "auditConfig"
	| "auditLevel"
	| "catalogPrune"
	| "cleanupUnusedCatalogs"
	| "dedupePeerDependents"
	| "dedupePeers"
	| "enableGlobalVirtualStore"
	| "ignoredOptionalDependencies"
	| "namedRegistries"
	| "nodeExperimentalPackageMap"
	| "nodePackageMapType"
	| "npmPath"
	| "peerDependencyRules"
	| "projectScopedOptionalPeers"
	| "registrySupportsTimeField"
	| "sideEffectsCacheReadonly"
	| "unsafePerm"
	| "updateConfig"
	| "useBetaCli"
	| "warnUnusedOverrides"
>;

/**
 * A named catalog as pnpm 13 reads it: the map of dependency names to version
 * ranges, or a section holding it under `entries` beside its own `unused`.
 *
 * @public
 */
export type Pnpm13Catalog =
	| { readonly [dependency: string]: string }
	| {
			readonly entries: { readonly [dependency: string]: string };
			readonly unused?: "ignore" | "prune";
	  };

/**
 * The entries of `PnpmSettingsCatalog.byMajor[13]`.
 *
 * @public
 */
export type Pnpm13SettingEntries = {
	readonly [K in Pnpm13SettingName]: K extends "catalogs"
		? PnpmSetting<{ readonly [name: string]: Pnpm13Catalog }>
		: (typeof PnpmSettingsCatalog.entries)[K];
};
