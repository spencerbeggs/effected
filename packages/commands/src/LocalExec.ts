import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Eff from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { ChildProcess } from "effect/process";
import * as Schema from "effect/Schema";

/**
 * The package managers whose project-local exec argv this package knows.
 *
 * @remarks
 * Structurally identical to `@effected/workspaces`' `PackageManagerName` and
 * assigns freely to and from it — deliberately **not** an import, because an
 * edge to `@effected/workspaces` would raise this package's tier; its one
 * `@effected` dependency, `@effected/source`, depends on nothing. The names are a three-value literal; the
 * *detection* of which one owns a directory is what
 * `@effected/workspaces` contributes, through {@link LocalExec}.
 *
 * @public
 */
export const Launcher = Schema.Literals(["npm", "pnpm", "bun"]);

/**
 * The decoded type of {@link (Launcher:variable)}.
 *
 * @public
 */
export type Launcher = typeof Launcher.Type;

/**
 * The per-launcher argv prefix record: exec, dlx and script-runner.
 *
 * @remarks
 * The return type of {@link LocalExec.prefixes} — exported so a consumer can
 * hold or pass the whole record without re-deriving its shape.
 *
 * @public
 */
export interface LauncherPrefixes {
	/** argv prefix that runs a project-local binary, e.g. `["pnpm", "exec"]`. */
	readonly prefix: ReadonlyArray<string>;
	/** argv prefix that fetch-and-runs a package binary, e.g. `["pnpm", "dlx"]`. */
	readonly dlxPrefix: ReadonlyArray<string>;
	/** argv prefix that runs a `package.json` script, e.g. `["pnpm", "run"]`. */
	readonly scriptPrefix: ReadonlyArray<string>;
}

/** The argv prefixes for each launcher. The one place this knowledge lives. */
const PREFIXES: Readonly<Record<Launcher, LauncherPrefixes>> = {
	// `--no` refuses to silently install a missing binary; the `--` stops npx
	// from claiming the tool's own flags. `npm run` needs its own `--` for the
	// same reason: npm silently CLAIMS flag arguments after the script name
	// (probed live at npm 11: `npm run args --flag` delivers nothing to the
	// script; `npm run -- args --flag` delivers `--flag`). The other two
	// managers forward post-script arguments without it.
	npm: { prefix: ["npx", "--no", "--"], dlxPrefix: ["npx"], scriptPrefix: ["npm", "run", "--"] },
	pnpm: { prefix: ["pnpm", "exec"], dlxPrefix: ["pnpm", "dlx"], scriptPrefix: ["pnpm", "run"] },
	// `--no-install` is bun's equivalent of npm's `--no`.
	bun: { prefix: ["bun", "x", "--no-install"], dlxPrefix: ["bun", "x"], scriptPrefix: ["bun", "run"] },
};

/**
 * Which of a launcher's three prefixes an invocation used: `prefix` (`"exec"`),
 * `dlxPrefix` (`"dlx"`) or `scriptPrefix` (`"script"`).
 *
 * @public
 */
export const ExecKind = Schema.Literals(["exec", "dlx", "script"]);

/**
 * The decoded type of {@link (ExecKind:variable)}.
 *
 * @public
 */
export type ExecKind = typeof ExecKind.Type;

/**
 * An argv split back into its launcher prefix, the binary (or script name) it
 * runs, and the arguments after it — what {@link LocalExec.parse} answers.
 *
 * @public
 */
export interface ParsedInvocation {
	/** The package manager whose prefix the argv starts with. */
	readonly launcher: Launcher;
	/** Which of the launcher's prefixes it is. */
	readonly kind: ExecKind;
	/** The binary the prefix runs — the script name when `kind` is `"script"`. */
	readonly binary: string;
	/** Every argument after `binary`, verbatim. */
	readonly rest: ReadonlyArray<string>;
}

/**
 * Spellings `LocalExec.parse` recognizes but `LocalExec.prefixes` never emits:
 * the real alternative forms of the same three launches. Recognition only —
 * the canonical table above stays the one thing `prefixes` hands out.
 */
const ALIASES: ReadonlyArray<readonly [Launcher, ExecKind, ReadonlyArray<string>]> = [
	["npm", "exec", ["npm", "exec", "--no", "--"]],
	["npm", "exec", ["npx", "--no-install"]],
	["npm", "exec", ["npx", "--no"]],
	["npm", "dlx", ["npm", "exec", "--"]],
	["npm", "dlx", ["npm", "exec"]],
	["npm", "dlx", ["npm", "x"]],
	["npm", "dlx", ["npx", "--yes"]],
	["npm", "dlx", ["npx", "-y"]],
	["npm", "script", ["npm", "run"]],
	["npm", "script", ["npm", "run-script"]],
	["pnpm", "dlx", ["pnpx"]],
	["bun", "exec", ["bunx", "--no-install"]],
	["bun", "dlx", ["bunx"]],
];

const KIND_FIELD: Readonly<Record<ExecKind, keyof LauncherPrefixes>> = {
	exec: "prefix",
	dlx: "dlxPrefix",
	script: "scriptPrefix",
};

/** @internal */
export interface ParseRow {
	readonly launcher: Launcher;
	readonly kind: ExecKind;
	readonly tokens: ReadonlyArray<string>;
}

/**
 * Every recognized prefix, longest first — a longer prefix always wins, which
 * is what tells `npx --no -- tool` (exec) from `npx` (dlx) and
 * `bun x --no-install tool` from `bun x`. Derived from `PREFIXES`, so the
 * parse direction cannot drift from the build direction.
 */
/** @internal Exported for the ordering test only; not re-exported by any entry point. */
export const PARSE_TABLE: ReadonlyArray<ParseRow> = [
	...Launcher.literals.flatMap((launcher) =>
		ExecKind.literals.map((kind): ParseRow => ({ launcher, kind, tokens: PREFIXES[launcher][KIND_FIELD[kind]] })),
	),
	...ALIASES.map(([launcher, kind, tokens]): ParseRow => ({ launcher, kind, tokens })),
].sort((a, b) => b.tokens.length - a.tokens.length);

/**
 * How to run a project-local binary here.
 *
 * @remarks
 * This is the whole of what tool discovery needs from a workspace: argv
 * prefixes and a directory to run them in. It deliberately carries no workspace
 * root, no manifest and no package-manager semantics — `label` is for
 * reporting only, and nothing in this package branches on it.
 *
 * @public
 */
export class ExecContext extends Schema.Class<ExecContext>("ExecContext")({
	/** Human label of the launcher, e.g. `"pnpm"`. Reporting only. */
	label: Schema.String,
	/** argv prefix that runs a project-local binary, e.g. `["pnpm", "exec"]`. */
	prefix: Schema.Array(Schema.String),
	/** argv prefix that fetch-and-runs a package binary, e.g. `["pnpm", "dlx"]`. */
	dlxPrefix: Schema.Array(Schema.String),
	/** argv prefix that runs a `package.json` script, e.g. `["pnpm", "run"]`. */
	scriptPrefix: Schema.Array(Schema.String),
	/** Directory the prefix must run in. Omitted means "wherever the caller is". */
	directory: Schema.optionalKey(Schema.String),
}) {
	/** Prefixes `command` with `prefix` and applies `directory`, returning a core `Command`. */
	apply(command: ChildProcess.StandardCommand): ChildProcess.Command {
		return this.withPrefix(command, this.prefix);
	}

	/** As {@link ExecContext.apply}, using `dlxPrefix` — the fetch-and-run launcher. */
	applyDlx(command: ChildProcess.StandardCommand): ChildProcess.Command {
		return this.withPrefix(command, this.dlxPrefix);
	}

	/**
	 * As {@link ExecContext.apply}, using `scriptPrefix` — runs a
	 * `package.json` script by name.
	 *
	 * @remarks
	 * The command's `command` is the script name and its `args` are the script's
	 * arguments. Every launcher uses the explicit `run` form, and npm's prefix
	 * carries a trailing `--` because bare `npm run <script> --flag` silently
	 * claims `--flag` for npm itself instead of the script.
	 */
	applyScript(command: ChildProcess.StandardCommand): ChildProcess.Command {
		return this.withPrefix(command, this.scriptPrefix);
	}

	/**
	 * Core's `prefix` and `setCwd` both return NEW commands, so the caller's
	 * value is never mutated.
	 */
	private withPrefix(command: ChildProcess.StandardCommand, prefix: ReadonlyArray<string>): ChildProcess.Command {
		const [head, ...rest] = prefix;
		const prefixed = head === undefined ? command : ChildProcess.prefix(command, head, rest);
		return this.directory === undefined ? prefixed : ChildProcess.setCwd(prefixed, this.directory);
	}
}

/**
 * The project-local execution context could not be determined.
 *
 * @remarks
 * A *mechanism* failure — an unreadable manifest, a detection error. "There is
 * no project-local way to run tools here" is `Option.none()`, never this error:
 * the same `None`-is-success convention `@effected/npm`'s resolver contracts
 * use, so an implementation never has to decide whether absence is exceptional.
 *
 * @public
 */
export class LocalExecError extends Schema.TaggedError<LocalExecError>()("LocalExecError", {
	/** The directory whose context could not be determined, when one is known. */
	directory: Schema.optionalKey(Schema.String),
	/** The underlying failure. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return this.directory === undefined
			? "Could not determine the project-local execution context"
			: `Could not determine the project-local execution context for ${this.directory}`;
	}
}

/**
 * The {@link LocalExec} service shape.
 *
 * @remarks
 * Exported so a consumer can type a bespoke implementation against the contract
 * without naming the service class.
 *
 * @public
 */
export interface LocalExecShape {
	/**
	 * The project-local execution context, or `Option.none()` when there is no
	 * project-local way to run tools here.
	 *
	 * @remarks
	 * A value that *is* an `Effect`, because yielding is the natural verb —
	 * core writes `ChildProcessHandle.exitCode` the same way.
	 */
	readonly context: Effect.Effect<Option.Option<ExecContext>, LocalExecError>;
}

/**
 * Contract: how to run a project-local binary in this project.
 *
 * @remarks
 * **This is an inverted contract.** Tool discovery needs package-manager
 * detection and workspace-root resolution, both of which live in the
 * integrated-tier `@effected/workspaces`. Depending on it directly would make
 * this package integrated too, pulling its transitive dependencies up a tier
 * with it. So this package declares the narrow contract and
 * `@effected/workspaces` ships the layer that implements it, the same shape as
 * `@effected/npm`'s `CatalogResolver`, which workspaces also implements.
 *
 * A consumer with no monorepo never needs that implementation:
 * {@link LocalExec.layerNone} (global-only) and {@link LocalExec.layerFor}
 * (a known package manager) are one-liners.
 *
 * @public
 */
export class LocalExec extends Context.Service<LocalExec, LocalExecShape>()("@effected/commands/LocalExec") {
	/** The exec, dlx and script-runner argv prefixes for a launcher — the single home of that knowledge. */
	static readonly prefixes = (launcher: Launcher): LauncherPrefixes => PREFIXES[launcher];

	/**
	 * The argv prefix that runs a `package.json` script for `launcher`.
	 *
	 * @remarks
	 * A projection of {@link LocalExec.prefixes} for the caller that only runs
	 * scripts. Every launcher uses the explicit `run` form —
	 * `["npm", "run", "--"]`, `["pnpm", "run"]` and
	 * `["bun", "run"]` — and npm's carries a trailing `--` because bare
	 * `npm run <script> --flag` silently claims `--flag` for npm itself; the
	 * other two forward post-script arguments without it.
	 */
	static readonly scriptPrefix = (launcher: Launcher): ReadonlyArray<string> => PREFIXES[launcher].scriptPrefix;

	/**
	 * A ready core `Command` that runs `binary` with `args` through
	 * `launcher`'s project-local prefix — the build direction of
	 * {@link LocalExec.parse}.
	 *
	 * @remarks
	 * Saves every caller the split of {@link LocalExec.prefixes}' array into an
	 * executable and the rest. `options.kind` picks the prefix: `"exec"` (the
	 * default) runs a project-local binary, `"dlx"` fetches and runs a package
	 * binary, and `"script"` runs a `package.json` script named `binary`.
	 * `options.cwd` is where the launcher runs, which decides whose
	 * `node_modules` it resolves; omitted, the command carries no cwd and runs
	 * in the caller's own.
	 *
	 * Uses the canonical prefix table only, never an alias. A `binary` that is
	 * empty or starts with `-` would put a flag where the binary belongs, so it
	 * throws: the name is wiring, not runtime input.
	 *
	 * @example
	 * ```ts
	 * import { LocalExec, Run } from "@effected/commands";
	 *
	 * const command = LocalExec.command("pnpm", "biome", ["check", "."], { cwd: "/repo" });
	 * // pnpm exec biome check . (in /repo)
	 * const output = Run.text(command);
	 * ```
	 */
	static readonly command = (
		launcher: Launcher,
		binary: string,
		args: ReadonlyArray<string> = [],
		options?: { readonly kind?: ExecKind | undefined; readonly cwd?: string | undefined },
	): ChildProcess.StandardCommand => {
		if (binary === "" || binary.startsWith("-")) {
			throw new Error(
				`LocalExec.command: binary must be non-empty and not start with "-", received ${JSON.stringify(binary)}`,
			);
		}
		const [executable = launcher, ...prefixArgs] = PREFIXES[launcher][KIND_FIELD[options?.kind ?? "exec"]];
		return ChildProcess.make(
			executable,
			[...prefixArgs, binary, ...args],
			options?.cwd === undefined ? undefined : { cwd: options.cwd },
		);
	};

	/**
	 * Splits `argv` back into launcher, prefix kind, binary and arguments — the
	 * inverse of {@link LocalExec.prefixes}.
	 *
	 * @remarks
	 * Pure. Recognizes every prefix `prefixes` emits, so
	 * `parse([...prefixes(l).prefix, bin, ...rest])` answers exactly
	 * `{ launcher: l, kind: "exec", binary: bin, rest }` (and likewise for
	 * `dlxPrefix` and `scriptPrefix`), plus the real alternative spellings of
	 * the same launches: `npm exec` (with or without `--`), `npm x`,
	 * `npx -y` / `--yes`, `npx --no` and `npx --no-install`, `npm run` without
	 * `--`, `npm run-script`, `pnpx` and
	 * `bunx` (with or without `--no-install`). The longest matching prefix
	 * wins.
	 *
	 * The binary must be non-empty and must not begin with `-` — the rule
	 * `ToolRefusedError` applies — so a prefix followed by a flag is not
	 * an invocation. Implicit forms (`pnpm vitest`, `bun vitest`) are
	 * `Option.none()`: without the manifest they cannot be told apart from a
	 * script. A shell command line must be split into argv by the caller; no
	 * prefix contains quoting, so a whitespace split suffices for the prefix
	 * itself.
	 *
	 * @example
	 * ```ts
	 * LocalExec.parse(["bun", "x", "--no-install", "vitest", "run"]);
	 * // Option.some({ launcher: "bun", kind: "exec", binary: "vitest", rest: ["run"] })
	 * ```
	 */
	static readonly parse = (argv: ReadonlyArray<string>): Option.Option<ParsedInvocation> => {
		for (const { launcher, kind, tokens } of PARSE_TABLE) {
			if (argv.length <= tokens.length || !tokens.every((token, index) => argv[index] === token)) continue;
			const binary = argv[tokens.length];
			if (binary === undefined || binary === "" || binary.startsWith("-")) continue;
			return Option.some({ launcher, kind, binary, rest: argv.slice(tokens.length + 1) });
		}
		return Option.none();
	};

	/**
	 * No project-local execution context: every tool resolves globally.
	 *
	 * @remarks
	 * The right wiring for a GitHub Action or any single-package checkout, and
	 * the reason such a consumer never installs `@effected/workspaces`.
	 */
	static readonly layerNone: Layer.Layer<LocalExec> = Layer.succeed(this, {
		context: Eff.succeed(Option.none()),
	});

	/**
	 * The execution context for a known package manager, from the static prefix
	 * table — no layer, no Effect.
	 *
	 * @remarks
	 * The plain-value form of {@link LocalExec.layerFor}, for a caller that
	 * holds a launcher name and needs the context itself: a sync facade, or code
	 * that reads `context.prefix` to build a command string for another tool to
	 * run. `directory`, when given, is where the prefix must run.
	 *
	 * @example
	 * ```ts
	 * const context = LocalExec.contextFor("pnpm", { directory: "/repo" });
	 * context.prefix; // ["pnpm", "exec"]
	 * ```
	 */
	static readonly contextFor = (
		launcher: Launcher,
		options?: { readonly directory?: string | undefined },
	): ExecContext => {
		const { prefix, dlxPrefix, scriptPrefix } = PREFIXES[launcher];
		return ExecContext.make({
			label: launcher,
			prefix,
			dlxPrefix,
			scriptPrefix,
			...(options?.directory === undefined ? {} : { directory: options.directory }),
		});
	};

	/** A context for a known package manager, from the static prefix table. */
	static readonly layerFor = (
		launcher: Launcher,
		options?: { readonly directory?: string | undefined },
	): Layer.Layer<LocalExec> => LocalExec.layerContext(LocalExec.contextFor(launcher, options));

	/** A caller-supplied context, answered verbatim. */
	static readonly layerContext = (context: ExecContext): Layer.Layer<LocalExec> =>
		Layer.succeed(LocalExec, { context: Eff.succeed(Option.some(context)) });

	/**
	 * An in-memory test double.
	 *
	 * @remarks
	 * Unlike most `makeTest` doubles in the kit, the unstubbed default here is
	 * **honest rather than loud**: `Option.none()` is a real, correct answer
	 * ("no project-local context"), so a test that does not care about local
	 * resolution gets the global-only behavior instead of a defect.
	 */
	static readonly makeTest = (overrides: Partial<LocalExecShape> = {}): LocalExecShape => ({
		context: Eff.succeed(Option.none()),
		...overrides,
	});

	/**
	 * {@link LocalExec.makeTest} behind `Layer.succeed`.
	 *
	 * @remarks
	 * A parameterized layer factory mints a fresh reference per call and layers
	 * memoize by reference — bind the result to a `const` rather than calling it
	 * at each composition site.
	 */
	static readonly layerTest = (overrides: Partial<LocalExecShape> = {}): Layer.Layer<LocalExec> =>
		Layer.succeed(LocalExec, LocalExec.makeTest(overrides));
}
