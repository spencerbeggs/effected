import * as Option from "effect/Option";
import type { PnpmMajor, PnpmSettingUnset } from "../PnpmSetting.js";

// What pnpm hands an `updateConfig` hook for a setting no source sets. pnpm
// serializes its resolved configuration (`WorkspaceSettings::from_resolved`,
// `crates/config/src/workspace_yaml/resolved.rs`), so most defaults arrive as
// values. Held to what pnpm 12.30.1 and 13.0.0-alpha.0 each handed a hook
// (`__test__/fixtures/pnpm-<major>-hook-input.json`). Which values another
// setting moves was found by setting each one alone and comparing the input.

/** Settings with a default that a hook does not see: pnpm reports them only as a source set them. */
const ABSENT: ReadonlySet<string> = new Set([
	"preferSymlinkedExecutables",
	"minimumReleaseAgeStrict",
	"strictSsl",
	"runtime",
	"pmOnFail",
	"loglevel",
	"lockfile",
	"minimumReleaseAge",
	"optimisticRepeatInstall",
	"preferFrozenLockfile",
	"shamefullyHoist",
]);

type Computed = Omit<Extract<PnpmSettingUnset, { readonly kind: "computed" }>, "kind" | "derivedFrom">;

/** Values pnpm works out from the machine, the project or the command. */
const COMPUTED: Readonly<Record<string, Computed>> = {
	cacheDir: { from: "machine", detail: "pnpm's cache directory for the platform and user." },
	ci: { from: "machine", detail: "`true` when the environment is detected as CI." },
	lockfileDir: { from: "project", detail: "The directory the lockfile is written to." },
	networkConcurrency: {
		from: "machine",
		detail: "Three times one less than the available CPUs, held between 64 and 96.",
	},
	pnpmfile: { from: "project", detail: "The paths of the pnpmfiles being run." },
	stateDir: { from: "machine", detail: "pnpm's state directory for the platform and user." },
	unsafePerm: { from: "machine", detail: "`false` when running as root on POSIX, else `true`." },
	userAgent: { from: "machine", detail: "Names the pnpm version, the platform and the architecture." },
	useStderr: { from: "command", detail: "`true` for `pnpm run` and `pnpm exec`, else `false`." },
	virtualStoreDirMaxLength: { from: "machine", detail: "60 on Windows, else 120." },
	workspaceConcurrency: { from: "machine", detail: "The available CPUs, at most 4." },
};

/** Fixed values the entry's `default` does not hold. */
const FIXED: Readonly<Record<string, unknown>> = {
	aggregateOutput: false,
	allowBuilds: {},
	allowUnusedPatches: false,
	allowedDeprecatedVersions: {},
	cargo: { enabled: false },
	catalogs: {},
	changedFilesIgnorePattern: [],
	concurrencyGroups: {},
	disallowWorkspaceCycles: false,
	externalDependencies: [],
	fetchMinSpeedKiBps: 50,
	fetchWarnTimeoutMs: 10000,
	forceLegacyDeploy: false,
	gitChecks: true,
	gitShallowHosts: ["github.com", "gist.github.com", "gitlab.com", "bitbucket.com", "bitbucket.org"],
	globalShims: { bun: "auto", deno: "auto", node: "auto" },
	hoistPattern: ["*"],
	ignorePnpmfile: false,
	ignoreWorkspace: false,
	ignoreWorkspaceCycles: false,
	ignoreWorkspaceRootCheck: false,
	includeWorkspaceRoot: false,
	initType: "module",
	injectWorkspacePackages: false,
	legacyDirFiltering: false,
	linkWorkspacePackages: false,
	mergeGitBranchLockfilesBranchPattern: [],
	nodeDownloadMirrors: {},
	nodeExperimentalPackageMap: false,
	nodePackageMap: { mode: "off", type: "standard" },
	nodePackageMapType: "standard",
	offline: false,
	packages: ["."],
	peerDependencyRules: {},
	pending: false,
	permissions: {},
	pipelines: {},
	preferOffline: false,
	preferWorkspacePackages: false,
	publicHoistPattern: [],
	publishWaitTimeout: 0,
	python: {
		constraints: [],
		enabled: false,
		executable: null,
		extras: [],
		groups: ["dev"],
		overrides: [],
		versions: [],
	},
	registry: "https://registry.npmjs.org/",
	requiredScripts: [],
	reverse: false,
	savePeer: false,
	saveWorkspaceProtocol: "rolling",
	skills: {},
	skipManifestObfuscation: false,
	stream: false,
	syncInjectedDepsAfterScripts: [],
	tagVersionPrefix: "v",
	tasks: {},
	testPattern: [],
	tools: {},
	versioning: {},
};

/**
 * What changes the value a hook sees for this setting while it is unset
 * itself: another setting, or the one key of it that does (`catalog.mode`).
 */
const DERIVED_FROM: Readonly<Record<string, ReadonlyArray<string>>> = {
	allowBuilds: ["permissions"],
	allowUnusedPatches: ["patchedDependencies.unused"],
	audit: ["auditConfig.ignoreGhsas", "auditLevel"],
	catalogMode: ["catalog.mode"],
	catalogPrune: ["catalog.unused", "cleanupUnusedCatalogs"],
	catalogs: ["catalog"],
	enableGlobalVirtualStore: ["nodeLinker", "virtualStoreType"],
	hoist: ["nodeLinker"],
	hoistPattern: ["hoist", "nodeLinker", "virtualStoreOnly"],
	hoistingLimits: ["nodeLinker"],
	nodeExperimentalPackageMap: ["nodePackageMap.mode"],
	nodePackageMap: ["nodeExperimentalPackageMap", "nodePackageMapType"],
	nodePackageMapType: ["nodePackageMap.type"],
	publicHoistPattern: ["nodeLinker", "shamefullyHoist"],
	registry: ["registries.default"],
	saveCatalogName: ["catalog.defaultSaveTarget"],
	sideEffectsCache: ["sideEffectsCacheReadonly"],
	update: ["updateConfig"],
	warnUnusedOverrides: ["overrides.unused"],
};

/** What a hook receives for `name` on pnpm `major` when nothing sets it; `fallback` is the entry's default. */
export const unsetOf = (
	name: string,
	fallback: Option.Option<unknown>,
	major: PnpmMajor,
	readOn: (setting: string) => boolean,
): PnpmSettingUnset => {
	const derivedFrom = (Object.hasOwn(DERIVED_FROM, name) ? (DERIVED_FROM[name] ?? []) : []).filter((path) =>
		readOn(path.split(".", 1)[0] as string),
	);
	if (Object.hasOwn(COMPUTED, name)) return { kind: "computed", ...(COMPUTED[name] as Computed), derivedFrom };
	if (Object.hasOwn(FIXED, name)) return { kind: "fixed", value: FIXED[name], derivedFrom };
	// pnpm 12 reports `virtualStoreType` only under its deprecated spelling, `enableGlobalVirtualStore`.
	const unreported = ABSENT.has(name) || (major === 12 && name === "virtualStoreType");
	return unreported || Option.isNone(fallback)
		? { kind: "absent", derivedFrom }
		: { kind: "fixed", value: fallback.value, derivedFrom };
};
