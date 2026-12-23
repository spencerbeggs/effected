/**
 * The environment additions {@link ChildEnv.prependPath} builds: exactly one
 * entry, keyed by the spelling of `PATH` the base environment already uses.
 *
 * @public
 */
export interface PathPrependEnv {
	/** The additions to hand a child, ready to merge over the parent's block. */
	readonly env: Readonly<Record<string, string>>;
	/**
	 * Always `true`, and part of the answer on purpose: `env` **without**
	 * `extendEnv: true` silently replaces the child's entire environment with
	 * this one entry. See {@link ChildEnv.prependPath}.
	 */
	readonly extendEnv: true;
}

/**
 * What {@link ChildEnv.prependPath} derives the additions from.
 *
 * @public
 */
export interface PathPrependOptions {
	/**
	 * The environment the child will inherit — on a runner, `process.env`.
	 *
	 * @remarks
	 * Explicit rather than defaulted, per the package rule stated on
	 * {@link ChildEnv} — which is also what makes the Windows casing branch
	 * exercisable from a test on any host.
	 */
	readonly base: Readonly<Record<string, string | undefined>>;
	/**
	 * The platform the child runs on, `process.platform`-shaped. Decides the
	 * `PATH` entry delimiter: `;` on `win32`, `:` everywhere else.
	 */
	readonly platform: string;
}

/**
 * The variables {@link ChildEnv.withhold} leaves out of a child's environment.
 *
 * @public
 */
export interface WithheldVariables {
	/** Variable names to leave out, each matched whole. */
	readonly names?: ReadonlyArray<string>;
	/**
	 * Name prefixes to leave out: every variable whose name starts with one.
	 * An empty prefix matches every name.
	 */
	readonly prefixes?: ReadonlyArray<string>;
}

/**
 * What {@link ChildEnv.withhold} leaves out, and the platform that decides how
 * a name is compared.
 *
 * @public
 */
export interface WithholdOptions extends WithheldVariables {
	/**
	 * The platform the child runs on, `process.platform`-shaped.
	 *
	 * @remarks
	 * On `win32` names and prefixes match whatever their casing, because the
	 * environment block there is case-insensitive: a child asking for
	 * `NPM_TOKEN` is handed a variable spelled `npm_token`. Everywhere else a
	 * name matches exactly, so `input_file` is not an `INPUT_` variable.
	 */
	readonly platform: string;
	/**
	 * Variables to set over what is left once the withheld ones are removed.
	 *
	 * @remarks
	 * Applied in order, after the removal and after
	 * {@link WithholdOptions.prependBasePath}:
	 *
	 * - **A string value sets the variable**, replacing any kept value. It may
	 *   name a withheld variable: an entry here is the caller's explicit grant,
	 *   so it reaches the child even when `names` or `prefixes` match it.
	 * - **An `undefined` value removes the variable**, as an `undefined` entry
	 *   in the base is dropped. A name that is not present is left absent.
	 * - **On `win32` a name matches whatever its casing**, as a child's own
	 *   lookup does. The entry is written under the spelling the environment
	 *   already holds, and every other spelling of the name is dropped, so the
	 *   child never receives two variables that differ only in case: setting
	 *   `PATH` over an inherited `Path` writes `Path`. A name the environment
	 *   does not hold is written as given. Elsewhere names match exactly, so
	 *   `path` and `PATH` are two variables.
	 *
	 * `Secret.forChildEnv(...)`'s answer slots in here. To prepend to the
	 * child's `PATH`, pass {@link WithholdOptions.prependPath} rather than
	 * `ChildEnv.prependPath(...).env`.
	 */
	readonly set?: Readonly<Record<string, string | undefined>>;
	/**
	 * Directories to prepend to the child's `PATH`, in the order given.
	 *
	 * @remarks
	 * Applied last, after the removal and after `set`, to the `PATH` the child
	 * would otherwise receive, by the rules of {@link ChildEnv.prependPath}:
	 * the same delimiter for `platform`, the same spelling of the key
	 * ({@link ChildEnv.pathKeyOf} over what is left, for `platform`), and no empty trailing
	 * entry.
	 *
	 * - **A `PATH` in `set` is the value prepended to**: `set: { PATH: "/x" }`
	 *   with `prependPath: ["/t"]` gives `/t:/x`. The directories go in front
	 *   of that `PATH`; they never replace it and it never replaces them. For
	 *   a `PATH` in `set` that wins outright, leave `prependPath` out and put
	 *   the whole value in `set`.
	 * - **A `PATH` that is absent gives the directories alone**: a base with
	 *   none, a `PATH` withheld through `names` or `prefixes`, or one removed
	 *   by an `undefined` entry in `set`.
	 * - **An empty list changes nothing.**
	 *
	 * For a `PATH` in `set` that replaces the prepended one instead, pass the
	 * directories as {@link WithholdOptions.prependBasePath}.
	 */
	readonly prependPath?: ReadonlyArray<string>;
	/**
	 * Directories to prepend to the `PATH` left once the withheld variables are
	 * removed, in the order given, before `set` is applied.
	 *
	 * @remarks
	 * The same rules as {@link WithholdOptions.prependPath} (the delimiter, the
	 * spelling of the key, no empty trailing entry, an absent `PATH` giving the
	 * directories alone, an empty list changing nothing), applied at the other
	 * end of the order:
	 *
	 * 1. The removal.
	 * 2. `prependBasePath`, to the `PATH` that is left.
	 * 3. `set`, so a `PATH` in it replaces the prepended `PATH` whole, and an
	 *    `undefined` `PATH` in it removes it.
	 * 4. `prependPath`, to whatever `PATH` the first three left.
	 *
	 * For a default `PATH` that a caller's own `PATH` overrides outright:
	 * `prependBasePath: dirs` with `set: { PATH: own }` gives `own`, where
	 * `prependPath: dirs` would give `dirs` in front of `own`.
	 */
	readonly prependBasePath?: ReadonlyArray<string>;
}

/**
 * The name of one of the runner's per-step command files, as
 * {@link ChildEnv.runnerFiles} lists them.
 *
 * @public
 */
export type RunnerFileName =
	| "GITHUB_OUTPUT"
	| "GITHUB_ENV"
	| "GITHUB_PATH"
	| "GITHUB_STATE"
	| "GITHUB_STEP_SUMMARY"
	| "GITHUB_ARTIFACTS"
	| "GITHUB_ARTIFACTS_LIST";

/**
 * The environment {@link ChildEnv.withhold} builds: the whole block a child
 * receives, paired with the `extendEnv: false` that keeps the parent's own
 * block out of it.
 *
 * @public
 */
export interface WithheldEnv {
	/** The child's complete environment. */
	readonly env: Readonly<Record<string, string>>;
	/**
	 * Always `false`, and part of the answer on purpose: with `extendEnv: true`
	 * the spawner merges the parent's block back in, and every withheld
	 * variable returns with it.
	 */
	readonly extendEnv: false;
}

/**
 * Child-process environment construction: prepending directories to `PATH`
 * without falling into three cross-platform traps, and building an
 * environment that leaves some of the parent's variables out.
 *
 * @remarks
 * Spawning a child with directories prepended to `PATH` is one tiny concern
 * with three sharp edges, and every one of them fails silently or only on
 * Windows:
 *
 * 1. **`env` without `extendEnv: true` strips the child's environment.**
 *    Core's `ChildProcess.CommandOptions.env` *replaces* the block unless
 *    `extendEnv` says to merge, so a bare `{ env }` costs the child everything
 *    — including the very `PATH` being extended.
 * 2. **Windows spells it `Path`, and casing decides who wins.** The
 *    environment block is case-insensitive on win32, and Node de-duplicates a
 *    merged block by keeping the **lexicographically first** spelling — an
 *    undocumented internal that happens to favour `PATH` over an inherited
 *    `Path`, and that nothing obliges Node to keep. Writing through the
 *    inherited key's own casing means never depending on it.
 * 3. **`.cmd` shims need a shell since CVE-2024-27980.** See
 *    {@link ChildEnv.needsShell}.
 *
 * The first two live in {@link ChildEnv.prependPath}; the third is a separate
 * predicate because it belongs on the spawn call, not in the environment.
 *
 * This class is total and pure — no service, no `R`, nothing read from the
 * ambient process — the same species as `Secret`'s statics, one concern per
 * member.
 *
 * **The package rule, stated once: ambient process state is never read behind
 * a caller's back.** `process.env`, `process.arch` and `process.platform` are
 * read by `ActionEnvironment` (once, at layer construction) and otherwise
 * taken as an argument — which is what makes every platform branch
 * exercisable from a test on any host. The sanctioned exceptions are
 * *defaults a caller can override by passing the value*: `ActionInput.provider`'s
 * `env = process.env` and `DetachedProcess.spawn`'s `base`.
 *
 * @public
 */
export class ChildEnv {
	private constructor() {}

	/**
	 * The key a child on `platform` reads its `PATH` from, spelled as `base`
	 * spells it: `Path` on a typical Windows block, and `PATH` everywhere else.
	 *
	 * @remarks
	 * On `win32` the lookup is case-insensitive, because the environment block
	 * there is, and the answer is the first key in `base` that matches in any
	 * casing, preserving that casing because it is the spelling a merged block
	 * must write through (trap 2 above). A `win32` base with no such key
	 * answers `PATH`.
	 *
	 * Everywhere else the answer is always `PATH`: a POSIX child reads only the
	 * exact name, so a `Path` or `path` in `base` is a different variable and is
	 * never the one written to.
	 */
	static pathKeyOf(base: Readonly<Record<string, string | undefined>>, platform: string): string {
		if (platform !== "win32") return "PATH";
		return Object.keys(base).find((key) => key.toUpperCase() === "PATH") ?? "PATH";
	}

	/**
	 * The environment additions that prepend `dirs` to the child's `PATH`,
	 * paired with the `extendEnv: true` that keeps them a *prepend*.
	 *
	 * @remarks
	 * `dirs` are joined ahead of the inherited value **in the order given** —
	 * order is the caller's policy, because the first directory wins any name
	 * collision (a package manager's shim directory leads so it beats a runtime
	 * of the same name). The entry is written under the key
	 * {@link ChildEnv.pathKeyOf} answers for `platform`: on `win32` the base's
	 * own spelling, so a Windows child never receives `PATH` beside its
	 * inherited `Path`, and elsewhere exactly `PATH`, prepending to the base's
	 * `PATH` and never to a `Path` a POSIX child does not read. An absent or empty inherited value
	 * appends nothing — deliberately not an empty trailing entry, which both
	 * platforms historically read as "the current directory".
	 *
	 * Two consumers, two compositions, and the difference is exactly trap 1:
	 *
	 * - A spawner call takes the **whole pair** — spread it into the command
	 *   options, as in the example below, so the `extendEnv: true` that makes
	 *   `env` a merge rather than a replacement cannot be forgotten.
	 * - An API that already merges additions over the parent itself —
	 *   `DetachedProcess.spawn`, whose `env` is documented as merged — takes
	 *   `.env` alone; `extendEnv` would be meaningless there.
	 *
	 * On a runner, pass `{ base: process.env, platform: process.platform }`.
	 *
	 * **`.env` is the `PATH` entry alone, never a whole environment.** Do not
	 * pass it to {@link ChildEnv.withhold} as the base: the child would receive
	 * an environment of one variable. To withhold and prepend in one call, give
	 * `withhold` the directories as {@link WithholdOptions.prependPath}.
	 *
	 * @example
	 * ```ts
	 * import { ChildEnv } from "@effected/github-actions";
	 * import { ChildProcess } from "effect/process";
	 *
	 * const command = ChildProcess.make("pnpm", ["install"], {
	 *   ...ChildEnv.prependPath(["/opt/hostedtoolcache/pnpm/10.13.1/x64/bin"], {
	 *     base: process.env,
	 *     platform: process.platform,
	 *   }),
	 *   ...(ChildEnv.needsShell(process.platform) ? { shell: true } : {}),
	 * });
	 * ```
	 */
	static prependPath(dirs: readonly [string, ...ReadonlyArray<string>], options: PathPrependOptions): PathPrependEnv {
		const delimiter = options.platform === "win32" ? ";" : ":";
		const key = ChildEnv.pathKeyOf(options.base, options.platform);
		const inherited = options.base[key];
		const entries = inherited === undefined || inherited === "" ? dirs : [...dirs, inherited];
		return { env: { [key]: entries.join(delimiter) }, extendEnv: true };
	}

	/**
	 * Whether a bare-name command must be launched through a shell on this
	 * platform.
	 *
	 * @remarks
	 * On Windows every npm-installed tool on `PATH` is a `.cmd` batch shim, not
	 * an executable: `CreateProcess` cannot run one, and since CVE-2024-27980
	 * Node refuses to hand `.cmd`/`.bat` files to it at all unless a shell is
	 * asked for — so the spawn fails at launch, before the tool ever runs.
	 * Under `shell: true`, `cmd.exe` resolves the bare name off the **child's**
	 * `PATH` — the one {@link ChildEnv.prependPath} builds — through `PATHEXT`,
	 * where `.EXE` precedes `.CMD`, so a real binary of the same name is still
	 * found first and the prepends keep working exactly as they do without a
	 * shell.
	 *
	 * POSIX answers `false`: the direct spawn already works, and a shell would
	 * only add a quoting hazard between the caller and the exit code. Note the
	 * hazard `true` carries: under a shell Node concatenates the command line
	 * rather than passing an argv, so arguments must be static literals, never
	 * derived from input.
	 */
	static needsShell(platform: string): boolean {
		return platform === "win32";
	}

	/**
	 * The variables the runner sets for an action's own use, which a command
	 * the action spawns has no claim to.
	 *
	 * @remarks
	 * The names are the job's service credentials and the endpoints they open:
	 * `ACTIONS_RUNTIME_TOKEN` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN` carry the
	 * job's access token (the second mints OIDC tokens in the workflow's name),
	 * and `ACTIONS_RUNTIME_URL`, `ACTIONS_CACHE_URL`, `ACTIONS_RESULTS_URL` and
	 * `ACTIONS_ID_TOKEN_REQUEST_URL` are where those tokens are spent. The
	 * prefixes are `INPUT_`, every input the runner published including ones
	 * the action never declared, and `STATE_`, what the action saved for its
	 * own later phases; either may hold a secret.
	 *
	 * It lists what the runner sets, not what a workflow adds: a secret a
	 * workflow passes through `env:` (a `GITHUB_TOKEN`, an `NPM_TOKEN`) is that
	 * workflow's own grant. Withhold one by adding its name.
	 *
	 * Withheld alone it leaves `GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`,
	 * `GITHUB_STATE` and `GITHUB_STEP_SUMMARY` writable, the step's command
	 * files in {@link ChildEnv.runnerFiles}: for a child that must not speak for
	 * the step at all, withhold {@link ChildEnv.actionAndStepPrivate} instead.
	 *
	 * @example
	 * ```ts
	 * import { ChildEnv } from "@effected/github-actions";
	 *
	 * const withheld = {
	 *   names: [...ChildEnv.actionPrivate.names, "NPM_TOKEN"],
	 *   prefixes: ChildEnv.actionPrivate.prefixes,
	 * };
	 * ```
	 */
	static readonly actionPrivate: Required<WithheldVariables> = {
		names: [
			"ACTIONS_RUNTIME_TOKEN",
			"ACTIONS_RUNTIME_URL",
			"ACTIONS_CACHE_URL",
			"ACTIONS_RESULTS_URL",
			"ACTIONS_ID_TOKEN_REQUEST_TOKEN",
			"ACTIONS_ID_TOKEN_REQUEST_URL",
		],
		prefixes: ["INPUT_", "STATE_"],
	};

	/**
	 * The variables naming the runner's per-step command files: a process that
	 * holds one can write into the step's outputs, environment, `PATH`, saved
	 * state, job summary or declared artifacts.
	 *
	 * @remarks
	 * The runner creates one file per command before each step and reads it back
	 * after the step: `GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`,
	 * `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`, `GITHUB_ARTIFACTS` (attestation
	 * subjects, honoured when the runner's artifacts-file feature is on) and
	 * `GITHUB_ARTIFACTS_LIST` (a read-only view of the subjects declared so
	 * far).
	 *
	 * Not part of {@link ChildEnv.actionPrivate}, because a child is often meant
	 * to write them: a tool that sets its own outputs, or a script that appends
	 * to the job summary, needs the variable. Withhold them from a child that
	 * has no business in the step's outputs, or replace them with files the
	 * action reads itself through `set`.
	 *
	 * @example
	 * ```ts
	 * import { ChildEnv } from "@effected/github-actions";
	 *
	 * const options = {
	 *   names: [...ChildEnv.actionPrivate.names, ...ChildEnv.runnerFiles],
	 *   prefixes: ChildEnv.actionPrivate.prefixes,
	 *   platform: process.platform,
	 * };
	 * ```
	 */
	static readonly runnerFiles: ReadonlyArray<string> = [
		"GITHUB_OUTPUT",
		"GITHUB_ENV",
		"GITHUB_PATH",
		"GITHUB_STATE",
		"GITHUB_STEP_SUMMARY",
		"GITHUB_ARTIFACTS",
		"GITHUB_ARTIFACTS_LIST",
	] satisfies ReadonlyArray<RunnerFileName>;

	/**
	 * {@link ChildEnv.actionPrivate} and {@link ChildEnv.runnerFiles} as one
	 * withheld set: the preset for a child that must not speak for the step at
	 * all, such as a just-downloaded binary asked for its version.
	 *
	 * @remarks
	 * The names are `actionPrivate`'s followed by `runnerFiles`, and the
	 * prefixes are `actionPrivate`'s. A child given the result holds neither the
	 * action's service credentials nor a path to the step's outputs, environment,
	 * `PATH`, saved state, job summary or declared artifacts. Workflow-granted
	 * secrets are still the caller's to add, as on `actionPrivate`.
	 *
	 * The programs this package starts for its own work (`tar`, `zip`, `unzip`,
	 * `pwsh`, `icacls` and the `npm --version` probe) run without this set. The
	 * `git` that `Checkout` starts is the exception: it gets the whole environment.
	 *
	 * @example
	 * ```ts
	 * import { ChildEnv } from "@effected/github-actions";
	 *
	 * const child = ChildEnv.withhold(process.env, {
	 *   ...ChildEnv.actionAndStepPrivate,
	 *   platform: process.platform,
	 * });
	 * ```
	 */
	static readonly actionAndStepPrivate: Required<WithheldVariables> = {
		names: [...ChildEnv.actionPrivate.names, ...ChildEnv.runnerFiles],
		prefixes: ChildEnv.actionPrivate.prefixes,
	};

	/**
	 * A child's whole environment: `base` without the withheld variables,
	 * paired with the `extendEnv: false` that keeps them out.
	 *
	 * @remarks
	 * Building by removal is the only way to unset a variable for a child.
	 * Overriding it to `""` under `extendEnv: true` blanks it, and a command
	 * that asks whether the name is set (`[ -v NAME ]`, `"NAME" in os.environ`)
	 * still finds it; nor can an override reach a name the caller does not know
	 * in advance, such as an undeclared `INPUT_` variable.
	 *
	 * Every other variable is carried verbatim under its own spelling, an empty
	 * value included. An entry whose value is `undefined` is dropped. In an
	 * action, `base` is `ActionEnvironment`'s `all` and the withheld set starts
	 * from {@link ChildEnv.actionPrivate}. `actionPrivate` alone leaves
	 * `GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE` and
	 * `GITHUB_STEP_SUMMARY` writable; {@link ChildEnv.actionAndStepPrivate}
	 * withholds those too.
	 *
	 * To add variables to the child's environment, pass them as `set` rather
	 * than merging over `env` afterwards: the answer stays one pair, with no
	 * hand-built `{ env, extendEnv }` to drop the flag from. `set` is applied
	 * after the removal, so it can re-grant a withheld name, and an `undefined`
	 * entry in it removes a variable; see {@link WithholdOptions.set}. To
	 * prepend to the child's `PATH` as well, pass the directories as
	 * {@link WithholdOptions.prependPath}:
	 * `ChildEnv.withhold(base, { ...ChildEnv.actionPrivate, platform, prependPath: dirs })`.
	 * The order is the removal, {@link WithholdOptions.prependBasePath}, `set`,
	 * then `prependPath`: a `PATH` in `set` replaces a `prependBasePath` prepend
	 * and is prepended to by `prependPath`.
	 *
	 * The answer is complete, so spread the whole pair into the command
	 * options.
	 *
	 * @example
	 * ```ts
	 * import { ActionEnvironment, ChildEnv } from "@effected/github-actions";
	 * import { Effect } from "effect";
	 * import { ChildProcess } from "effect/process";
	 *
	 * const command = Effect.gen(function* () {
	 *   const environment = yield* ActionEnvironment;
	 *   const child = ChildEnv.withhold(yield* environment.all, {
	 *     ...ChildEnv.actionPrivate,
	 *     platform: process.platform,
	 *   });
	 *   return ChildProcess.make("npm", ["test"], child);
	 * });
	 * ```
	 */
	static withhold(base: Readonly<Record<string, string | undefined>>, options: WithholdOptions): WithheldEnv {
		const fold = (name: string): string => (options.platform === "win32" ? name.toUpperCase() : name);
		const names = new Set((options.names ?? []).map(fold));
		const prefixes = (options.prefixes ?? []).map(fold);
		let kept: Array<[string, string]> = [];
		for (const [key, value] of Object.entries(base)) {
			if (value === undefined) continue;
			const name = fold(key);
			if (names.has(name) || prefixes.some((prefix) => name.startsWith(prefix))) continue;
			kept.push([key, value]);
		}
		const put = (key: string, value: string | undefined): void => {
			const name = fold(key);
			const first = kept.findIndex(([held]) => fold(held) === name);
			const spelling = kept[first]?.[0] ?? key;
			// Every spelling of the name goes, so no two case-colliding keys reach
			// a win32 child; the value returns under the spelling already held, in
			// its place.
			kept = kept.filter(([held]) => fold(held) !== name);
			if (value !== undefined) kept.splice(first === -1 ? kept.length : first, 0, [spelling, value]);
		};
		const prepend = (directories: ReadonlyArray<string> | undefined): void => {
			const [dir, ...dirs] = directories ?? [];
			if (dir === undefined) return;
			const prepended = ChildEnv.prependPath([dir, ...dirs], {
				base: Object.fromEntries(kept),
				platform: options.platform,
			});
			for (const [key, value] of Object.entries(prepended.env)) put(key, value);
		};
		prepend(options.prependBasePath);
		for (const [key, value] of Object.entries(options.set ?? {})) put(key, value);
		prepend(options.prependPath);
		// `Object.fromEntries` defines each entry as an own property, so a
		// variable named `__proto__` is carried rather than assigned to the
		// prototype and lost.
		return { env: Object.fromEntries(kept), extendEnv: false };
	}
}
