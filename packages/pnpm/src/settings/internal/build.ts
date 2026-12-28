import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { UnusedPolicy, closed } from "../../internal/sections.js";
import { Bool, Integer, Str, StringArray, StringRecord, UnknownRecord, entry } from "./schemas.js";

/** An `allowBuilds`-style decision: `true`/`false`, or a string pnpm leaves undecided. */
const BuildDecision = Schema.Union([Schema.Boolean, Schema.String]);

/** One package's entry in `permissions`: pnpm 12's `PackagePermissions`, open to other keys as it is. */
const PackagePermissions = Schema.Struct({
	build: Schema.optionalKey(BuildDecision),
	skills: Schema.optionalKey(Schema.Union([Schema.Boolean, StringArray])),
});

const isPackagePermissions = Schema.is(PackagePermissions);

/** The `permissions` map, keyed like `allowBuilds`. */
const PermissionRules = Schema.Record(Schema.String, PackagePermissions);

/**
 * `permissions` as pnpm 12's `deserialize_permissions` reads it: the map, or a
 * closed section with the map under `rules` beside `unused`. A `rules` key is
 * the section's map when its value is a map of package entries; beside other
 * packages pnpm refuses it, and an empty one is a package named `rules`.
 */
const Permissions = Schema.Union([
	closed({ rules: PermissionRules, unused: Schema.optionalKey(UnusedPolicy) }),
	// Checked on the value as written: decoding drops a package entry's unknown keys.
	UnknownRecord.check(
		Schema.makeFilter((record) => {
			const rules = record.rules;
			const nested =
				typeof rules === "object" &&
				rules !== null &&
				Object.keys(rules).length > 0 &&
				Object.values(rules).every(isPackagePermissions);
			return nested && Object.keys(record).length > 1 ? "put all package permissions inside permissions.rules" : true;
		}),
	).pipe(Schema.decodeTo(PermissionRules, SchemaTransformation.passthrough({ strict: false }))),
]);

const RemoteCache = closed({
	url: Schema.optionalKey(Str),
	team: Schema.optionalKey(Str),
	org: Schema.optionalKey(Str),
	trustedKeys: Schema.optionalKey(StringRecord),
	privateKey: Schema.optionalKey(Str),
	keyId: Schema.optionalKey(Str),
	builderId: Schema.optionalKey(Str),
	publish: Schema.optionalKey(Bool),
	imageDigest: Schema.optionalKey(Str),
	architectureBaseline: Schema.optionalKey(Str),
	buildEnv: Schema.optionalKey(StringRecord),
});

const RemoteSideEffectsCache = closed({
	org: Schema.optionalKey(Str),
	organization: Schema.optionalKey(Str),
	packages: Schema.optionalKey(StringArray),
	publish: Schema.optionalKey(Bool),
	keyId: Schema.optionalKey(Str),
	builderId: Schema.optionalKey(Str),
	imageDigest: Schema.optionalKey(Str),
	architectureBaseline: Schema.optionalKey(Str),
	buildEnv: Schema.optionalKey(StringRecord),
	trustedKeys: Schema.optionalKey(StringRecord),
	privateKey: Schema.optionalKey(Str),
});

const SideEffectsCacheSettings = Schema.Struct({
	read: Schema.optionalKey(Bool),
	write: Schema.optionalKey(Bool),
	remote: Schema.optionalKey(RemoteSideEffectsCache),
	exclude: Schema.optionalKey(StringArray),
	key: Schema.optionalKey(
		closed({ env: Schema.optionalKey(StringArray), excludeNodeVersion: Schema.optionalKey(Bool) }),
	),
});

const UNUSED_PATCH_POLICIES = ["error", "warn", "ignore"] as const;
const UnusedPatchPolicy = Schema.Literals(UNUSED_PATCH_POLICIES);

/** One patch: its file, or the file with its own policy and the advisories it fixes. */
const PatchedDependency = Schema.Union([
	Str,
	closed({
		path: Str,
		unused: Schema.optionalKey(UnusedPatchPolicy),
		fixes: Schema.optionalKey(StringArray),
	}),
]);

const PatchedDependencyMap = Schema.Record(Schema.String, PatchedDependency);

/** `patchedDependencies`: the map, or a section holding it under `rules` beside `unused`. */
const PatchedDependencies = Schema.Union([
	closed({ rules: PatchedDependencyMap, unused: Schema.optionalKey(UnusedPatchPolicy) }),
	PatchedDependencyMap.check(
		Schema.makeFilter((map) => {
			if (Schema.is(PatchedDependencyMap)(map.rules)) return "Package entries cannot sit beside `rules`";
			return UNUSED_PATCH_POLICIES.some((policy) => policy === map.unused)
				? "`unused` needs the patches under `rules`"
				: true;
		}),
	),
]);

/** The build, scripts and patch settings (`docs/settings/build.md`). */
export const build = {
	allowBuilds: entry("allowBuilds", {
		schema: Schema.Record(Schema.String, Schema.Union([Schema.Boolean, Schema.String])),
		kind: "booleanRecord",
		description:
			"Packages whose build scripts are allowed (`true`) or refused (`false`), keyed by package name or `name@version`; any other value leaves the package undecided.",
		summary: "Which dependencies may run their build scripts, keyed by package name or version.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "settings/build#allowbuilds",
	}),
	allowUnusedPatches: entry("allowUnusedPatches", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `true`, configured patches that don't match any installed dependency produce a warning instead of failing the install with `ERR_PNPM_UNUSED_PATCH`.",
		summary: "Warns instead of failing when a configured patch matches no installed dependency.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "cli/patch#allowunusedpatches",
	}),
	childConcurrency: entry("childConcurrency", {
		schema: Integer,
		kind: "number",
		description: "The maximum number of child processes to allocate simultaneously to build node_modules.",
		summary: "The maximum number of child processes pnpm runs at once to build dependencies.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: 5,
		anchor: "settings/build#childconcurrency",
	}),
	dangerouslyAllowAllBuilds: entry("dangerouslyAllowAllBuilds", {
		schema: Bool,
		kind: "boolean",
		description:
			"If set to `true`, all build scripts (e.g. `preinstall`, `install`, `postinstall`) from dependencies will run automatically, without requiring approval.",
		summary: "Runs the build scripts of every dependency automatically, without approval.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/build#dangerouslyallowallbuilds",
	}),
	globalPnpmfile: entry("globalPnpmfile", {
		schema: Str,
		kind: "string",
		description:
			"Loaded ahead of every project pnpmfile and left out of `pnpmfileChecksum`, matching the entry pnpm's `requireHooks` pushes first with `includeInChecksum: false`.",
		summary: "A pnpmfile loaded before every project pnpmfile and left out of the pnpmfile checksum.",
		locations: ["workspace", "global", "env"],
		envFormat: "text",
		anchor: "pnpmfile#globalpnpmfile",
	}),
	ignorePnpmfile: entry("ignorePnpmfile", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `true`, no pnpmfile hooks run: neither the pnpmfiles the project configures or ships nor those of config-dependency plugins are loaded, so `readPackage`, `updateConfig`, `afterAllResolved`, custom resolvers and custom fetchers are all skipped.",
		summary: "Skips every pnpmfile hook, including the hooks of config dependency plugins.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "pnpmfile#ignorepnpmfile",
	}),
	ignoreScripts: entry("ignoreScripts", {
		schema: Bool,
		kind: "boolean",
		description: "Do not execute any scripts defined in the project `package.json` and its dependencies.",
		summary: "Skips the scripts of the project and its dependencies.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/build#ignorescripts",
	}),
	nodeOptions: entry("nodeOptions", {
		schema: Schema.NullOr(Str),
		kind: "string",
		description: "Options to pass through to Node.js via the `NODE_OPTIONS` environment variable.",
		summary: "Options passed to Node.js through the NODE_OPTIONS environment variable.",
		locations: ["workspace", "global", "env"],
		envFormat: "text",
		anchor: "settings/build#nodeoptions",
	}),
	patchedDependencies: entry("patchedDependencies", {
		schema: PatchedDependencies,
		kind: "union",
		description:
			"Patches to apply to dependencies: keys are `name` or `name@version`, values are patch file paths, relative to the workspace root or absolute, or `{ path, unused, fixes }`. Either the map itself, or a section holding it under `rules` beside `unused` (`error`, `warn` or `ignore`), which decides what an install does about a patch that matched no dependency; a patch's own `unused` wins.",
		summary: "Patch files to apply to dependencies, keyed by package name or name and version.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "cli/patch#patcheddependencies",
		objectFormSince: "12.30.0",
	}),
	patchesDir: entry("patchesDir", {
		schema: Str,
		kind: "string",
		description: "The directory `pnpm patch-commit` writes generated patch files to; `patches` when unset.",
		summary: "The directory pnpm patch-commit writes patch files to.",
		locations: ["workspace", "env"],
		envFormat: "text",
	}),
	pending: entry("pending", {
		schema: Bool,
		kind: "boolean",
		description: "Rebuild only dependencies and projects whose builds are pending.",
		summary: "Makes pnpm rebuild only the dependencies and projects whose builds are pending.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	permissions: entry("permissions", {
		schema: Permissions,
		kind: "union",
		description:
			"What each dependency may do, keyed like `allowBuilds`: whether it may run its build (`build`) and which agent skills it may link (`skills`). Either the map itself, or a section holding it under `rules` beside `unused` (`warn` or `ignore`).",
		summary: "What each dependency may do: run its build, and link agent skills.",
		locations: ["workspace"],
		anchor: "settings/build#permissions",
		objectFormSince: "12.24.0",
	}),
	pnpmfile: entry("pnpmfile", {
		schema: Schema.Union([Str, StringArray]),
		kind: "union",
		description:
			"Explicit pnpmfiles resolved against the workspace root. `None` discovers the default `.pnpmfile.mjs` or `.pnpmfile.cjs`.",
		summary: "The pnpmfiles pnpm loads, resolved against the workspace root.",
		locations: ["workspace", "env"],
		envFormat: "jsonOrText",
		anchor: "pnpmfile#pnpmfile",
	}),
	remoteCache: entry("remoteCache", {
		schema: RemoteCache,
		kind: "object",
		description:
			"The server that shares build output between machines, and the keys every shared artifact is signed and verified with.",
		summary: "The remote build cache server and the keys its shared artifacts are signed with.",
		locations: ["workspace", "global"],
		anchor: "settings/build#remotecache",
	}),
	remoteSideEffectsCache: entry("remoteSideEffectsCache", {
		schema: RemoteSideEffectsCache,
		kind: "object",
		description:
			"The older spelling of the shared remote build cache that `sideEffectsCache.remote` and `remoteCache` now carry: the organization, the packages it covers and the signing keys.",
		summary: "The older spelling of the remote build cache settings.",
		locations: ["workspace", "global"],
	}),
	sideEffectsCache: entry("sideEffectsCache", {
		schema: Schema.Union([Bool, SideEffectsCacheSettings]),
		kind: "union",
		description:
			"Use and cache the results of (pre/post)install hooks. A boolean sets reading and writing together; the object form sets `read`, `write`, a `remote` cache, the packages to `exclude`, and what goes into the cache `key`.",
		summary: "Caches the results of dependency install scripts, or configures that cache in the object form.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/build#sideeffectscache",
		objectFormSince: "12.1.0",
	}),
	sideEffectsCacheReadonly: entry("sideEffectsCacheReadonly", {
		schema: Bool,
		kind: "boolean",
		description: "Only use the side effects cache if present, do not create it for new packages.",
		summary: "Uses the side effects cache when present without writing new entries to it.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/build#sideeffectscachereadonly",
	}),
	skills: entry("skills", {
		schema: Schema.Struct({ dirs: Schema.optionalKey(StringArray), gitignore: Schema.optionalKey(Bool) }),
		kind: "object",
		description:
			"The directories, relative to the workspace root, that pnpm links approved agent skills into (`dirs`), and whether pnpm lists those links in each directory's `.gitignore` (`gitignore`). A project's `pnpm-workspace.yaml` may set `dirs` only to an empty list, which turns agent skills off; pnpm ignores a list of directories there.",
		summary: "The directories pnpm links approved agent skills into, and whether it gitignores the links.",
		locations: ["workspace", "global", "env"],
		envFormat: "subkeys",
		anchor: "settings/build#skillsdirs",
	}),
	strictDepBuilds: entry("strictDepBuilds", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `strictDepBuilds` is enabled, the installation will exit with a non-zero exit code if any dependencies have unreviewed build scripts (aka postinstall scripts).",
		summary: "Fails installation when any dependency has build scripts that were not reviewed.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/build#strictdepbuilds",
	}),
	unsafePerm: entry("unsafePerm", {
		schema: Bool,
		kind: "boolean",
		description:
			"When set to `false`, lifecycle scripts run with `TMPDIR` set to the package's `node_modules/.tmp` directory.",
		summary: "Set to false to run lifecycle scripts with a package-local temporary directory.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/build#unsafeperm",
	}),
	verifyDepsBeforeRun: entry("verifyDepsBeforeRun", {
		schema: Schema.Union([Schema.Literals(["install", "warn", "error", "prompt", "true", "false"]), Schema.Boolean]),
		kind: "union",
		description:
			"Whether `pnpm run` and `pnpm exec` check the state of dependencies first, and what they do when it is stale: `install`, `warn`, `error`, `prompt`, `true` (check only) or `false`.",
		summary: "Whether pnpm run and pnpm exec first check that dependencies are current, and what they do if not.",
		locations: ["workspace", "global", "env"],
		envFormat: "flag",
		default: "install",
		anchor: "settings/build#verifydepsbeforerun",
	}),
} as const;
