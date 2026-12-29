// The recorder's signatures name `Git` and `GitShape` through the package's own name, and this entry's declarations
// import the root's own modules, never a copy; the runtime `Git` is local.
import type { GitRunOptions, Git as GitService, GitShape, GitUntrustedOptions } from "@effected/git";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import { Git } from "../Git.js";
import { REPOSITORY_ENV_VARS } from "../internal/repositoryEnv.js";
import type { Collected } from "../internal/run.js";
import { runCollected } from "../internal/run.js";
import { CurrentBeforeSpawn, CurrentSpawnTrace, SPAWN_CWD_VAR } from "../internal/spawnTrace.js";
import { tail } from "../internal/tail.js";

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
	// Only the file transport (local paths and file://): a remote a test derives by mistake (a bare `owner/name`
	// expanded to https, say) is refused before any connection instead of reaching a real host. git reads it before
	// any protocol.<name>.allow. GitFixture.runOptionsWith widens it.
	GIT_ALLOW_PROTOCOL: "file",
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
 * Options for `GitFixture.runOptionsWith`.
 *
 * @public
 */
export interface GitFixtureOptions {
	/**
	 * The transports git may use, as `GIT_ALLOW_PROTOCOL` takes them (`file`, `https`, `ssh`, `git`, a remote helper's
	 * name). Default `["file"]`, the fixture's own, which keeps a test off every real host. `"any"` sets no
	 * `GIT_ALLOW_PROTOCOL` and removes an inherited one, so git falls back to its own `protocol.<name>.allow` rules. An
	 * entry that is empty, or holds a `:` or whitespace, throws a `RangeError`: a wiring mistake, not input.
	 */
	readonly allowProtocol?: ReadonlyArray<string> | "any";
	/**
	 * A user-scope config file for the run, in place of the fixture's `GIT_CONFIG_GLOBAL=/dev/null`: the path git
	 * reads as `--global`. Write the file in the test's own temporary directory first; an `[include]` or
	 * `[includeIf]` in it is followed like a real user's. System config stays off. An empty path throws a
	 * `RangeError`.
	 */
	readonly globalConfig?: string;
}

/**
 * Options for `GitFixture.layerWith`: the run options of `GitFixtureOptions`, plus what only a layer can carry.
 *
 * @public
 */
export interface GitFixtureLayerOptions extends GitFixtureOptions {
	/**
	 * An effect to run just before each git process a `Git` member starts, for a test of what happens when something
	 * changes between two of a member's own processes: a file written, or a ref moved, after the member compared and
	 * before it acts. The process starts when the effect ends, so no timing is involved. A failure in it is a defect
	 * of the member's call.
	 *
	 * @remarks
	 * `argv` is what the process is started with after `git` itself, unredacted: the `-c` pairs the service adds
	 * (untrusted mode's, a member's own pins) come before the subcommand, so match with `argv.includes("read-tree")`
	 * rather than `argv[0]`. It is called for every process of every member in the layer's reach, untrusted mode's
	 * discovery reads included, and never for `GitFixture.git`'s own. Count the calls that matched and assert the
	 * count, so a test whose step never ran fails instead of passing. A `layerWith` provided inside another replaces
	 * the outer one's effect rather than running after it.
	 */
	readonly beforeSpawn?: (argv: ReadonlyArray<string>) => Effect.Effect<void>;
}

/**
 * Options for `GitFixture.layerIsolatedWith`: the fixture's own options (`allowProtocol`, `globalConfig`) and the run
 * options to install with the isolated environment, in one value.
 *
 * @remarks
 * `env` adds variables beneath the isolated environment: a key the fixture sets itself (`HOME`, `XDG_CONFIG_HOME`,
 * `GIT_CONFIG_GLOBAL`, the identity, `GIT_ALLOW_PROTOCOL`, `GIT_CONFIG_COUNT` and the rest of `GitFixture.env`) keeps
 * the fixture's value, so extra variables can never undo the isolation. Change the transport allow-list or the
 * user-scope config file through `allowProtocol` and `globalConfig` instead, and pass config entries as `config`,
 * which is appended after the fixture's own. `unset` is added to the fixture's. `timeout`, `forceKillAfter` and
 * `untrusted` pass through as `Git.layerRunOptions` takes them, so `untrusted` takes no reuse.
 *
 * @public
 */
export interface GitFixtureIsolatedOptions extends GitFixtureOptions, Omit<GitRunOptions, "untrusted"> {
	/** Untrusted-repository mode for every member under the layer; see `GitRunOptions.untrusted`. No reuse here. */
	readonly untrusted?: boolean | Omit<GitUntrustedOptions, "reuse">;
}

/**
 * A plain directory outside any repository, from `GitFixture.outsideRepository`.
 *
 * @public
 */
export interface OutsideRepository {
	/** The scoped temporary directory, as a physical path: the ceiling git does not search above. */
	readonly root: string;
	/** An empty directory inside `root`, outside any repository: the `cwd` to run the code under test in. */
	readonly cwd: string;
	/**
	 * `GitFixture.runOptions` with `HOME` and `XDG_CONFIG_HOME` at `root` and `GIT_CEILING_DIRECTORIES` set to `root`,
	 * so git run in `cwd` never finds a repository above it, wherever the temporary directory lives. Pass it to
	 * `Git.withRunOptions`; typed structurally, as `runOptions` is.
	 */
	readonly runOptions: {
		readonly env: Readonly<Record<string, string>>;
		readonly unset: ReadonlyArray<string>;
	};
}

/**
 * The isolated layer: the fixture's run options (with `options`' allow-list and user-scope file) under a scratch home
 * the layer creates, with `options`' own run options merged beneath them. Throws where `runOptionsWith` does.
 */
const isolatedLayer = (
	options: GitFixtureIsolatedOptions = {},
): Layer.Layer<never, PlatformError.PlatformError, FileSystem.FileSystem> => {
	const { allowProtocol: _allowProtocol, globalConfig: _globalConfig, ...extra } = options;
	const fixture = fixtureRunOptions(options);
	const unset = extra.unset === undefined ? fixture.unset : [...new Set([...fixture.unset, ...extra.unset])];
	return Layer.unwrap(
		Effect.map(
			Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-fixture-home-" })),
			(home) =>
				Git.layerRunOptions({
					...extra,
					env: { ...extra.env, ...fixture.env, HOME: home, XDG_CONFIG_HOME: home },
					unset,
				}),
		),
	);
};

/** A scoped plain directory under a ceiling git does not search above, with the run options that set it. */
const outsideRepository: Effect.Effect<
	OutsideRepository,
	PlatformError.PlatformError,
	FileSystem.FileSystem | Path.Path | Scope.Scope
> = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	// Physical, so the ceiling git compares against its own real-path discovery matches (a macOS /var is /private/var).
	const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "git-outside-repository-" }));
	const cwd = path.join(root, "plain");
	yield* fs.makeDirectory(cwd);
	return {
		root,
		cwd,
		runOptions: {
			env: { ...FIXTURE_ENV, HOME: root, XDG_CONFIG_HOME: root, GIT_CEILING_DIRECTORIES: root },
			unset: FIXTURE_RUN_OPTIONS.unset,
		},
	};
});

/** The fixture's environment with a user-scope config file, or the fixture's own. Throws on an empty path. */
const withGlobalConfig = (
	env: Readonly<Record<string, string>>,
	globalConfig: string | undefined,
	caller: string,
): Readonly<Record<string, string>> => {
	if (globalConfig === undefined) return env;
	if (globalConfig === "") throw new RangeError(`${caller}: globalConfig must name a file`);
	return { ...env, GIT_CONFIG_GLOBAL: globalConfig };
};

/** The fixture's run options with `options` applied. Throws on a malformed `allowProtocol` entry. */
const fixtureRunOptions = (
	options: GitFixtureOptions = {},
): { readonly env: Readonly<Record<string, string>>; readonly unset: ReadonlyArray<string> } => {
	const allow = options.allowProtocol;
	if (allow === undefined && options.globalConfig === undefined) return FIXTURE_RUN_OPTIONS;
	const global = (env: Readonly<Record<string, string>>) =>
		withGlobalConfig(env, options.globalConfig, "GitFixture.runOptionsWith");
	if (allow === undefined) return { env: global(FIXTURE_ENV), unset: FIXTURE_RUN_OPTIONS.unset };
	if (allow === "any") {
		const { GIT_ALLOW_PROTOCOL: _dropped, ...env } = FIXTURE_ENV;
		return { env: global(env), unset: [...FIXTURE_RUN_OPTIONS.unset, "GIT_ALLOW_PROTOCOL"] };
	}
	for (const name of allow) {
		if (name === "" || name.includes(":") || /\s/.test(name)) {
			throw new RangeError(`GitFixture.runOptionsWith: ${JSON.stringify(name)} is not a protocol name`);
		}
	}
	return { env: global({ ...FIXTURE_ENV, GIT_ALLOW_PROTOCOL: allow.join(":") }), unset: FIXTURE_RUN_OPTIONS.unset };
};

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
	/**
	 * Names the step, the directory and what went wrong. Never what git printed: a `"git-failed"` step's `stderr` and
	 * a `"trace-unreadable"` step's decode failure (which quotes the trace line) are left to
	 * {@link GitFixtureError.messageWithOutput}.
	 */
	override get message(): string {
		const step = `${this.args.join(" ")} (in ${this.cwd})`;
		return this.code === "empty-commit"
			? `git fixture: ${step} would commit nothing${this.branch === undefined ? "" : ` on branch ${this.branch}`}`
			: this.code === "git-failed"
				? `git fixture: git ${step} exited ${String(this.exitCode)}`
				: this.code === "trace-unreadable"
					? `git fixture: a trace2 line is not an event (${step})`
					: `git fixture: ${step} failed: ${describeCause(this.cause)}`;
	}

	/**
	 * The `message` followed by the last 2000 characters of what git printed, for a test that writes the failure to
	 * its own log: a `"git-failed"` step's `stderr`, or a `"trace-unreadable"` step's decode failure.
	 */
	messageWithOutput(): string {
		const output =
			this.code === "git-failed" ? this.stderr : this.code === "trace-unreadable" ? describeCause(this.cause) : "";
		return output?.trim() ? `${this.message}:\n${tail(output)}` : this.message;
	}
}

/**
 * The failure a fixture span may see in place of `error`: a `GitFixtureError` with no `stderr` and, for
 * `"trace-unreadable"`, no `cause` (the decode failure quotes the trace line); a `Git` member's error through
 * `Git.standIn`, since `recordSpawns` encloses the effect it records; any other value as it is.
 */
const fixtureStandIn = (error: unknown): unknown => {
	if (!(error instanceof GitFixtureError)) return Git.standIn(error);
	if (error.stderr === undefined && !(error.code === "trace-unreadable" && error.cause !== undefined)) return error;
	return GitFixtureError.make({
		code: error.code,
		cwd: error.cwd,
		args: error.args,
		...(error.exitCode === undefined ? {} : { exitCode: error.exitCode }),
		...(error.code !== "trace-unreadable" && error.cause !== undefined ? { cause: error.cause } : {}),
		...(error.branch === undefined ? {} : { branch: error.branch }),
	});
};

/** Applied inside every fixture span: see `SpanVeil.veil` in `@effected/telemetry`. */
const veiled = SpanVeil.veil(fixtureStandIn);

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
	/**
	 * Also give the remote a network-looking address, for code that runs `Git` in strict untrusted mode, which
	 * refuses a repository whose `remote.<name>.url` is a local path or a `file://` URL. With `true`, the answer is a
	 * {@link NetworkRemote}: its `networkUrl` is `https://example.invalid/<name>.git`, and its `globalConfig` is a
	 * user-scope config file, owned by the fixture, that rewrites that address to the bare repository. Default
	 * `false`.
	 */
	readonly network?: boolean;
}

/**
 * A {@link LocalRemote} with a network-looking address, made by `GitFixture.makeRemote` with `network: true`.
 *
 * @remarks
 * Clone or fetch `networkUrl` under a `Git` whose run options point `GIT_CONFIG_GLOBAL` at `globalConfig`
 * (`GitFixture.layerWith({ globalConfig })`). git rewrites the address to `url` before it connects, so the
 * transport is still `file` and nothing leaves the host, while the clone's `remote.origin.url` is the `https`
 * address strict untrusted mode accepts. `example.invalid` is a reserved name that never resolves, so a run without
 * the rewrite fails instead of reaching a host.
 *
 * @public
 */
export interface NetworkRemote extends LocalRemote {
	/** `https://example.invalid/<name>.git`, which `globalConfig` rewrites to `url`. */
	readonly networkUrl: string;
	/**
	 * The absolute path of a user-scope config file at `<dir>/<name>.gitconfig` holding only
	 * `url."<url>".insteadOf = <networkUrl>` and `protocol.file.allow = always`. Untrusted mode spawns with
	 * `GIT_PROTOCOL_FROM_USER=0`, which refuses the `file` transport unless config allows it outright. The fixture's
	 * own per-process config already does for `Git` members, so the second line is for a process that gets only
	 * this file, such as a CLI a test spawns with `GIT_CONFIG_GLOBAL` pointed at it. Removed with the remote when
	 * the scope closes.
	 */
	readonly globalConfig: string;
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
	/**
	 * Adds one commit on top of whatever `branch` holds in the bare repository now, whoever pushed it there, and
	 * returns the new commit's SHA: the "remote moved under us" step (a person pushed to the pull request's branch,
	 * the base branch advanced). Writes `files` (and deletes `options.remove`) over that tip and commits with
	 * `message`.
	 *
	 * @remarks
	 * `push` commits on the fixture's own copy of a branch, so it is refused as a non-fast-forward once anything else
	 * (the code under test, a second clone) has pushed to that branch, and it starts a branch it has not seen from
	 * `main`. This reads the branch's tip from the bare repository first, so it works after either. Fails
	 * `GitFixtureError` with code `"git-failed"` when the remote has no such branch, and `"empty-commit"` when the
	 * commit would change nothing. It shares `push`'s lane: calls on one remote run one at a time.
	 */
	readonly advance: (
		branch: string,
		files: Readonly<Record<string, string | Uint8Array>>,
		message: string,
		options?: { readonly remove?: ReadonlyArray<string> },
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
	/**
	 * `Git.layerTest(overrides)` with every call recorded: a counting double in one line. Each stub keeps its member's
	 * own type, so `lsFiles: () => Effect.succeed([])` needs no cast, and the recorder holds the trace, so no stub has to
	 * push into an array itself. A member left unstubbed still dies naming itself when called, and its call is recorded
	 * first. Each call builds a new layer over the same trace: bind it to a `const`.
	 *
	 * @example
	 * ```ts
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect } from "effect";
	 *
	 * const recorder = GitFixture.recorder();
	 * const TestGit = recorder.layerTest({
	 *   repoRoot: (cwd) => Effect.succeed(cwd),
	 *   lsFiles: () => Effect.succeed([]),
	 * });
	 * // after running the program under TestGit:
	 * console.log(recorder.callsTo("lsFiles"));
	 * ```
	 */
	readonly layerTest: (overrides?: Partial<GitShape>) => Layer.Layer<GitService>;
	/** A copy of the calls recorded so far, oldest first. */
	readonly calls: ReadonlyArray<GitCall>;
	/** The argument lists of the recorded calls to `member`, oldest first; empty when it was not called. */
	readonly callsTo: (member: keyof GitShape) => ReadonlyArray<ReadonlyArray<unknown>>;
	/** Whether `member` was called (its effect ran) at least once. */
	readonly called: (member: keyof GitShape) => boolean;
	/** Forgets every call recorded so far. */
	readonly clear: () => void;
}

/**
 * Options for `GitFixture.envOver`.
 *
 * @public
 */
export interface GitEnvOverOptions {
	/**
	 * Drop every inherited `GIT_*` variable and every proxy variable (`http_proxy`, `https_proxy`, `all_proxy` and
	 * `no_proxy`, in any case), not only the listed ones, before `GitFixture.env` is laid over the rest. `false` when
	 * absent.
	 */
	readonly strict?: boolean | undefined;
}

/** A proxy variable in any case: the ones curl reads. */
const PROXY_NAME = /^(?:http|https|all|no)_proxy$/i;

/**
 * Options for `GitFixture.recorder`.
 *
 * @public
 */
export interface GitRecorderOptions {
	/**
	 * Record only these members: every other member runs unwrapped and leaves no trace, so a program's incidental
	 * reads (a `remoteUrl` lookup, say) need no filtering before an assertion on `calls`. Absent, every member is
	 * recorded. An empty list throws a `RangeError`, and so does `callsTo` or `called` on a member outside the list,
	 * which would otherwise answer "not called" for a member the recorder never watched.
	 */
	readonly members?: ReadonlyArray<keyof GitShape>;
}

const makeRecorder = (options?: GitRecorderOptions): GitRecorder => {
	const scope = options?.members === undefined ? undefined : new Set<string>(options.members);
	if (scope?.size === 0) throw new RangeError("GitFixture.recorder: members must name at least one member");
	const watched = (member: keyof GitShape): void => {
		if (scope !== undefined && !scope.has(member)) {
			throw new RangeError(
				`GitFixture.recorder: "${member}" is not among the recorded members (${[...scope].join(", ")})`,
			);
		}
	};
	const calls: Array<GitCall> = [];
	const wrap = (inner: GitShape): GitShape => {
		// Every key of the live shape, not a hand-kept list: a member added to GitShape is wrapped without an edit here.
		const wrapped: Record<string, unknown> = {};
		for (const [member, value] of Object.entries(inner)) {
			wrapped[member] =
				typeof value === "function" && (scope === undefined || scope.has(member))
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
		layerTest: (overrides = {}) => Layer.succeed(Git, wrap(Git.makeTest(overrides))),
		get calls() {
			return [...calls];
		},
		callsTo: (member) => {
			watched(member);
			return calls.filter((call) => call.member === member).map((call) => call.args);
		},
		called: (member) => {
			watched(member);
			return calls.some((call) => call.member === member);
		},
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
	/**
	 * The directory the process was started in.
	 *
	 * @remarks
	 * For a `Git` member's own spawn (`child: false`) it is exact: the `cwd` the member was called with, as passed,
	 * relative or not. For a child it is derived from what git reports, because no process reports its own directory:
	 * the parent's directory joined with the `cd` git started the child with (a submodule's checkout runs in
	 * `<worktree>/<path>`), or the parent's directory when git names none. A parent's directory, for this purpose, is
	 * its worktree when it set one up (git moves there before running a repository command, and reports it as a real
	 * path, so `/var/...` reads `/private/var/...` on macOS), else its own `cwd`. A child git starts through a shell or
	 * through a program that is not git (an upload-pack, a dashed script) is reported in the directory that program
	 * was started in; a directory such a program moves to itself is not seen. The join is textual, not normalized.
	 */
	readonly cwd: string;
	/**
	 * The program that ran: the executable path git reports in its trace2 `cmd_path` event where its build reports one
	 * (Linux and Windows builds with a runtime prefix), else `argv[0]` as it was run. So a `Git` member's own spawn
	 * reads `git` on a host whose git reports no path (it was found on `PATH`), and a builtin git re-ran itself reads
	 * as the absolute `.../git-core/git` it re-ran.
	 *
	 * @remarks
	 * A bare name is recorded as it was run and never looked up on `PATH` here. The spawn itself did find it there:
	 * the `Git` service runs `git` through core's `ChildProcessSpawner`, whose Node implementation calls
	 * `child_process.spawn` without a shell, which searches the spawn environment's `PATH`. That lookup happens inside
	 * the platform and is not reported back, and redoing it after the fact could name a different binary than the one
	 * that ran (a `PATH` changed since, or a different `PATH` in the spawn's environment), so the recorder does not
	 * try. To compare against a path, resolve the program yourself (`ToolDiscovery` in `@effected/commands`), or
	 * compare `argv[0]`.
	 */
	readonly command: string;
}

/**
 * The trace2 event fields the recorder reads; every other field and event kind passes through unread. The fields
 * only some events carry are decoded as unknown and read only when they are strings, since another event kind may
 * use the same name for another shape (`value` is an object on `data_json`).
 */
const TraceEvent = Schema.Struct({
	event: Schema.String,
	sid: Schema.String,
	argv: Schema.optionalKey(Schema.Array(Schema.String)),
	scope: Schema.optionalKey(Schema.String),
	param: Schema.optionalKey(Schema.String),
	value: Schema.optionalKey(Schema.Unknown),
	// `child_start`: the directory git starts the child in, and whether through a shell.
	cd: Schema.optionalKey(Schema.Unknown),
	use_shell: Schema.optionalKey(Schema.Unknown),
	// `def_repo`: the worktree git moved to; `cmd_path`: the executable's path.
	worktree: Schema.optionalKey(Schema.Unknown),
	path: Schema.optionalKey(Schema.Unknown),
});

const decodeTraceLine = Schema.decodeUnknownEffect(Schema.fromJsonString(TraceEvent));

/** One `child_start` event a parent wrote, for matching to the child's own `start`. */
interface ChildStart {
	readonly argv: ReadonlyArray<string>;
	readonly cd: string | undefined;
	readonly shell: boolean;
	matched: boolean;
}

/** What the trace says about one process, gathered across its events. */
interface TraceProcess {
	readonly config: Array<GitSpawnConfig>;
	readonly children: Array<ChildStart>;
	marker?: string;
	worktree?: string;
	cmdPath?: string;
}

const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

/** `cd` taken from `dir`: as is when absolute, else joined textually. */
const within = (dir: string, cd: string): string =>
	cd.startsWith("/") ? cd : `${dir.endsWith("/") ? dir.slice(0, -1) : dir}/${cd}`;

/** Whether two argv tails (the program dropped: a child re-run reports its own path for it) are equal. */
const sameTail = (a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean =>
	a.length === b.length && a.every((arg, index) => index === 0 || arg === b[index]);

/** Parses a trace2 event file into its spawns, in start order, each with its `def_param` entries and directory. */
const parseTrace = (trace: string, text: string): Effect.Effect<ReadonlyArray<GitSpawn>, GitFixtureError> =>
	Effect.gen(function* () {
		const starts: Array<{ readonly sid: string; readonly argv: ReadonlyArray<string> }> = [];
		const processes = new Map<string, TraceProcess>();
		const processOf = (sid: string): TraceProcess => {
			const existing = processes.get(sid);
			if (existing !== undefined) return existing;
			const created: TraceProcess = { config: [], children: [] };
			processes.set(sid, created);
			return created;
		};
		for (const line of text.split("\n")) {
			if (line === "") continue;
			const event = yield* decodeTraceLine(line).pipe(
				Effect.mapError((cause) =>
					GitFixtureError.make({ code: "trace-unreadable", cwd: trace, args: ["read", trace], cause }),
				),
			);
			const entry = processOf(event.sid);
			if (event.event === "start" && event.argv !== undefined) starts.push({ sid: event.sid, argv: event.argv });
			if (event.event === "def_param" && event.param !== undefined) {
				if (event.param === SPAWN_CWD_VAR) {
					entry.marker = asString(event.value) ?? "";
				} else {
					entry.config.push({ scope: event.scope ?? "", key: event.param, value: asString(event.value) ?? "" });
				}
			}
			if (event.event === "child_start" && event.argv !== undefined) {
				entry.children.push({
					argv: event.argv,
					cd: asString(event.cd),
					shell: event.use_shell === true,
					matched: false,
				});
			}
			if (event.event === "def_repo") {
				const worktree = asString(event.worktree);
				if (worktree !== undefined) entry.worktree = worktree;
			}
			if (event.event === "cmd_path") {
				const path = asString(event.path);
				if (path !== undefined) entry.cmdPath = path;
			}
		}
		// A parent's start precedes its children's, so each directory is known before a child asks for it.
		const cwds = new Map<string, string>();
		return starts.map(({ sid, argv }): GitSpawn => {
			const entry = processOf(sid);
			// A child's sid is its parent's, a slash, then its own (trace2's `GIT_TRACE2_PARENT_SID`).
			const slash = sid.lastIndexOf("/");
			let cwd: string;
			if (slash === -1) {
				cwd = entry.marker ?? "";
			} else {
				const parentSid = sid.slice(0, slash);
				const parent = processOf(parentSid);
				const dir = parent.worktree ?? cwds.get(parentSid) ?? entry.marker ?? "";
				const start = parent.children.find((child) => !child.matched && !child.shell && sameTail(child.argv, argv));
				if (start !== undefined) start.matched = true;
				cwd = start?.cd === undefined ? dir : within(dir, start.cd);
			}
			cwds.set(sid, cwd);
			return {
				argv,
				child: slash !== -1,
				config: entry.config,
				cwd,
				command: entry.cmdPath ?? argv[0] ?? "",
			};
		});
	});

const recordSpawns = Effect.fn("effected.git.GitFixture.recordSpawns")(function* <A, E, R>(
	effect: Effect.Effect<A, E, R>,
	options: RecordSpawnsOptions = {},
) {
	const fs = yield* FileSystem.FileSystem;
	const patterns = options.config ?? [];
	// Veiled inside the span here rather than as an `Effect.fn` argument, which would lose the type parameters.
	return yield* veiled(
		Effect.acquireUseRelease(
			fs
				.makeTempFile({ prefix: "effected-git-trace2-", suffix: ".json" })
				.pipe(Effect.mapError(ioFailed("", "makeTempFile", "effected-git-trace2-"))),
			(trace) =>
				Effect.gen(function* () {
					const result = yield* Git.withRunOptions(Effect.provideService(effect, CurrentSpawnTrace, true), {
						env: {
							GIT_TRACE2_EVENT: trace,
							// Every spawn's own directory, written into its trace by git and inherited by its children.
							GIT_TRACE2_ENV_VARS: SPAWN_CWD_VAR,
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
		),
	);
});

const ioFailed =
	(cwd: string, operation: string, target: string) =>
	(cause: PlatformError.PlatformError): GitFixtureError =>
		GitFixtureError.make({ code: "io-failed", cwd, args: [operation, target], cause });

/**
 * The environment of one fixture spawn: the host variables removed, then `extra`, then the fixture's own pins, so a
 * caller adds variables (a `GIT_INDEX_FILE`, a `GIT_DIR`) but never undoes a pin. `GIT_CONFIG_PARAMETERS` is
 * dropped from `extra`: git reads it after `GIT_CONFIG_COUNT`, so it would override the fixture's config entries.
 */
const spawnEnv = (
	extra: Readonly<Record<string, string>> | undefined,
	globalConfig?: string,
): Record<string, string | undefined> =>
	extra === undefined && globalConfig === undefined
		? SPAWN_ENV
		: {
				...SPAWN_ENV,
				...extra,
				GIT_CONFIG_PARAMETERS: undefined,
				...withGlobalConfig(FIXTURE_ENV, globalConfig, "GitFixture.git"),
			};

/** One fixture git run, collected (with `bytes`, stdout also as bytes); fails only when git cannot be spawned. */
const spawnGit = (
	cwd: string,
	args: ReadonlyArray<string>,
	env?: Readonly<Record<string, string>>,
	globalConfig?: string,
	bytes = false,
): Effect.Effect<Collected, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> =>
	runCollected(
		ChildProcess.make("git", [...args], { cwd, env: spawnEnv(env, globalConfig), extendEnv: true }),
		bytes,
	).pipe(Effect.mapError((cause) => GitFixtureError.make({ code: "io-failed", cwd, args: [...args], cause })));

/** One fixture git run that must succeed, as `read` reads its collected output. */
const gitRun = <A>(
	cwd: string,
	args: ReadonlyArray<string>,
	options: { readonly env?: Readonly<Record<string, string>>; readonly globalConfig?: string } | undefined,
	bytes: boolean,
	read: (result: Collected) => A,
): Effect.Effect<A, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.flatMap(spawnGit(cwd, args, options?.env, options?.globalConfig, bytes), (result) =>
		result.exitCode === 0
			? Effect.succeed(read(result))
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

/** One fixture git run that must succeed: its stdout without the trailing newline. */
const gitOut = (
	cwd: string,
	args: ReadonlyArray<string>,
	options?: { readonly env?: Readonly<Record<string, string>>; readonly globalConfig?: string },
): Effect.Effect<string, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> =>
	gitRun(cwd, args, options, false, (result) => result.stdout.trimEnd());

/** One fixture git run that must succeed: its stdout as the bytes git wrote, nothing trimmed. */
const gitOutBytes = (
	cwd: string,
	args: ReadonlyArray<string>,
	options?: { readonly env?: Readonly<Record<string, string>>; readonly globalConfig?: string },
): Effect.Effect<Uint8Array, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> =>
	gitRun(cwd, args, options, true, (result) => result.bytes ?? new Uint8Array(0));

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

/** `GitFixture.makeRemote`, whose overloads narrow the answer to `NetworkRemote` under `network: true`. */
const makeRemote = SpanVeil.unveiled(
	Effect.fn("effected.git.GitFixture.makeRemote")(function* (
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
		const globalConfig = yield* inside(path, root, `${name}.gitconfig`);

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
					...(options.network === true ? [fs.remove(globalConfig, { force: true })] : []),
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

		const head = SpanVeil.unveiled(
			Effect.fn("effected.git.LocalRemote.head")(function* (branch = "main") {
				return yield* run(gitOut(bare, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`]));
			}, veiled),
		);

		/** Commits `more` (less `remove`) on the seed work tree's checked-out `branch` and pushes it: the new tip. */
		const commitAndPush = Effect.fnUntraced(function* (
			branch: string,
			more: Readonly<Record<string, string | Uint8Array>>,
			message: string,
			remove: ReadonlyArray<string>,
		) {
			yield* writeFiles(more);
			for (const relative of remove) {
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

		const push = SpanVeil.unveiled(
			Effect.fn("effected.git.LocalRemote.push")(function* (
				more: Readonly<Record<string, string | Uint8Array>>,
				message: string,
				pushOptions: LocalRemotePushOptions = {},
			) {
				const branch = pushOptions.branch ?? "main";
				const exists = yield* run(spawnGit(seed, ["rev-parse", "--verify", "-q", `refs/heads/${branch}`]));
				yield* run(
					gitOut(seed, exists.exitCode === 0 ? ["checkout", "-q", branch] : ["checkout", "-q", "-b", branch, "main"]),
				);
				return yield* commitAndPush(branch, more, message, pushOptions.remove ?? []);
			}, veiled),
		);

		const advance = SpanVeil.unveiled(
			Effect.fn("effected.git.LocalRemote.advance")(function* (
				branch: string,
				more: Readonly<Record<string, string | Uint8Array>>,
				message: string,
				advanceOptions: { readonly remove?: ReadonlyArray<string> } = {},
			) {
				// The bare repository's tip, not the seed's copy of the branch: anything may have pushed since. A branch the
				// remote lacks fails the fetch. The seed work tree is clean between calls, so the forced checkout loses nothing.
				const tracking = `refs/remotes/origin/${branch}`;
				yield* run(gitOut(seed, ["fetch", "-q", "origin", `+refs/heads/${branch}:${tracking}`]));
				yield* run(gitOut(seed, ["checkout", "-q", "-f", "-B", branch, tracking]));
				return yield* commitAndPush(branch, more, message, advanceOptions.remove ?? []);
			}, veiled),
		);

		const remote = {
			url,
			path: bare,
			seedHead,
			head,
			push: (more, message, pushOptions) => Semaphore.withPermits(lane, 1)(push(more, message, pushOptions)),
			advance: (branch, more, message, advanceOptions) =>
				Semaphore.withPermits(lane, 1)(advance(branch, more, message, advanceOptions)),
		} satisfies LocalRemote;
		if (options.network !== true) return remote;
		// git writes the file, so the subsection is quoted and escaped as git's own parser expects, whatever the path.
		const networkUrl = `https://example.invalid/${encodeURIComponent(name)}.git`;
		yield* run(gitOut(root, ["config", "--file", globalConfig, `url.${url}.insteadOf`, networkUrl]));
		yield* run(gitOut(root, ["config", "--file", globalConfig, "protocol.file.allow", "always"]));
		return { ...remote, networkUrl, globalConfig } satisfies NetworkRemote;
	}, veiled),
);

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
	 * The fixture's variables alone, which fix identity as well as isolate: every commit made under them has the
	 * fixture's author, committer and date. They remove nothing, so spread over `process.env` inside a git hook they
	 * still inherit its `GIT_DIR` and `GIT_INDEX_FILE`; build a whole environment with
	 * `GitFixture.envOver(process.env)` instead.
	 *
	 * In full, the isolated environment every fixture git process runs under, as plain variables: global and system
	 * config ignored (`GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_NOSYSTEM=1`), a fixed author and committer identity and date
	 * (2001-01-01T00:00:00Z, so a commit's SHA depends on its content alone), prompts off, `LC_ALL=C`, proxies cleared,
	 * an ssh that reads no host config (`-F /dev/null`) and never prompts, and per-process config through
	 * `GIT_CONFIG_COUNT`: `protocol.file.allow=always`, no signing, `main` as the initial branch, no detached-head
	 * advice, and no host ignore or attributes file. Only the `file` transport is allowed
	 * (`GIT_ALLOW_PROTOCOL=file`), so nothing a test runs reaches the network; `GitFixture.runOptionsWith` widens it.
	 *
	 * @remarks
	 * `protocol.file.allow` travels in the environment, not in a repository's config, because git does not pass a
	 * superproject's own config to a submodule add's internal clone, and refuses a `file://` submodule remote by
	 * default. The environment entries reach that clone; a `git config protocol.file.allow always` in the superproject
	 * does not.
	 */
	static readonly env: Readonly<Record<string, string>> = FIXTURE_ENV;

	/**
	 * A whole environment for a git process the test starts itself: `base` with the host variables the fixture's own
	 * spawns remove taken out, then `GitFixture.env` over it. The removed variables are git's repository variables (a
	 * hook's `GIT_DIR`, `GIT_INDEX_FILE`, `GIT_PREFIX` and the rest, which `runOptions` and `layerIsolated` unset for
	 * `Git`'s own spawns too) and the ones that pick another ssh, transport allow-list, editor, pager, template
	 * directory or exec path. Entries of `base` whose value is `undefined` are dropped, so `process.env` passes as it
	 * is.
	 *
	 * @remarks
	 * The result carries the fixture's fixed author, committer and date, as `GitFixture.env` does. A test that hands
	 * the environment to its own spawn, or to code under test that spawns git, gets the same isolation as
	 * `GitFixture.git`, from inside a hook or not.
	 *
	 * @example
	 * ```ts
	 * import { GitFixture } from "@effected/git/testing";
	 * import { execFileSync } from "node:child_process";
	 *
	 * // A hook's GIT_DIR in process.env no longer redirects the setup git.
	 * execFileSync("git", ["init", "-q", "/tmp/fixture"], { env: GitFixture.envOver(process.env) });
	 * ```
	 *
	 * With `{ strict: true }` every inherited `GIT_*` variable and every proxy variable is dropped too, so no host
	 * setting of either kind survives unless `GitFixture.env` sets it itself (see `GitEnvOverOptions`).
	 *
	 * @param base - The environment to start from, usually `process.env`.
	 * @param options - Whether to drop every inherited `GIT_*` and proxy variable; see `GitEnvOverOptions`.
	 */
	static envOver(
		base: Readonly<Record<string, string | undefined>>,
		options?: GitEnvOverOptions,
	): Record<string, string> {
		const strict = options?.strict === true;
		// SPAWN_ENV is the fixture spawns' own: each removed host variable as `undefined`, then FIXTURE_ENV.
		const kept = strict
			? Object.fromEntries(Object.entries(base).filter(([name]) => !name.startsWith("GIT_") && !PROXY_NAME.test(name)))
			: base;
		const env: Record<string, string> = {};
		for (const [name, value] of Object.entries({ ...kept, ...SPAWN_ENV })) {
			if (value !== undefined) env[name] = value;
		}
		return env;
	}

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
	 * `GitFixture.runOptions` with `options` applied: a wider or lifted transport allow-list (`allowProtocol`) for a
	 * test that must speak `https` or `ssh` to a loopback server, and a user-scope config file (`globalConfig`) for a
	 * test of a read that keeps only the user's own settings. With no options it is `runOptions` itself.
	 *
	 * @remarks
	 * The fixture allows the `file` transport alone (`GIT_ALLOW_PROTOCOL=file`), so a remote a test derives by mistake
	 * never reaches a real host: a checkout declared only as `owner/name` that the code under test expands to
	 * `https://github.com/owner/name` fails with `transport 'https' not allowed` instead of cloning from GitHub. Widen
	 * it deliberately, for the one suite that needs it, and bind the layer to a `const` once, as in the example.
	 *
	 * `globalConfig` names the file git reads as the global scope, which the fixture otherwise points at `/dev/null`.
	 * Write it into the test's own temporary directory; the system scope stays off.
	 *
	 * Throws a `RangeError` for an `allowProtocol` entry that is empty or holds a `:` or whitespace, and for an empty
	 * `globalConfig`.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect, FileSystem, Layer, Path } from "effect";
	 *
	 * // A user-scope config the code under test should see as `global`, written before the read.
	 * const program = Effect.gen(function* () {
	 *   const fs = yield* FileSystem.FileSystem;
	 *   const path = yield* Path.Path;
	 *   const dir = yield* fs.makeTempDirectoryScoped();
	 *   const globalConfig = path.join(dir, "gitconfig");
	 *   yield* fs.writeFileString(globalConfig, "[user]\n\tsigningkey = ABC\n");
	 *   const git = yield* Git;
	 *   return yield* Git.withRunOptions(git.configListWithScope(dir), GitFixture.runOptionsWith({ globalConfig }));
	 * });
	 * Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(Layer.provideMerge(Git.layer, NodeServices.layer))));
	 * ```
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Layer } from "effect";
	 *
	 * // A suite that talks to a loopback http server: file and http, nothing else.
	 * const HttpLayer = Layer.mergeAll(
	 *   Git.layer,
	 *   Git.layerRunOptions(GitFixture.runOptionsWith({ allowProtocol: ["file", "http"] })),
	 * ).pipe(Layer.provideMerge(NodeServices.layer));
	 * ```
	 */
	static runOptionsWith(options?: GitFixtureOptions): {
		readonly env: Readonly<Record<string, string>>;
		readonly unset: ReadonlyArray<string>;
	} {
		return fixtureRunOptions(options);
	}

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
	 * `GitFixture.layer` with a scratch home: every `Git` member runs under the fixture's environment, with `HOME` and
	 * `XDG_CONFIG_HOME` pointed at an empty temporary directory the layer creates and removes when its scope closes.
	 * For a test of code that runs the real `Git` service, so what git reports does not depend on the machine it runs
	 * on.
	 *
	 * @remarks
	 * The real `Git` layer's processes inherit the test process's environment. Without isolation they read the
	 * developer's global and system config and the default excludes and attributes files under `XDG_CONFIG_HOME`, so an
	 * `untracked` or `checkIgnore` result, and any report stored from it, differs between machines.
	 * `GitFixture.layer` already turns the global and system config off (`GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` at
	 * `/dev/null`, `GIT_CONFIG_NOSYSTEM=1`) and points `core.excludesFile` and `core.attributesFile` at `/dev/null`;
	 * this layer also gives git a home with nothing in it, for anything that reads one directly.
	 *
	 * It applies the whole fixture environment, not only the scratch home: the fixed author, committer and date
	 * (`GitFixture.env`), and the `file` transport alone (`GIT_ALLOW_PROTOCOL=file`), so a test of code that clones or
	 * fetches over `https` or `ssh` is refused here. It also unsets git's repository variables (a hook's `GIT_DIR`,
	 * `GIT_INDEX_FILE`) for every spawn, as `runOptions` does.
	 *
	 * Requires `FileSystem` for the directory, and fails with a `PlatformError` when the temporary directory cannot be
	 * created. A value: provide it once per suite, beside `Git.layer`.
	 *
	 * **Never merge it with another run-options layer.** Merged side by side, as in
	 * `Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions({ env }))`, both are built from the same ambient
	 * run options and provide two values for one key, so one silently replaces the other: the extra `env` is lost, or
	 * the isolation is, and git reads the machine's global config with nothing failing. Use
	 * `GitFixture.layerIsolatedWith({ env })`, or provide one layer to the other, which merges:
	 * `Git.layerRunOptions({ env }).pipe(Layer.provide(GitFixture.layerIsolated))`.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Layer } from "effect";
	 *
	 * const RealGit = Layer.mergeAll(Git.layer, GitFixture.layerIsolated).pipe(Layer.provideMerge(NodeServices.layer));
	 * ```
	 */
	static readonly layerIsolated: Layer.Layer<never, PlatformError.PlatformError, FileSystem.FileSystem> =
		isolatedLayer();

	/**
	 * `GitFixture.layerIsolated` with run options of the test's own installed in the same layer: extra environment
	 * variables, config entries, a timeout or untrusted mode, and the fixture's `allowProtocol` and `globalConfig`.
	 * Isolation is kept: the scratch home, global and system config off, and every key of `GitFixture.env` keep the
	 * fixture's value over an `env` entry of the same name (see `GitFixtureIsolatedOptions`).
	 *
	 * @remarks
	 * Use it instead of `Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions(options))`, which silently loses
	 * one of the two (see `layerIsolated`). Each call builds a new layer with its own scratch home, so bind it to a
	 * `const` once per suite. Requires `FileSystem`, and fails with a `PlatformError` when the home cannot be created.
	 * Throws a `RangeError` where `runOptionsWith` does.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Layer } from "effect";
	 *
	 * // Isolated, and every git process also sees GIT_LFS_SKIP_SMUDGE=1.
	 * const Isolated = GitFixture.layerIsolatedWith({ env: { GIT_LFS_SKIP_SMUDGE: "1" } });
	 * const RealGit = Layer.mergeAll(Git.layer, Isolated).pipe(Layer.provideMerge(NodeServices.layer));
	 * ```
	 *
	 * @param options - The run options to add and the fixture's own options; see `GitFixtureIsolatedOptions`.
	 */
	static layerIsolatedWith(
		options: GitFixtureIsolatedOptions,
	): Layer.Layer<never, PlatformError.PlatformError, FileSystem.FileSystem> {
		return isolatedLayer(options);
	}

	/**
	 * A plain directory outside any repository, for a test of what code does where git finds no repository: a scoped
	 * temporary `root` holding an empty `cwd`, and run options that set `GIT_CEILING_DIRECTORIES` to `root`, so git
	 * started in `cwd` never walks up into a repository that holds the temporary directory. Both directories are removed
	 * when the scope closes.
	 *
	 * @remarks
	 * The run options are `GitFixture.runOptions` with `HOME` and `XDG_CONFIG_HOME` at `root` too, so the answer does
	 * not depend on the machine. They are a value for `Git.withRunOptions`, not a layer: the directory exists only
	 * inside the scope that made it. `root` is a physical path (symbolic links resolved).
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect, Layer } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const { cwd, runOptions } = yield* GitFixture.outsideRepository;
	 *   const git = yield* Git;
	 *   // Fails with NotARepositoryError, whatever repository the temporary directory lives in.
	 *   return yield* Effect.flip(Git.withRunOptions(git.repoRoot(cwd), runOptions));
	 * });
	 *
	 * Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(Layer.provideMerge(Git.layer, NodeServices.layer))));
	 * ```
	 */
	static readonly outsideRepository: Effect.Effect<
		OutsideRepository,
		PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path | Scope.Scope
	> = outsideRepository;

	/**
	 * `Git.layerRunOptions(GitFixture.runOptionsWith(options))`: the fixture's environment with a user-scope config
	 * file (`globalConfig`) or a wider transport allow-list (`allowProtocol`), as a layer to compose beside
	 * `Git.layer` in place of `GitFixture.layer`. With `beforeSpawn` it also runs that effect just before each git
	 * process a `Git` member starts (see `GitFixtureLayerOptions`). Each call builds a new layer, so bind it to a name
	 * once per suite or per test rather than calling it at every provide. Throws a `RangeError` where `runOptionsWith`
	 * does.
	 *
	 * @remarks
	 * `GitFixture.layer` itself keeps `GIT_CONFIG_GLOBAL=/dev/null`; only this layer, with `globalConfig`, points git
	 * at a user-scope file. The usual file is a {@link NetworkRemote}'s `globalConfig`, which lets strict untrusted
	 * mode clone the remote by its network-looking address. A run-options layer read by every `Git` member, it can be
	 * provided to one test's program after the remote exists, over a `Git` built once for the suite.
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect, FileSystem, Layer } from "effect";
	 *
	 * const TestLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));
	 *
	 * // Clone under strict untrusted mode, by an https address the fixture rewrites to its bare repository.
	 * const program = Effect.gen(function* () {
	 *   const fs = yield* FileSystem.FileSystem;
	 *   const dir = yield* fs.makeTempDirectoryScoped();
	 *   const remote = yield* GitFixture.makeRemote(dir, { "README.md": "hello\n" }, { network: true });
	 *   const git = yield* Git;
	 *   yield* Git.withRunOptions(git.clone(dir, { url: remote.networkUrl, directory: "checkout" }), {
	 *     untrusted: true,
	 *   }).pipe(Effect.provide(GitFixture.layerWith({ globalConfig: remote.globalConfig })));
	 * });
	 *
	 * Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(TestLayer)));
	 * ```
	 *
	 * @example
	 * ```ts
	 * import * as NodeServices from "@effect/platform-node/NodeServices";
	 * import { Git } from "@effected/git";
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect, FileSystem, Layer, Path } from "effect";
	 *
	 * const TestLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));
	 *
	 * // Compare-then-act code under test: commit only when the tree is still clean.
	 * const commitIfClean = (cwd: string) =>
	 *   Effect.gen(function* () {
	 *     const git = yield* Git;
	 *     const changes = yield* git.workingChanges(cwd);
	 *     if (changes.length === 0) yield* git.commit(cwd, "release", { allowEmpty: true });
	 *   });
	 *
	 * // Write a file after the comparison, just before the commit process starts.
	 * const program = Effect.gen(function* () {
	 *   const fs = yield* FileSystem.FileSystem;
	 *   const path = yield* Path.Path;
	 *   const dir = yield* fs.makeTempDirectoryScoped();
	 *   yield* GitFixture.git(dir, ["init", "-q"]);
	 *   let ran = 0;
	 *   const beforeSpawn = (argv: ReadonlyArray<string>) =>
	 *     argv.includes("commit")
	 *       ? Effect.orDie(fs.writeFileString(path.join(dir, "late.txt"), "late\n")).pipe(
	 *           Effect.andThen(
	 *             Effect.sync(() => {
	 *               ran += 1;
	 *             }),
	 *           ),
	 *         )
	 *       : Effect.void;
	 *   yield* commitIfClean(dir).pipe(Effect.provide(GitFixture.layerWith({ beforeSpawn })));
	 *   console.log(ran);
	 *   // => 1
	 * });
	 *
	 * Effect.runPromise(program.pipe(Effect.scoped, Effect.provide(TestLayer)));
	 * ```
	 */
	static layerWith(options?: GitFixtureLayerOptions): Layer.Layer<never> {
		const runOptions = Git.layerRunOptions(fixtureRunOptions(options));
		return options?.beforeSpawn === undefined
			? runOptions
			: Layer.merge(runOptions, Layer.succeed(CurrentBeforeSpawn, options.beforeSpawn));
	}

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
	 *
	 * @example
	 * ```ts
	 * import { GitFixture } from "@effected/git/testing";
	 * import { Effect, Option } from "effect";
	 *
	 * // Only the members the assertion is about: the program's remoteUrl reads leave no trace to filter out.
	 * const recorder = GitFixture.recorder({ members: ["lsFiles", "checkIgnore"] });
	 * const TestGit = recorder.layerTest({
	 *   remoteUrl: () => Effect.succeed(Option.some("https://example.com/repo.git")),
	 *   lsFiles: () => Effect.succeed([]),
	 *   checkIgnore: () => Effect.succeed([]),
	 * });
	 * // after running the program under TestGit:
	 * console.log(recorder.calls.map((call) => call.member));
	 * ```
	 *
	 * @param options - Which members to record; every member when absent. See `GitRecorderOptions`.
	 */
	static readonly recorder: (options?: GitRecorderOptions) => GitRecorder = makeRecorder;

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
	 *
	 * @remarks
	 * `options.env` adds variables to that one run, such as a `GIT_INDEX_FILE` that points a step at another index.
	 * The fixture's own variables win over it: a test cannot lift `GIT_ALLOW_PROTOCOL`, the identity or the config
	 * entries this way (`GitFixture.runOptionsWith` widens the transport allow-list for the `Git` members).
	 * `options.globalConfig` is the one pin a step may replace: the user-scope config file it reads and writes
	 * (`git config --global`) in place of `/dev/null`, as `GitFixture.runOptionsWith({ globalConfig })` does for the
	 * `Git` members.
	 *
	 * @example
	 * ```ts
	 * import { GitFixture } from "@effected/git/testing";
	 *
	 * // Stage into a scratch index, leaving the checkout's own index alone.
	 * const staged = GitFixture.git("/work/repo", ["add", "--", "notes.md"], {
	 *   env: { GIT_INDEX_FILE: "/tmp/scratch-index" },
	 * });
	 * ```
	 */
	static readonly git: (
		cwd: string,
		args: ReadonlyArray<string>,
		options?: { readonly env?: Readonly<Record<string, string>>; readonly globalConfig?: string },
	) => Effect.Effect<string, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.git.GitFixture.git")(gitOut, veiled),
	);

	/**
	 * `GitFixture.git` answering stdout as the bytes git wrote: nothing is trimmed and nothing decoded. For a
	 * byte-exact comparison (`cat-file blob`, a `diff --binary` patch, a file whose trailing newlines matter), where
	 * `git`'s trimmed text cannot say what was there. Same environment, options and failure.
	 *
	 * @example
	 * ```ts
	 * import { GitFixture } from "@effected/git/testing";
	 *
	 * // The blob exactly as stored, trailing newlines included.
	 * const blob = GitFixture.gitBytes("/work/repo", ["cat-file", "blob", "HEAD:notes.md"]);
	 * ```
	 */
	static readonly gitBytes: (
		cwd: string,
		args: ReadonlyArray<string>,
		options?: { readonly env?: Readonly<Record<string, string>>; readonly globalConfig?: string },
	) => Effect.Effect<Uint8Array, GitFixtureError, ChildProcessSpawner.ChildProcessSpawner> = SpanVeil.unveiled(
		Effect.fn("effected.git.GitFixture.gitBytes")(gitOutBytes, veiled),
	);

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
	) => Effect.Effect<readonly [A, ReadonlyArray<GitSpawn>], E | GitFixtureError, R | FileSystem.FileSystem> = (
		effect,
		options,
	) => SpanVeil.unveil(recordSpawns(effect, options));

	/**
	 * Builds `<dir>/<name>.git`, a bare repository on `main` holding `files` in one commit, and returns it as a
	 * `LocalRemote`, or with `options.network` a `NetworkRemote`. `dir` is created when missing.
	 *
	 * @remarks
	 * Commits are made in a work tree at `<dir>/<name>-seed` and pushed over the `file` transport. Both directories
	 * are removed when the scope closes, failure or not; `dir` itself is the caller's. A `files` key is a path relative
	 * to the repository root; one that is absolute or climbs out of it dies as a defect.
	 */
	static makeRemote(
		dir: string,
		files: Readonly<Record<string, string | Uint8Array>>,
		options: MakeRemoteOptions & { readonly network: true },
	): Effect.Effect<
		NetworkRemote,
		GitFixtureError,
		ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
	>;
	static makeRemote(
		dir: string,
		files: Readonly<Record<string, string | Uint8Array>>,
		options?: MakeRemoteOptions,
	): Effect.Effect<
		LocalRemote,
		GitFixtureError,
		ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
	>;
	static makeRemote(
		dir: string,
		files: Readonly<Record<string, string | Uint8Array>>,
		options?: MakeRemoteOptions,
	): Effect.Effect<
		LocalRemote | NetworkRemote,
		GitFixtureError,
		ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path | Scope.Scope
	> {
		return makeRemote(dir, files, options);
	}
}
