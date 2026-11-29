import { Schema } from "effect";
import { Bool, Integer, Str, StringArray, StringRecord, UnknownRecord, closed, entry } from "./schemas.js";

/**
 * The default catalog, as pnpm 12's `DefaultCatalog` reads it: the map, or a
 * closed section with the map under `entries`. The section is tried first; an
 * `entries` key holding a version range is a package of the map.
 */
const DefaultCatalog = Schema.Union([
	closed({
		entries: StringRecord,
		mode: Schema.optionalKey(Schema.Literals(["manual", "strict", "prefer"])),
		defaultSaveTarget: Schema.optionalKey(Str),
		unused: Schema.optionalKey(Schema.Literals(["ignore", "prune"])),
	}),
	StringRecord,
]);

/** The workspace-structure settings: membership, catalogs, linking and recursive selection. */
export const workspace = {
	catalog: entry("catalog", {
		schema: DefaultCatalog,
		kind: "union",
		description:
			"The default catalog: dependency names and the version ranges the `catalog:` protocol resolves to. Either the map itself, or a section holding it under `entries` beside `mode` (as `catalogMode`), `defaultSaveTarget` (the catalog `pnpm add` saves to, `default` or a named catalog) and `unused` (`ignore` or `prune`, as `catalogPrune`); each nested setting wins over its top-level one.",
		summary: "The default catalog of version ranges that the catalog protocol resolves to.",
		locations: ["workspace"],
		anchor: "catalogs#default-catalog",
	}),
	catalogs: entry("catalogs", {
		schema: Schema.Record(Schema.String, StringRecord),
		kind: "stringRecordRecord",
		description: "The named catalogs: each maps dependency names to the version ranges `catalog:<name>` resolves to.",
		summary: "Named catalogs of version ranges that the catalog protocol resolves to.",
		locations: ["workspace"],
		anchor: "catalogs#named-catalogs",
	}),
	changedFilesIgnorePattern: entry("changedFilesIgnorePattern", {
		schema: StringArray,
		kind: "stringArray",
		description: "Glob patterns of changed files the `--filter` change detection ignores.",
		summary: "Glob patterns of changed files that change-based filtering ignores.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	cleanupUnusedCatalogs: entry("cleanupUnusedCatalogs", {
		schema: Bool,
		kind: "boolean",
		description: "The former name of `catalogPrune`; `catalogPrune` wins when a file sets both.",
		summary: "The former name of catalogPrune.",
		locations: ["workspace"],
	}),
	configDependencies: entry("configDependencies", {
		schema: UnknownRecord,
		kind: "unknownRecord",
		description:
			"Packages pnpm installs before reading the rest of the configuration, keyed by name, each value a version with its integrity.",
		summary: "Packages pnpm installs before it reads the rest of its configuration.",
		locations: ["workspace"],
	}),
	dedupeInjectedDeps: entry("dedupeInjectedDeps", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `true`, injected workspace dependencies whose materialised children turn out to be a subset of the target workspace project's own direct dependencies get rewritten back to symlinks.",
		summary: "Links injected workspace dependencies back as symlinks when an injected copy is unnecessary.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
		anchor: "workspaces#dedupeinjecteddeps",
	}),
	disallowWorkspaceCycles: entry("disallowWorkspaceCycles", {
		schema: Bool,
		kind: "boolean",
		description:
			"Make a cycle among the selected workspace projects an error (`ERR_PNPM_DISALLOW_WORKSPACE_CYCLES`) rather than a warning.",
		summary: "Fails when the selected workspace projects depend on each other in a cycle.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#disallowworkspacecycles",
	}),
	failIfNoMatch: entry("failIfNoMatch", {
		schema: Bool,
		kind: "boolean",
		description:
			"Exit with code 1 when the `--filter` / `--filter-prod` selectors select no workspace project, instead of letting the command run over an empty selection.",
		summary: "Exits with an error when a filter selects no workspace project.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#failifnomatch",
	}),
	ignoreWorkspace: entry("ignoreWorkspace", {
		schema: Bool,
		kind: "boolean",
		description:
			"Treat the project as standalone: no workspace root is discovered, so `pnpm-workspace.yaml` contributes neither settings nor sibling projects.",
		summary: "Treats the project as standalone, ignoring any enclosing workspace.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	ignoreWorkspaceCycles: entry("ignoreWorkspaceCycles", {
		schema: Bool,
		kind: "boolean",
		description:
			"Suppress the report a recursive install makes when the selected workspace projects depend on each other in a cycle.",
		summary: "Suppresses the report of cycles among the selected workspace projects.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#ignoreworkspacecycles",
	}),
	ignoreWorkspaceRootCheck: entry("ignoreWorkspaceRootCheck", {
		schema: Bool,
		kind: "boolean",
		description: "Let `pnpm add` modify a multi-package workspace root without `-w`.",
		summary: "Lets pnpm add modify the workspace root without the workspace-root flag.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#ignoreworkspacerootcheck",
	}),
	includeWorkspaceRoot: entry("includeWorkspaceRoot", {
		schema: Bool,
		kind: "boolean",
		description: "Whether a recursive command also runs on the workspace root project.",
		summary: "Includes the workspace root project in recursive commands.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#includeworkspaceroot",
	}),
	injectWorkspacePackages: entry("injectWorkspacePackages", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `true`, workspace-package resolutions materialize as `file:` (hard-linked copies into the virtual store) instead of `link:` symlinks back to the source.",
		summary: "Installs workspace dependencies as hard-linked copies instead of symlinks.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#injectworkspacepackages",
	}),
	legacyDirFiltering: entry("legacyDirFiltering", {
		schema: Bool,
		kind: "boolean",
		description: "Match a `{<dir>}` filter selector by directory subtree instead of by glob.",
		summary: "Matches directory filter selectors by subtree instead of by glob.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "filtering#legacydirfiltering",
	}),
	linkWorkspacePackages: entry("linkWorkspacePackages", {
		schema: Schema.Union([Bool, Schema.Literal("deep")]),
		kind: "union",
		description:
			"Whether a bare version range resolves to a matching workspace package: `true`, `false`, or `deep` to link in dependencies of dependencies too.",
		summary: "Whether a version range resolves to a matching workspace package instead of the registry.",
		locations: ["workspace", "env"],
		envFormat: "jsonOrText",
		anchor: "workspaces#linkworkspacepackages",
	}),
	packageConfigs: entry("packageConfigs", {
		schema: Schema.Union([UnknownRecord, Schema.Array(UnknownRecord)]),
		kind: "union",
		description:
			"Settings that apply to one project of the workspace instead of all of them, as a map keyed by project name or a list of entries that select projects.",
		summary: "Settings that apply to selected workspace projects instead of all of them.",
		locations: ["workspace"],
		anchor: "settings#packageconfigs",
	}),
	packages: entry("packages", {
		schema: StringArray,
		kind: "stringArray",
		description: "The glob patterns that select the workspace's projects.",
		summary: "Glob patterns that select the projects of the workspace.",
		locations: ["workspace"],
		anchor: "settings#packages",
	}),
	preferWorkspacePackages: entry("preferWorkspacePackages", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `true`, prefer a workspace package over a registry pick even when the registry version is newer than the workspace one.",
		summary: "Prefers a workspace package over a newer version from the registry.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#preferworkspacepackages",
	}),
	saveCatalogName: entry("saveCatalogName", {
		schema: Str,
		kind: "string",
		description:
			"Name of the catalog `pnpm add` saves a new dependency into, set by `--save-catalog-name=<name>` (with `--save-catalog` a shorthand for `default`).",
		summary: "The catalog pnpm add saves new dependencies into.",
		locations: ["workspace", "env"],
		envFormat: "text",
	}),
	saveWorkspaceProtocol: entry("saveWorkspaceProtocol", {
		schema: Schema.Union([Bool, Schema.Literal("rolling")]),
		kind: "union",
		description:
			"How `pnpm add` and `pnpm update` write a dependency linked to a workspace package: `true` saves `workspace:` with the range, `false` saves the range alone, `rolling` saves `workspace:^`/`workspace:~`.",
		summary: "How pnpm add and pnpm update write dependencies on workspace packages.",
		locations: ["workspace", "env"],
		envFormat: "jsonOrText",
		anchor: "workspaces#saveworkspaceprotocol",
	}),
	sharedWorkspaceLockfile: entry("sharedWorkspaceLockfile", {
		schema: Bool,
		kind: "boolean",
		description:
			"Whether the workspace uses a single root `pnpm-lock.yaml`. The `sharedWorkspaceLockfile` setting; default `true`.",
		summary: "Whether the workspace uses one lockfile at its root.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
		anchor: "workspaces#sharedworkspacelockfile",
	}),
	syncInjectedDepsAfterScripts: entry("syncInjectedDepsAfterScripts", {
		schema: StringArray,
		kind: "stringArray",
		description:
			"The scripts after which pnpm re-syncs injected workspace dependencies into the projects that inject them.",
		summary: "Scripts after which pnpm re-syncs injected workspace dependencies.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#syncinjecteddepsafterscripts",
	}),
	testPattern: entry("testPattern", {
		schema: StringArray,
		kind: "stringArray",
		description:
			"Glob patterns of test files: a project whose only changes match them is selected by `--filter` with `...` but not rebuilt.",
		summary: "Glob patterns of test files, whose changes alone do not mark a project for rebuilding.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	workspaceConcurrency: entry("workspaceConcurrency", {
		schema: Integer,
		kind: "number",
		description:
			"How many projects a recursive command processes at once; a zero or negative value is subtracted from the available parallelism.",
		summary: "How many projects a recursive command processes at once.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "workspaces#workspaceconcurrency",
	}),
} as const;
