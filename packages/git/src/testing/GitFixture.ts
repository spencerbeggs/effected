// The recorder's signatures name `Git` and `GitShape` through the package's own name, so this entry's declarations
// refer to the root's types instead of carrying a copy (`dtsExternals` in effected.toml); the runtime `Git` is local.
import type { Git as GitService, GitShape } from "@effected/git";
import type { PlatformError, Scope } from "effect";
import { Effect, FileSystem, Layer, Path, Predicate, Schema, Semaphore } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Git } from "../Git.js";
import { REPOSITORY_ENV_VARS } from "../internal/repositoryEnv.js";
import type { Collected } from "../internal/run.js";
import { runCollected } from "../internal/run.js";

/**
 * The config every fixture git process runs with, spelled as `GIT_CONFIG_COUNT` entries so it also reaches the
 * processes git spawns itself (a submodule add's internal clone among them).
 */
const FIXTURE_CONFIG: ReadonlyArray<readonly [string, string]> = [
	["protocol.file.allow", "always"],
	["commit.gpgsign", "false"],
	["tag.gpgsign", "false"],
	["init.defaultBranch", "main"],
	["advice.detachedHead", "false"],
	["core.excludesFile", "/dev/null"],
	["core.attributesFile", "/dev/null"],
];

const PROXY_VARS: ReadonlyArray<string> = [
	"http_proxy",
	"https_proxy",
	"all_proxy",
	"HTTP_PROXY",
	"HTTPS_PROXY",
	"ALL_PROXY",
];

const FIXTURE_ENV: Readonly<Record<string, string>> = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_TERMINAL_PROMPT: "0",
	LC_ALL: "C",
	GIT_AUTHOR_NAME: "Effected Fixture",
	GIT_AUTHOR_EMAIL: "fixture@example.com",
	GIT_AUTHOR_DATE: "@978307200 +0000",
	GIT_COMMITTER_NAME: "Effected Fixture",
	GIT_COMMITTER_EMAIL: "fixture@example.com",
	GIT_COMMITTER_DATE: "@978307200 +0000",
	// ssh must read neither the host's ~/.ssh/config nor its known_hosts, and must never prompt.
	GIT_SSH_COMMAND:
		"ssh -F /dev/null -o BatchMode=yes -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=5",
	// An empty proxy variable is no proxy to curl; NO_PROXY="*" closes the rest.
	...Object.fromEntries(PROXY_VARS.map((name) => [name, ""])),
	NO_PROXY: "*",
	no_proxy: "*",
	GIT_CONFIG_COUNT: String(FIXTURE_CONFIG.length),
	...Object.fromEntries(
		FIXTURE_CONFIG.flatMap(([key, value], index) => [
			[`GIT_CONFIG_KEY_${index}`, key],
			[`GIT_CONFIG_VALUE_${index}`, value],
		]),
	),
};

/**
 * Host variables the fixture's own spawns remove from the inherited environment: git's repository variables (a
 * hook's `GIT_DIR` would otherwise redirect every command) and the ones that pick another ssh, transport allow-list,
 * editor or template directory. The keys {@link FIXTURE_ENV} sets itself are kept.
 */
const HOST_VARS: ReadonlyArray<string> = [
	...REPOSITORY_ENV_VARS,
	"GIT_SSH",
	"GIT_SSH_VARIANT",
	"GIT_PROXY_COMMAND",
	"GIT_ALLOW_PROTOCOL",
	"GIT_EDITOR",
	"GIT_SEQUENCE_EDITOR",
	"GIT_PAGER",
	"GIT_TEMPLATE_DIR",
	"GIT_EXEC_PATH",
].filter((name) => !(name in FIXTURE_ENV));

const SPAWN_ENV: Record<string, string | undefined> = {
	...Object.fromEntries(HOST_VARS.map((name) => [name, undefined])),
	...FIXTURE_ENV,
};

const FIXTURE_RUN_OPTIONS: {
	readonly env: Readonly<Record<string, string>>;
	readonly unset: ReadonlyArray<string>;
} = { env: FIXTURE_ENV, unset: REPOSITORY_ENV_VARS.filter((name) => !(name in FIXTURE_ENV)) };

/**
 * Any `cause` as text, never throwing: an `Error`'s (or any object's) string `message`, a string itself, else
 * `String(cause)`, else its JSON, else its `Object.prototype.toString` tag. `String` alone throws "Cannot convert
 * object to primitive value" for an object with no usable `toString`, a Schema issue among them.
 */
const describeCause = (cause: unknown): string => {
	if (typeof cause === "string") return cause;
	if (Predicate.hasProperty(cause, "message") && typeof cause.message === "string") return cause.message;
	try {
		return String(cause);
	} catch {
		try {
			return JSON.stringify(cause) ?? Object.prototype.toString.call(cause);
		} catch {
			return Object.prototype.toString.call(cause);
		}
	}
};

/**
 * A fixture git process or filesystem step failed.
 *
 * @remarks
 * `code` says which: `"git-failed"` (git exited non-zero, with `exitCode` and `stderr`), `"io-failed"` (a spawn or
 * filesystem call failed, the `PlatformError` in `cause`), `"empty-commit"` (a `LocalRemote` push whose files
 * change nothing, which would otherwise commit nothing and report the old tip as new), or `"trace-unreadable"` (a
 * line of the trace `GitFixture.recordSpawns` read is not a trace2 event, the decode failure in `cause`; a git killed
 * mid-write leaves one). Setup failing typed rather than as a defect lets a test assert on a refused push; a test
 * that only builds fixtures can treat it as fatal.
 *
 * @public
 */
export class GitFixtureError extends Schema.TaggedError<GitFixtureError>()("GitFixtureError", {
	code: Schema.Literals(["git-failed", "io-failed", "empty-commit", "trace-unreadable"]),
	/** The directory the step ran in. */
	cwd: Schema.String,
	/** The git argv (without `git`), or the filesystem operation and its path for `"io-failed"`. */
	args: Schema.Array(Schema.String),
	exitCode: Schema.optionalKey(Schema.Number),
	stderr: Schema.optionalKey(Schema.String),
	cause: Schema.optionalKey(Schema.Defect()),
	/** The branch a `LocalRemote` push targeted; set for `"empty-commit"`. */
	branch: Schema.optionalKey(Schema.String),
}) {
	override get message(): string {
		const step = `${this.args.join(" ")} (in ${this.cwd})`;
		return this.code === "empty-commit"
			? `git fixture: ${step} would commit nothing${this.branch === undefined ? "" : ` on branch ${this.branch}`}`
			: this.code === "git-failed"
				? `git fixture: git ${step} exited ${String(this.exitCode)}: ${(this.stderr ?? "").trim()}`
				: this.code === "trace-unreadable"
					? `git fixture: a trace2 line is not an event (${step}): ${describeCause(this.cause)}`
					: `git fixture: ${step} failed: ${describeCause(this.cause)}`;
	}
}

/**
 * Options for `LocalRemote.push`.
 *
 * @public
 */
export interface LocalRemotePushOptions {
	/** The branch to commit to; created from `main` when it does not exist yet. Default `"main"`. */
	readonly branch?: string;
	/** Paths, relative to the repository root, to delete in the same commit. A missing path is ignored. */
	readonly remove?: ReadonlyArray<string>;
}

/**
 * Options for `GitFixture.makeRemote`.
 *
 * @public
 */
export interface MakeRemoteOptions {
	/**
	 * The repository's name: the bare repository is `<dir>/<name>.git` and its seed work tree `<dir>/<name>-seed`, so
	 * several remotes can share one directory. Default `"remote"`.
	 */
	readonly name?: string;
}

/**
 * A bare repository reached by a `file://` URL, plus the means to add commits to it, made by
 * `GitFixture.makeRemote`.
 *
 * @public
 */
export interface LocalRemote {
	/** The `file://` URL of the bare repository. */
	readonly url: string;
	/** The bare repository's absolute path. */
	readonly path: string;
	/** The commit the remote was seeded with, on `main`. */
	readonly seedHead: string;
	/** The current tip of `branch` (default `"main"`) in the bare repository. */
	readonly head: (branch?: string) => Effect.Effect<string, GitFixtureError>;
	/**
	 * Writes `files` (and deletes `options.remove`), commits them with `message` on `options.branch`, pushes the
	 * branch, and returns the new commit's SHA. Fails `GitFixtureError` with code `"empty-commit"` when the commit would
	 * change nothing. Concurrent pushes to one remote run one at a time.
	 */
	readonly push: (
		files: Readonly<Record<string, string | Uint8Array>>,
		message: string,
		options?: LocalRemotePushOptions,
	) => Effect.Effect<string, GitFixtureError>;
}

/**
 * One `Git` member call a `GitRecorder` recorded: the member's name and the arguments it was called with.
 *
 * @public
 */
export interface GitCall {
	/** The `GitShape` member called, such as `"sparseCheckoutSet"`. */
	readonly member: keyof GitShape;
	/** The arguments, as passed. */
	readonly args: ReadonlyArray<unknown>;
}

/**
 * A call trace over a `Git` service, built by `GitFixture.recorder`: every member wrapped so that each call appends
 * one `GitCall` when its effect runs, then runs the member it wraps.
 *
 * @remarks
 * A call is recorded when its effect RUNS, not when the member is called: an effect built and never run (an
 * unchosen branch, a `catchTag` fallback that did not fire) leaves no trace, so "was not called" means "did not run".
 *
 * Provide `layer` at the OUTERMOST point, beside or over the `Git` layer the program uses, never by a nested
 * `Effect.provide` inside code that already has `Git`: layers memoize, so a nested provide of a layer that depends
 * on `Git` (the code under test's own service layer, say) reuses the outer, already-built instance, which captured
 * the unwrapped `Git`, and the recorder stays empty. okfit hit exactly that: its hand-written wrapper recorded
 * nothing, and an "X was not called" assertion passed for the wrong reason. Pair an absence assertion with a positive
 * one (`called` on a member the program must reach) so an unwired recorder fails the test.
 *
 * @public
 */
export interface GitRecorder {
	/**
	 * `inner` with every member wrapped, for a hand-built service: `Layer.succeed(Git, recorder.wrap(Git.makeTest({ ... })))`.
	 * Every function-valued member of `inner` is wrapped, so a member added to `GitShape` later is recorded too.
	 */
	readonly wrap: (inner: GitShape) => GitShape;
	/**
	 * `Git` wrapped around the `Git` it is given, recording every call: `recorder.layer.pipe(Layer.provide(Git.layer))`.
	 * A layer value bound once per recorder.
	 */
	readonly layer: Layer.Layer<GitService, never, GitService>;
	/** A copy of the calls recorded so far, oldest first. */
	readonly calls: ReadonlyArray<GitCall>;
	/** The argument lists of the recorded calls to `member`, oldest first; empty when it was not called. */
	readonly callsTo: (member: keyof GitShape) => ReadonlyArray<ReadonlyArray<unknown>>;
	/** Whether `member` was called (its effect ran) at least once. */
	readonly called: (member: keyof GitShape) => boolean;
	/** Forgets every call recorded so far. */
	readonly clear: () => void;
}

const makeRecorder = (): GitRecorder => {
	const calls: Array<GitCall> = [];
	const wrap = (inner: GitShape): GitShape => {
		// Every key of the live shape, not a hand-kept list: a member added to GitShape is wrapped without an edit here.
		const wrapped: Record<string, unknown> = {};
		for (const [member, value] of Object.entries(inner)) {
			wrapped[member] =
				typeof value === "function"
					? (...args: ReadonlyArray<unknown>) =>
							Effect.suspend(() => {
								calls.push({ member: member as keyof GitShape, args });
								return value(...args);
							})
					: value;
		}
		// Built key by key from `inner`, so it has exactly `inner`'s members with their own signatures.
		return wrapped as unknown as GitShape;
	};
	return {
		wrap,
		layer: Layer.effect(Git, Effect.map(Effect.service(Git), wrap)),
		get calls() {
			return [...calls];
		},
		callsTo: (member) => calls.filter((call) => call.member === member).map((call) => call.args),
		called: (member) => calls.some((call) => call.member === member),
		clear: () => {
			calls.length = 0;
		},
	};
};

/**
 * Replacement members for `GitFixture.faults`, keyed by `GitShape` member: each handler receives the member it
 * replaces (`original`) and the call's arguments, and returns what the member returns. Members with no handler are
 * left as they are.
 *
 * @remarks
 * A handler decides the call's whole outcome: call `original` to delegate, wrap it to delay or race it, or ignore it
 * to fail or answer without git. Its result must have the member's own type, so a fault can fail only with an error
 * the member already declares.
 *
 * @public
 */
export type GitFaultHandlers = {
	readonly [K in keyof GitShape]?: GitShape[K] extends (...args: infer A) => infer R
		? (original: GitShape[K], ...args: A) => R
		: never;
};

/**
 * A `Git` service with chosen members replaced by fault handlers, built by `GitFixture.faults`.
 *
 * @remarks
 * Provide `layer` at the OUTERMOST point, over the `Git` layer the program uses, as with `GitRecorder`: layers
 * memoize, so a nested `Effect.provide` inside code that already built a service over `Git` reuses that instance,
 * which captured the unfaulted `Git`, and the fault never fires. Pair a fault test with an assertion that the fault
 * ran (a counter in the handler, or a recorder over the faulted layer) so an unwired fault fails the test instead of
 * passing it.
 *
 * @public
 */
export interface GitFaults {
	/**
	 * `inner` with each handled member replaced, for a hand-built service:
	 * `Layer.succeed(Git, faults.wrap(Git.makeTest({ ... })))`. Every other member is `inner`'s own. Throws when a
	 * handler names a member `inner` does not have, a wiring mistake.
	 */
	readonly wrap: (inner: GitShape) => GitShape;
	/**
	 * `Git` with the faults applied to the `Git` it is given: `faults.layer.pipe(Layer.provide(Git.layer))`. A layer
	 * value bound once per `faults(...)` call.
	 */
	readonly layer: Layer.Layer<GitService, never, GitService>;
}

const makeFaults = (handlers: GitFaultHandlers): GitFaults => {
	const wrap = (inner: GitShape): GitShape => {
		const wrapped: Record<string, unknown> = { ...inner };
		// Erased to one shape: each handler is typed against its own member, which the loop cannot express.
		const entries = Object.entries(handlers) as ReadonlyArray<
			readonly [
				string,
				((original: unknown, ...args: ReadonlyArray<unknown>) => Effect.Effect<unknown, unknown, unknown>) | undefined,
			]
		>;
		for (const [member, handler] of entries) {
			if (handler === undefined) continue;
			const original: unknown = Reflect.get(inner, member);
			if (typeof original !== "function" || typeof handler !== "function") {
				throw new TypeError(`GitFixture.faults: ${member} is not a Git member, or its handler is not a function`);
			}
			// Suspended so the handler runs when the call's effect runs, as the member itself would.
			wrapped[member] = (...args: ReadonlyArray<unknown>) => Effect.suspend(() => handler(original, ...args));
		}
		// `inner`'s members, with each handled one replaced by a function of the same signature.
		return wrapped as unknown as GitShape;
	};
	return { wrap, layer: Layer.effect(Git, Effect.map(Effect.service(Git), wrap)) };
};

/**
 * Options for `GitFixture.recordSpawns`.
 *
 * @public
 */
export interface RecordSpawnsOptions {
	/**
	 * Config keys to record for each spawn, as git's `trace2.configParams` patterns (`core.fsmonitor`,
	 * `submodule.*.ignore`); none by default. A pattern holding `,` is two patterns to git.
	 */
	readonly config?: ReadonlyArray<string>;
}

/**
 * One config entry a recorded spawn ran with, as git reports it in a trace2 `def_param` event.
 *
 * @public
 */
export interface GitSpawnConfig {
	/** The scope the entry came from: `"system"`, `"global"`, `"local"`, `"worktree"` or `"command"`. */
	readonly scope: string;
	/** The key as git spells it. */
	readonly key: string;
	readonly value: string;
}

/**
 * One git process recorded by `GitFixture.recordSpawns`.
 *
 * @public
 */
export interface GitSpawn {
	/** The argv as git reports it in the trace2 `start` event; `argv[0]` is the program as it was run. */
	readonly argv: ReadonlyArray<string>;
	/**
	 * Whether git started this process itself (a submodule's status, a builtin re-run as `git-core/git`) rather than
	 * the code under test. A child's argv carries no `-c` pair: git hands those to it in `GIT_CONFIG_PARAMETERS`.
	 */
	readonly child: boolean;
	/**
	 * Every entry, in the order git read it, for the keys `RecordSpawnsOptions.config` names; empty when it names none.
	 * A key set in several scopes appears once per scope, and the last one is the value in force.
	 */
	readonly config: ReadonlyArray<GitSpawnConfig>;
}

/** The trace2 event fields the recorder reads; every other field and event kind passes through unread. */
const TraceEvent = Schema.Struct({
	event: Schema.String,
	sid: Schema.String,
	argv: Schema.optionalKey(Schema.Array(Schema.String)),
	scope: Schema.optionalKey(Schema.String),
	param: Schema.optionalKey(Schema.String),
	// A string on `def_param`, but an object on `data_json` (which `git status` emits), so not decoded as one here.
	value: Schema.optionalKey(Schema.Unknown),
});

const decodeTraceLine = Schema.decodeUnknownEffect(Schema.fromJsonString(TraceEvent));

/** Parses a trace2 event file into its spawns, in start order, each with its `def_param` entries. */
const parseTrace = (trace: string, text: string): Effect.Effect<ReadonlyArray<GitSpawn>, GitFixtureError> =>
	Effect.gen(function* () {
		const starts: Array<{ readonly sid: string; readonly argv: ReadonlyArray<string> }> = [];
		const config = new Map<string, Array<GitSpawnConfig>>();
		for (const line of text.split("\n")) {
			if (line === "") continue;
			const event = yield* decodeTraceLine(line).pipe(
				Effect.mapError((cause) =>
					GitFixtureError.make({ code: "trace-unreadable", cwd: trace, args: ["read", trace], cause }),
				),
			);
			if (event.event === "start" && event.argv !== undefined) starts.push({ sid: event.sid, argv: event.argv });
			if (event.event === "def_param" && event.param !== undefined) {
				const entries = config.get(event.sid) ?? [];
				entries.push({
					scope: event.scope ?? "",
					key: event.param,
					value: typeof event.value === "string" ? event.value : "",
				});
				config.set(event.sid, entries);
			}
		}
		// A child's sid is its parent's, a slash, then its own (trace2's `GIT_TRACE2_PARENT_SID`).
		return starts.map(({ sid, argv }) => ({ argv, child: sid.includes("/"), config: config.get(sid) ?? [] }));
	});

const recordSpawns = Effect.fn("GitFixture.recordSpawns")(function* <A, E, R>(
	effect: Effect.Effect<A, E, R>,
	options: RecordSpawnsOptions = {},
) {
	const fs = yield* FileSystem.FileSystem;
	const patterns = options.config ?? [];
	return yield* Effect.acquireUseRelease(
		fs
			.makeTempFile({ prefix: "effected-git-trace2-", suffix: ".json" })
			.pipe(Effect.mapError(ioFailed("", "makeTempFile", "effected-git-trace2-"))),
		(trace) =>
			Effect.gen(function* () {
				const result = yield* Git.withRunOptions(effect, {
					env: {
						GIT_TRACE2_EVENT: trace,
						...(patterns.length === 0 ? {} : { GIT_TRACE2_CONFIG_PARAMS: patterns.join(",") }),
					},
					// An inherited parent sid (a suite run from a git hook) would mark every spawn a child, and an
					// inherited pattern list would record keys nobody asked for.
					unset: ["GIT_TRACE2_PARENT_SID", ...(patterns.length === 0 ? ["GIT_TRACE2_CONFIG_PARAMS"] : [])],
				});
				const text = yield* fs.readFileString(trace).pipe(Effect.mapError(ioFailed(trace, "readFileString", trace)));
				const spawns = yield* parseTrace(trace, text);
				return [result, spawns] as const;
			}),
		(trace) => Effect.ignore(fs.remove(trace, { force: true })),
	);
});

const ioFailed =
	(cwd: string, operation: string, target: string) =>
	(cause: PlatformError.PlatformError): GitFixtureError =>
		GitFixtureError.make({ code: "io-failed", cwd, args: [operation, target], cause });

/** One fixture git run, collected; fails only when git cannot be spawned. */
const spawnGit = (
	cwd: string,
	args: ReadonlyArray<string>,
): Effect.Effect<Collected, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> =>
	runCollected(ChildProcess.make("git", [...args], { cwd, env: SPAWN_ENV, extendEnv: true })).pipe(
		Effect.mapError((cause) => GitFixtureError.make({ code: "io-failed", cwd, args: [...args], cause })),
	);

/** One fixture git run that must succeed: its stdout without the trailing newline. */
const gitOut = (
	cwd: string,
	args: ReadonlyArray<string>,
): Effect.Effect<string, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.flatMap(spawnGit(cwd, args), (result) =>
		result.exitCode === 0
			? Effect.succeed(result.stdout.trimEnd())
			: Effect.fail(
					GitFixtureError.make({
						code: "git-failed",
						cwd,
						args: [...args],
						exitCode: result.exitCode,
						stderr: result.stderr,
					}),
				),
	);

/**
 * `relative` joined under `root`, or a defect when it is absolute or climbs out: a fixture path is the test author's
 * wiring, so an escape is a bug in the test, not a typed outcome.
 */
const inside = (path: Path.Path, root: string, relative: string): Effect.Effect<string> => {
	const target = path.resolve(root, relative);
	const back = path.relative(root, target);
	return relative === "" || path.isAbsolute(relative) || back === "" || back.startsWith("..")
		? Effect.die(new Error(`git fixture: path ${JSON.stringify(relative)} is not inside the repository`))
		: Effect.succeed(target);
};

/**
 * Test tooling for code that drives git against a remote: an isolated git environment, the `GitRunOptions` and layer
 * that hand it to `Git`'s live layer, and `makeRemote`, a seeded bare repository reached over `file://`.
 *
 * @remarks
 * Everything here spawns a real `git` (2.32 or later, for `GIT_CONFIG_GLOBAL`), on a POSIX host (`/dev/null` is the
 * empty config, ignore and ssh-config file). Compose the live layer with the fixture layer and one platform layer:
 *
 * The fixture's own spawns also remove git's repository variables (`GIT_DIR`, `GIT_INDEX_FILE` and the rest) from
 * the inherited environment, so a suite run from inside a git hook still builds its fixtures where it asked.
 * `runOptions` and `layer` carry the same removal (`unset`) for `Git`'s own spawns.
 *
 * @example
 * ```ts
 * import { Git } from "@effected/git";
 * import { GitFixture } from "@effected/git/testing";
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { Effect, FileSystem, Layer } from "effect";
 *
 * const TestLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));
 *
 * const program = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem;
 *   const dir = yield* fs.makeTempDirectoryScoped();
 *   const remote = yield* GitFixture.makeRemote(dir, { "README.md": "hello\n" });
 *   const git = yield* Git;
 *   yield* git.clone(dir, { url: remote.url, directory: "checkout" });
 * });
 *
 * Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(TestLayer)));
 * ```
 *
 * @public
 */
export class GitFixture {
	private constructor() {}

	/**
	 * The isolated environment every fixture git process runs under, as plain variables: global and system config
	 * ignored (`GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`), a fixed author and committer identity and date
	 * (2001-01-01T00:00:00Z, so a commit's SHA depends on its content alone), prompts off, `LC_ALL=C`, proxies cleared,
	 * an ssh that reads no host config (`-F /dev/null`) and never prompts, and per-process config through
	 * `GIT_CONFIG_COUNT`: `protocol.file.allow=always`, no signing, `main` as the initial branch, no detached-head
	 * advice, and no host ignore or attributes file.
	 *
	 * @remarks
	 * `protocol.file.allow` travels in the environment, not in a repository's config, because git does not pass a
	 * superproject's own config to a submodule add's internal clone, and refuses a `file://` submodule remote by
	 * default. The environment entries reach that clone; a `git config protocol.file.allow always` in the superproject
	 * does not.
	 */
	static readonly env: Readonly<Record<string, string>> = FIXTURE_ENV;

	/**
	 * `GitFixture.env` as `GitRunOptions`, for `Git.withRunOptions` around one effect, with git's repository variables
	 * (a hook's `GIT_DIR`, `GIT_INDEX_FILE`) removed from each spawn's inherited environment, so a test run from inside
	 * a git hook still answers for the fixture's repositories. A `config` passed beside it is appended after the
	 * fixture's own `GIT_CONFIG_COUNT` entries, so both apply.
	 *
	 * @remarks
	 * Typed structurally rather than as `GitRunOptions`, which this entry point does not re-export; the value is
	 * assignable to it.
	 */
	static readonly runOptions: {
		readonly env: Readonly<Record<string, string>>;
		readonly unset: ReadonlyArray<string>;
	} = FIXTURE_RUN_OPTIONS;

	/**
	 * `Git.layerRunOptions(GitFixture.runOptions)`, bound once: compose it beside `Git.layer` so every `Git` member in
	 * the program runs under the isolated environment. `Git`'s own pins (locale, prompt, askpass, the ssh batch-mode
	 * pin) still win over it.
	 *
	 * @remarks
	 * `Git.layerRunOptions(GitFixture.runOptions)` is the intended spelling when a suite needs the options merged with
	 * its own (`Git.layerRunOptions({ ...GitFixture.runOptions, config: { ... } })`), and
	 * `Git.withRunOptions(effect, GitFixture.runOptions)` around one effect; `runOptions` is typed structurally, and
	 * both accept it.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Layer } from "effect";
	 *
	 * // The fixture environment for every member, as this layer is:
	 * const TestLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));
	 *
	 * // The same environment with one more config entry, spelled out:
	 * const WithConfig = Layer.mergeAll(
	 *   Git.layer,
	 *   Git.layerRunOptions({ ...GitFixture.runOptions, config: { "core.autocrlf": "false" } }),
	 * ).pipe(Layer.provideMerge(NodeServices.layer));
	 * ```
	 */
	static readonly layer: Layer.Layer<never> = Git.layerRunOptions(FIXTURE_RUN_OPTIONS);

	/**
	 * A recorder of `Git` member calls: wrap a service with `wrap`, or provide `layer` over the live one, then assert
	 * on `calls`, `callsTo` and `called`, including that a member was NOT called. Each call to `recorder()` is a fresh,
	 * empty trace with its own layer.
	 *
	 * @remarks
	 * Provide the recorder's layer at the outermost composition, over the `Git` layer itself: a nested
	 * `Effect.provide` of a layer that depends on `Git` reuses the already-built outer instance, so the recorder never
	 * sees the calls (see `GitRecorder`).
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect, Layer } from "effect";
	 *
	 * const recorder = GitFixture.recorder();
	 * // The recorder wraps the live Git, and the whole graph is provided once, at the edge.
	 * const TestLayer = Layer.mergeAll(recorder.layer.pipe(Layer.provide(Git.layer)), GitFixture.layer).pipe(
	 *   Layer.provideMerge(NodeServices.layer),
	 * );
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const state = yield* git.sparseCheckoutList("/work/docs");
	 *   if (!state.enabled) yield* git.sparseCheckoutSet("/work/docs", ["docs"], { cone: true });
	 * });
	 *
	 * // after running program under TestLayer:
	 * console.log(recorder.called("sparseCheckoutList"), recorder.called("sparseCheckoutSet"));
	 * // => true false   (for a checkout that was already sparse)
	 * ```
	 */
	static readonly recorder: () => GitRecorder = makeRecorder;

	/**
	 * A `Git` service with chosen members replaced: each handler receives the original member and the call's
	 * arguments, so a test can make one member slow, racy or failing while every other member runs for real. Each call
	 * to `faults(...)` builds its own layer.
	 *
	 * @remarks
	 * Provide the layer at the outermost composition, over the `Git` layer itself, for the reason `GitFaults` gives.
	 * It composes with a recorder over it, which records the calls the program made, faulted or not:
	 * `recorder.layer.pipe(Layer.provide(faults.layer), Layer.provide(Git.layer))`.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect, Layer } from "effect";
	 *
	 * let checked = 0;
	 * const faults = GitFixture.faults({
	 *   // The ref vanishes between the program's check and its use: answer "absent" from the first check on.
	 *   refExists: () =>
	 *     Effect.sync(() => {
	 *       checked++;
	 *       return false;
	 *     }),
	 *   // Every other member, and this one's real work, run against the live Git.
	 *   currentBranch: (original, cwd) => Effect.andThen(Effect.yieldNow, original(cwd)),
	 * });
	 * const TestLayer = Layer.mergeAll(faults.layer.pipe(Layer.provide(Git.layer)), GitFixture.layer).pipe(
	 *   Layer.provideMerge(NodeServices.layer),
	 * );
	 * // run the program under TestLayer, then assert checked > 0 beside the program's own outcome.
	 * ```
	 */
	static readonly faults: (handlers: GitFaultHandlers) => GitFaults = makeFaults;

	/**
	 * Runs `git <args>` in `cwd` under `GitFixture.env` and returns its stdout without the trailing newline, failing
	 * `GitFixtureError` when git exits non-zero. For fixture setup a test does beside `makeRemote` (a work repository
	 * to clone into, a commit made by hand), never for the code under test.
	 */
	static readonly git: (
		cwd: string,
		args: ReadonlyArray<string>,
	) => Effect.Effect<string, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> =
		Effect.fn("GitFixture.git")(gitOut);

	/**
	 * Runs `effect` and records every git process its `Git` members spawn, git's own child processes included, through
	 * git's trace2 event stream: returns the effect's result beside the spawns in the order they started.
	 *
	 * @remarks
	 * The trace goes to a temporary file named in `GIT_TRACE2_EVENT`, set with `Git.withRunOptions` around `effect`
	 * and removed afterwards. Because it is a run option, it composes with `GitFixture.layer` (the fixture environment
	 * still applies) and with any `Git.withRunOptions` inside `effect`, `untrusted: true` among them, and it reaches the
	 * locating reads under `ignoreRepositoryEnv` too. It sees only `Git` members' spawns: `GitFixture.git` and other
	 * processes run outside the run options are not recorded.
	 *
	 * `argv` is what to assert untrusted mode on for a member that never reaches a vector: every spawn under the mode,
	 * its discovery reads included, carries `-c core.fsmonitor=false`. The mode writes a key whose name holds `=` as a
	 * `GIT_CONFIG_COUNT` entry instead, which no argv shows; name it in `options.config` and read it from `config`.
	 *
	 * A failure of `effect` fails the call and the spawns are lost; record `Effect.exit(effect)` to keep them.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const [, spawns] = yield* GitFixture.recordSpawns(
	 *     Git.withRunOptions(git.lsFiles("/path/to/repo"), { untrusted: true }),
	 *   );
	 *   const own = spawns.filter((spawn) => !spawn.child);
	 *   console.log(own.every((spawn) => spawn.argv.includes("core.fsmonitor=false")));
	 *   // => true
	 * });
	 * ```
	 */
	static readonly recordSpawns: <A, E, R>(
		effect: Effect.Effect<A, E, R>,
		options?: RecordSpawnsOptions,
	) => Effect.Effect<readonly [A, ReadonlyArray<GitSpawn>], E | GitFixtureError, R | FileSystem.FileSystem> =
		recordSpawns;

	/**
	 * Builds `<dir>/<name>.git`, a bare repository on `main` holding `files` in one commit, and returns it as a
	 * `LocalRemote`. `dir` is created when missing.
	 *
	 * @remarks
	 * Commits are made in a work tree at `<dir>/<name>-seed` and pushed over the `file` transport. Both directories
	 * are removed when the scope closes, failure or not; `dir` itself is the caller's. A `files` key is a path relative
	 * to the repository root; one that is absolute or climbs out of it dies as a defect.
	 */
	static readonly makeRemote: (
		dir: string,
		files: Readonly<Record<string, string | Uint8Array>>,
		options?: MakeRemoteOptions,
	) => Effect.Effect<
		LocalRemote,
		GitFixtureError,
		ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
	> = Effect.fn("GitFixture.makeRemote")(function* (
		dir: string,
		files: Readonly<Record<string, string | Uint8Array>>,
		options: MakeRemoteOptions = {},
	) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const name = options.name ?? "remote";
		const root = path.resolve(dir);
		const bare = yield* inside(path, root, `${name}.git`);
		const seed = yield* inside(path, root, `${name}-seed`);

		const run = <A>(effect: Effect.Effect<A, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner>) =>
			Effect.provideService(effect, ChildProcessSpawner.ChildProcessSpawner, spawner);

		const writeFiles = Effect.fn(function* (entries: Readonly<Record<string, string | Uint8Array>>) {
			for (const [relative, content] of Object.entries(entries)) {
				const target = yield* inside(path, seed, relative);
				yield* fs
					.makeDirectory(path.dirname(target), { recursive: true })
					.pipe(Effect.mapError(ioFailed(seed, "makeDirectory", path.dirname(target))));
				yield* (typeof content === "string" ? fs.writeFileString(target, content) : fs.writeFile(target, content)).pipe(
					Effect.mapError(ioFailed(seed, "writeFile", target)),
				);
			}
		});

		// Removal is registered before anything is created, so a seed that fails half-way leaves nothing behind.
		yield* Effect.addFinalizer(() =>
			Effect.ignore(
				Effect.all([
					fs.remove(seed, { recursive: true, force: true }),
					fs.remove(bare, { recursive: true, force: true }),
				]),
			),
		);
		yield* fs.makeDirectory(seed, { recursive: true }).pipe(Effect.mapError(ioFailed(root, "makeDirectory", seed)));
		yield* run(gitOut(root, ["init", "-q", "--bare", "-b", "main", bare]));
		yield* run(gitOut(seed, ["init", "-q", "-b", "main"]));
		const url = `file://${bare}`;
		yield* run(gitOut(seed, ["remote", "add", "origin", url]));
		yield* writeFiles(files);
		yield* run(gitOut(seed, ["add", "-A"]));
		yield* run(gitOut(seed, ["commit", "-q", "--allow-empty", "-m", "seed"]));
		yield* run(gitOut(seed, ["push", "-q", "origin", "main"]));
		const seedHead = yield* run(gitOut(seed, ["rev-parse", "HEAD"]));

		const lane = yield* Semaphore.make(1);

		const head = Effect.fn("LocalRemote.head")(function* (branch = "main") {
			return yield* run(gitOut(bare, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]));
		});

		const push = Effect.fn("LocalRemote.push")(function* (
			more: Readonly<Record<string, string | Uint8Array>>,
			message: string,
			pushOptions: LocalRemotePushOptions = {},
		) {
			const branch = pushOptions.branch ?? "main";
			const exists = yield* run(spawnGit(seed, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`]));
			yield* run(
				gitOut(seed, exists.exitCode === 0 ? ["checkout", "-q", branch] : ["checkout", "-q", "-b", branch, "main"]),
			);
			yield* writeFiles(more);
			for (const relative of pushOptions.remove ?? []) {
				const target = yield* inside(path, seed, relative);
				yield* fs
					.remove(target, { recursive: true, force: true })
					.pipe(Effect.mapError(ioFailed(seed, "remove", target)));
			}
			yield* run(gitOut(seed, ["add", "-A"]));
			if ((yield* run(gitOut(seed, ["status", "--porcelain"]))) === "") {
				return yield* GitFixtureError.make({
					code: "empty-commit",
					cwd: seed,
					args: ["commit", "-m", message],
					branch,
				});
			}
			yield* run(gitOut(seed, ["commit", "-q", "-m", message]));
			yield* run(gitOut(seed, ["push", "-q", "origin", branch]));
			return yield* run(gitOut(seed, ["rev-parse", "HEAD"]));
		});

		return {
			url,
			path: bare,
			seedHead,
			head,
			push: (more, message, pushOptions) => Semaphore.withPermits(lane, 1)(push(more, message, pushOptions)),
		} satisfies LocalRemote;
	});
}
