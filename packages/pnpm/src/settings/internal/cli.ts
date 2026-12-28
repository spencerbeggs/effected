import * as Schema from "effect/Schema";
import { closed } from "../../internal/sections.js";
import { Bool, Str, StringRecord, entry } from "./schemas.js";

/** `tools`: per-tool download sources; only Node.js publishes release channels. */
const ToolSettings = closed({ mirror: Schema.optionalKey(Str), channels: Schema.optionalKey(StringRecord) });
const Tools = closed({
	node: Schema.optionalKey(ToolSettings),
	bun: Schema.optionalKey(closed({ mirror: Schema.optionalKey(Str) })),
	python: Schema.optionalKey(closed({ mirror: Schema.optionalKey(Str) })),
	rust: Schema.optionalKey(closed({ mirror: Schema.optionalKey(Str) })),
});

/** The command-line and Node.js settings (`docs/settings/cli.md`), and the recursive-run output switches. */
export const cli = {
	aggregateOutput: entry("aggregateOutput", {
		schema: Bool,
		kind: "boolean",
		description: "Hold each script's streamed output until the script exits, then print it as one block.",
		summary: "Prints each script's output as one block when the script exits instead of streaming it.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	bail: entry("bail", {
		schema: Bool,
		kind: "boolean",
		description: "Whether recursive commands stop after the first failure.",
		summary: "Stops a recursive command after the first project that fails.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: true,
	}),
	color: entry("color", {
		schema: Schema.Union([Schema.Boolean, Schema.Literals(["always", "auto", "never"])]),
		kind: "union",
		description:
			"Controls colors in the output: `auto`, `always` or `never`; `true` is `always` and `false` is `never`.",
		summary: "Controls colored output: auto, always or never.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		default: "auto",
		anchor: "settings/cli#no-color",
	}),
	editor: entry("editor", {
		schema: Schema.NullOr(Str),
		kind: "string",
		description:
			"The editor command `pnpm edit` opens an installed package in, arguments allowed (`code --wait`). Without it pnpm uses `EDITOR`, then `VISUAL`, then `notepad` on Windows or `vi` elsewhere. Only the global `config.yaml` and `PNPM_CONFIG_EDITOR` set it: a `pnpm-workspace.yaml` that names an editor fails to load.",
		summary: "The editor command pnpm edit opens installed packages in.",
		locations: ["global", "env"],
		envFormat: "text",
	}),
	engineStrict: entry("engineStrict", {
		schema: Bool,
		kind: "boolean",
		description:
			"If this is enabled, installation fails when the project or a dependency declares an `engines.node` range that does not accept the current Node.js version.",
		summary: "Fails installation when a project or dependency does not support the current Node.js version.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/cli#enginestrict",
	}),
	loglevel: entry("loglevel", {
		schema: Schema.Literals(["silent", "error", "warn", "info", "debug"]),
		kind: "enum",
		description:
			"Any logs at or higher than the given level will be shown. You can instead pass `--silent` to turn off all output logs.",
		summary: "The lowest level of log message pnpm prints, from debug up to silent.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		default: "info",
		anchor: "settings/cli#loglevel",
	}),
	nodeDownloadMirrors: entry("nodeDownloadMirrors", {
		schema: StringRecord,
		kind: "stringRecord",
		description:
			"Custom Node.js download mirrors, keyed by release channel (`release`, `rc`, `nightly`, ...), each value the complete base URL for its channel.",
		summary: "Custom Node.js download mirrors, one base URL per release channel.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		anchor: "settings/cli#nodedownloadmirrors",
	}),
	nodeVersion: entry("nodeVersion", {
		schema: Str,
		kind: "string",
		description: "The Node.js version to use when checking a package's `engines` setting.",
		summary: "The Node.js version pnpm assumes when checking a package's engines field.",
		locations: ["workspace", "global", "env"],
		envFormat: "text",
		anchor: "settings/cli#nodeversion",
	}),
	npmPath: entry("npmPath", {
		schema: Str,
		kind: "string",
		description:
			"The location of the npm binary that pnpm uses for some actions, like publishing. Documented, but pnpm 12's config reader takes it from no source.",
		summary: "The npm binary pnpm uses for some actions, such as publishing.",
		locations: [],
		anchor: "settings/cli#npmpath",
	}),
	pmOnFail: entry("pmOnFail", {
		schema: Schema.Literals(["download", "error", "warn", "ignore"]),
		kind: "enum",
		description:
			"Overrides the `onFail` behavior of both the `packageManager` field and `devEngines.packageManager` when the running pnpm version does not match the declared one.",
		summary: "What pnpm does when its version does not match the package manager the project declares.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		default: "download",
		anchor: "settings/cli#pmonfail",
	}),
	progress: entry("progress", {
		schema: Bool,
		kind: "boolean",
		description: "Controls whether dependency and download progress lines are printed during installation.",
		summary: "Controls whether pnpm prints progress lines during installation.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/cli#progress",
	}),
	recursiveInstall: entry("recursiveInstall", {
		schema: Bool,
		kind: "boolean",
		description:
			"If this is enabled, the primary behaviour of `pnpm install` becomes that of `pnpm install -r`, meaning the install is performed on all workspace or subdirectory packages.",
		summary: "Makes pnpm install run over every workspace project, as pnpm install -r does.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/cli#recursiveinstall",
	}),
	reporter: entry("reporter", {
		schema: Schema.Literals(["default", "append-only", "ndjson", "silent"]),
		kind: "enum",
		description: "Selects the log reporter: `default`, `append-only`, `ndjson` or `silent`.",
		summary: "Selects the log reporter: default, append-only, ndjson or silent.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		anchor: "settings/cli#reporter",
	}),
	reporterHidePrefix: entry("reporterHidePrefix", {
		schema: Bool,
		kind: "boolean",
		description: "Omit the project prefix from the streamed output lines of running scripts.",
		summary: "Omits the project prefix from the output lines of scripts run recursively.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	reverse: entry("reverse", {
		schema: Bool,
		kind: "boolean",
		description: "Reverse the project order of recursive commands.",
		summary: "Reverses the project order of recursive commands.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	runtime: entry("runtime", {
		schema: Bool,
		kind: "boolean",
		description:
			"When `false`, installing commands such as `pnpm install`, `pnpm add`, and `pnpm dedupe` skip the runtimes declared in `devEngines.runtime` and `engines.runtime`.",
		summary: "Controls whether installing commands also install the runtimes a project declares.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
		anchor: "settings/cli#runtime",
	}),
	runtimeOnFail: entry("runtimeOnFail", {
		schema: Schema.Literals(["download", "error", "warn", "ignore"]),
		kind: "enum",
		description:
			"Overrides the `onFail` field of `devEngines.runtime` (and `engines.runtime`) in the root project's `package.json`.",
		summary: "What pnpm does when the available runtime does not match the one the root project declares.",
		locations: ["workspace", "global", "env"],
		envFormat: "jsonOrText",
		anchor: "settings/cli#runtimeonfail",
	}),
	sort: entry("sort", {
		schema: Bool,
		kind: "boolean",
		description: "Sort recursive workspace projects topologically.",
		summary: "Runs recursive commands over workspace projects in topological order.",
		locations: ["workspace", "env"],
		envFormat: "json",
		default: true,
	}),
	stream: entry("stream", {
		schema: Bool,
		kind: "boolean",
		description:
			"Stream a recursive command's script output as it arrives, one prefixed line at a time, instead of letting the child write to the terminal directly.",
		summary: "Streams the script output of recursive commands as it arrives, one prefixed line at a time.",
		locations: ["workspace", "env"],
		envFormat: "json",
	}),
	tools: entry("tools", {
		schema: Tools,
		kind: "object",
		description:
			"Download sources for the programs pnpm installs (`node`, `bun`, `python`, `rust`): a mirror per tool, and per-channel mirrors for Node.js.",
		summary: "Download mirrors for the tools pnpm installs: Node.js, Bun, Python and Rust.",
		locations: ["global", "env"],
		envFormat: "json",
		anchor: "settings/cli#tools",
	}),
	useBetaCli: entry("useBetaCli", {
		schema: Bool,
		kind: "boolean",
		description:
			"Experimental option that enables beta features of the CLI. This means that you may get some changes to the CLI functionality that are breaking changes, or potentially bugs.",
		summary: "Enables experimental beta features of the pnpm CLI.",
		locations: ["workspace", "global", "env"],
		envFormat: "json",
		default: false,
		anchor: "settings/cli#usebetacli",
	}),
} as const;
