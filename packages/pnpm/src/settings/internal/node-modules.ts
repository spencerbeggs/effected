import * as Schema from "effect/Schema";
import { closed } from "../../internal/sections.js";
import { Bool, Str, StringArray, Unsigned, entry } from "./schemas.js";

const NodePackageMapType = Schema.Literals(["standard", "loose"]);

/** `workspaces` is the former name of `projects`, which pnpm still reads. */
const HoistingLimits = Schema.Literals(["none", "projects", "workspaces", "dependencies"]);

/**
 * `nodeLinker` as pnpm 12's `NodeLinkerSetting` reads it: a linker name, or a
 * closed object tagged by `type` with that linker's options. An omitted or
 * `null` option keeps the value from lower-priority sources; `pnp` takes none.
 */
const NodeLinker = Schema.Union([
	Schema.Literals(["isolated", "hoisted", "pnp", "loaded"]),
	closed({
		type: Schema.Literal("isolated"),
		hoist: Schema.optionalKey(
			Schema.NullOr(
				Schema.Union([
					Schema.Boolean,
					closed({
						public: Schema.optionalKey(Schema.NullOr(StringArray)),
						private: Schema.optionalKey(Schema.NullOr(StringArray)),
					}),
				]),
			),
		),
	}),
	closed({ type: Schema.Literal("hoisted"), hoistingLimits: Schema.optionalKey(Schema.NullOr(HoistingLimits)) }),
	closed({ type: Schema.Literal("pnp") }),
	closed({ type: Schema.Literal("loaded"), excluded: Schema.optionalKey(StringArray) }),
]);

/** The `node_modules` and hoisting settings (`docs/settings/node-modules.md`). */
export const nodeModules = {
	dlxCacheMaxAge: entry("dlxCacheMaxAge", {
		schema: Unsigned,
		kind: "number",
		description:
			"The time in minutes after which dlx cache expires. After executing a dlx command, pnpm keeps a cache that omits the installation step for subsequent calls to the same dlx command.",
		summary: "How many minutes the pnpm dlx cache stays valid.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: 1440,
		anchor: "settings/node-modules#dlxcachemaxage",
	}),
	enableGlobalVirtualStore: entry("enableGlobalVirtualStore", {
		schema: Bool,
		kind: "boolean",
		description:
			"The boolean spelling of `virtualStoreType`: `true` is `virtualStoreType: global`. `virtualStoreType` wins when a project sets both.",
		summary: "The boolean spelling of virtualStoreType, where true selects the global virtual store.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/node-modules#enableglobalvirtualstore",
	}),
	enableModulesDir: entry("enableModulesDir", {
		schema: Bool,
		kind: "boolean",
		description: "When `false`, pnpm will not write any files to the modules directory (`node_modules`).",
		summary: "Set to false to stop pnpm writing any files to the modules directory.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/node-modules#enablemodulesdir",
	}),
	externalDependencies: entry("externalDependencies", {
		schema: StringArray,
		kind: "stringArray",
		description: "Names of dependencies that another tool links into the root `node_modules`.",
		summary: "Dependencies that another tool links into the root node_modules directory.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "settings/node-modules#externaldependencies",
	}),
	globalVirtualStoreDir: entry("globalVirtualStoreDir", {
		schema: Str,
		kind: "string",
		description: "The location of the global virtual store. It takes precedence over `virtualStoreDir`.",
		summary: "The location of the global virtual store.",
		locations: ["workspace", "global", "env"],
		envFormat: "text",
		anchor: "settings/node-modules#globalvirtualstoredir",
	}),
	hoist: entry("hoist", {
		schema: Bool,
		kind: "boolean",
		description: "When `true`, all dependencies are hoisted to `node_modules/.pnpm/node_modules`.",
		summary: "Hoists dependencies into the hidden node_modules/.pnpm/node_modules directory.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/node-modules#hoist",
	}),
	hoistingLimits: entry("hoistingLimits", {
		schema: HoistingLimits,
		kind: "enum",
		description: "Controls how far dependencies are hoisted when using `nodeLinker: hoisted`.",
		summary: "Limits how far dependencies are hoisted under the hoisted node linker.",
		locations: ["workspace", "env"],
		envFormat: "jsonOrText",
		default: "none",
		anchor: "settings/node-modules#hoistinglimits",
	}),
	hoistPattern: entry("hoistPattern", {
		schema: Schema.NullOr(StringArray),
		kind: "stringArray",
		description: "Tells pnpm which packages should be hoisted to `node_modules/.pnpm/node_modules`.",
		summary: "Patterns of the packages pnpm hoists into the hidden node_modules/.pnpm/node_modules directory.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "settings/node-modules#hoistpattern",
	}),
	hoistWorkspacePackages: entry("hoistWorkspacePackages", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `true`, the projects of the workspace are hoisting candidates too, not only the packages that come from a registry.",
		summary: "Makes workspace projects hoisting candidates alongside registry packages.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/node-modules#hoistworkspacepackages",
	}),
	modulesCacheMaxAge: entry("modulesCacheMaxAge", {
		schema: Unsigned,
		kind: "number",
		description: "The time in minutes after which orphan packages from the modules directory should be removed.",
		summary: "How many minutes orphan packages stay in the modules directory before pnpm removes them.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: 10080,
		anchor: "settings/node-modules#modulescachemaxage",
	}),
	modulesDir: entry("modulesDir", {
		schema: Str,
		kind: "string",
		description: "The directory in which dependencies will be installed (instead of `node_modules`).",
		summary: "The directory dependencies are installed into in place of node_modules.",
		locations: ["workspace", "env"],
		envFormat: "text",
		anchor: "settings/node-modules#modulesdir",
	}),
	nodeExperimentalPackageMap: entry("nodeExperimentalPackageMap", {
		schema: Bool,
		kind: "boolean",
		description:
			"Deprecated: use `nodePackageMap.mode`. `true` is `mode: load` and `false` is `mode: off`; `nodePackageMap` wins when both are set in one place.",
		summary: "Deprecated switch for the Node.js package map, replaced by nodePackageMap.mode.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		anchor: "settings/node-modules#nodeexperimentalpackagemap",
	}),
	nodeLinker: entry("nodeLinker", {
		schema: NodeLinker,
		kind: "union",
		description:
			"Defines what linker installs Node packages: `isolated`, `hoisted`, `pnp` or `loaded`, or an object that selects one with `type` and groups its options with it: `hoist` (`true`, `false`, or `{ public, private }` pattern lists) for `isolated`, `hoistingLimits` for `hoisted`, `excluded` for `loaded`.",
		summary: "Selects how packages are linked: isolated, hoisted, pnp or loaded.",
		locations: ["workspace", "env"],
		envFormat: "jsonOrText",
		default: "isolated",
		anchor: "settings/node-modules#nodelinker",
		objectFormSince: "12.23.0",
	}),
	nodePackageMap: entry("nodePackageMap", {
		schema: Schema.Struct({
			mode: Schema.optionalKey(Schema.Literals(["off", "write-only", "load"])),
			type: Schema.optionalKey(NodePackageMapType),
		}),
		kind: "object",
		description: "Controls `node_modules/.package-map.json`, which pnpm writes during isolated and hoisted installs.",
		summary: "Controls the node_modules/.package-map.json file pnpm writes during installs.",
		locations: ["workspace", "global", "env"],
		envFormat: "subkeys",
		anchor: "settings/node-modules#nodepackagemapmode",
	}),
	nodePackageMapType: entry("nodePackageMapType", {
		schema: NodePackageMapType,
		kind: "enum",
		description: "Deprecated: use `nodePackageMap.type`. `nodePackageMap` wins when both are set in one place.",
		summary: "The deprecated spelling of nodePackageMap.type.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		anchor: "settings/node-modules#nodepackagemaptype-1",
	}),
	packageImportMethod: entry("packageImportMethod", {
		schema: Schema.Literals(["auto", "hardlink", "copy", "clone", "clone-or-copy"]),
		kind: "enum",
		description:
			"Controls the way packages are imported from the store (if you want to disable symlinks inside `node_modules`, then you need to change the [nodeLinker] setting, not this one).",
		summary: "How pnpm imports package files from the store: hard links, copies or clones.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		default: "auto",
		anchor: "settings/node-modules#packageimportmethod",
	}),
	publicHoistPattern: entry("publicHoistPattern", {
		schema: Schema.NullOr(StringArray),
		kind: "stringArray",
		description:
			"Unlike `hoistPattern`, which hoists dependencies to a hidden modules directory inside the virtual store, `publicHoistPattern` hoists dependencies matching the pattern to the root modules directory.",
		summary: "Patterns of the packages pnpm hoists into the root node_modules directory.",
		locations: ["workspace", "env"],
		envFormat: "json",
		anchor: "settings/node-modules#publichoistpattern",
	}),
	shamefullyHoist: entry("shamefullyHoist", {
		schema: Bool,
		kind: "boolean",
		description:
			"By default, pnpm creates a semistrict `node_modules`, meaning dependencies have access to undeclared dependencies but modules outside of `node_modules` do not.",
		summary: "Hoists every dependency into the root node_modules directory, giving a flat layout.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/node-modules#shamefullyhoist",
	}),
	symlink: entry("symlink", {
		schema: Bool,
		kind: "boolean",
		description: "When `symlink` is set to `false`, pnpm creates a virtual store directory without any symlinks.",
		summary: "Set to false to create the virtual store without any symlinks.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/node-modules#symlink",
	}),
	virtualStoreDir: entry("virtualStoreDir", {
		schema: Str,
		kind: "string",
		description:
			"The directory with links to the store. All direct and indirect dependencies of the project are linked into this directory.",
		summary: "The directory of links into the store that holds every dependency of the project.",
		locations: ["workspace", "global", "env"],
		envFormat: "text",
		anchor: "settings/node-modules#virtualstoredir",
	}),
	virtualStoreDirMaxLength: entry("virtualStoreDirMaxLength", {
		schema: Unsigned,
		kind: "number",
		description:
			"Sets the maximum allowed length of directory names inside the virtual store directory (`node_modules/.pnpm`).",
		summary: "The maximum length of directory names inside the virtual store.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		anchor: "settings/node-modules#virtualstoredirmaxlength",
	}),
	virtualStoreOnly: entry("virtualStoreOnly", {
		schema: Bool,
		kind: "boolean",
		description:
			"When set to `true`, pnpm populates the virtual store without creating importer symlinks, hoisting, bin links, or running lifecycle scripts.",
		summary: "Populates the virtual store without linking projects, hoisting, linking bins or running scripts.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/node-modules#virtualstoreonly",
	}),
	virtualStoreType: entry("virtualStoreType", {
		schema: Schema.Literals(["global", "project"]),
		kind: "enum",
		description: "Names where the virtual store lives: one store per project, or one store per machine.",
		summary: "Whether the virtual store belongs to one project or is shared across the machine.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		default: "project",
		anchor: "settings/node-modules#virtualstoretype",
	}),
} as const;
