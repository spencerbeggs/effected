import type { GitCommandError, NotARepositoryError, UnknownRefError } from "@effected/git";
import { Git } from "@effected/git";
import type * as Config from "effect/Config";
import * as Context from "effect/Context";
import { SecureRandom } from "effect/crypto";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import { ChildProcessSpawner } from "effect/process";
import type * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import type { ActionEnvironmentError } from "./ActionEnvironment.js";
import { ActionEnvironment } from "./ActionEnvironment.js";
import { ActionLogger } from "./ActionLogger.js";
import type { ActionManifestInput } from "./ActionManifestInput.js";
import type { ActionOutputError } from "./ActionOutputs.js";
import { ActionOutputs } from "./ActionOutputs.js";
import type { ActionStateError } from "./ActionState.js";
import { ActionState } from "./ActionState.js";
import type { CheckoutError } from "./CheckoutError.js";
import { CheckoutResult } from "./CheckoutResult.js";
import { classify } from "./internal/checkout/classify.js";
import { CredentialRecord, remove } from "./internal/checkout/credentials.js";
import { declarations, readInputs } from "./internal/checkout/inputs.js";
import { show } from "./internal/checkout/show.js";
import { getSource } from "./internal/checkout/source.js";
import { logFailure } from "./internal/failureOutput.js";
import { unstubbed } from "./internal/unstubbed.js";

const Sha = Schema.String;

/**
 * What to check out: a tagged union naming the ref the working tree lands on.
 *
 * @remarks
 * `Event` is the workflow's own `GITHUB_REF` at `GITHUB_SHA`; `Default` is the
 * repository's default branch. `Ref` takes a raw ref exactly as the `ref` input
 * of the stock checkout action does. Every member that names something movable
 * may pin it with `commit`.
 *
 * @public
 */
export const CheckoutRef = Schema.TaggedUnion({
	Event: {},
	Default: {},
	Branch: { name: Schema.String, commit: Schema.optionalKey(Sha) },
	Tag: { name: Schema.String, commit: Schema.optionalKey(Sha) },
	Commit: { sha: Sha },
	PullRequest: {
		number: Schema.Number,
		kind: Schema.Literals(["merge", "head"]),
		commit: Schema.optionalKey(Sha),
	},
	Ref: { ref: Schema.String, commit: Schema.optionalKey(Sha) },
});

/**
 * The ref a checkout lands on.
 *
 * @public
 */
export type CheckoutRef = typeof CheckoutRef.Type;

/**
 * How a checkout authenticates: a token, or an SSH key.
 *
 * @remarks
 * `Ssh` defaults `strict` to `true` and `user` to `"git"`. Its optional `token`
 * is configured beside the key, as the stock checkout's is: the extraheader
 * then authenticates any `https` remote of the same server, such as a
 * submodule's. Every secret is a `Redacted<string>`.
 *
 * @public
 */
export const CheckoutAuth = Schema.TaggedUnion({
	Token: { token: Schema.Redacted(Schema.String) },
	Ssh: {
		key: Schema.Redacted(Schema.String),
		knownHosts: Schema.optionalKey(Schema.String),
		strict: Schema.optionalKey(Schema.Boolean),
		user: Schema.optionalKey(Schema.String),
		token: Schema.optionalKey(Schema.Redacted(Schema.String)),
	},
});

/**
 * How a checkout authenticates.
 *
 * @public
 */
export type CheckoutAuth = typeof CheckoutAuth.Type;

/**
 * Everything {@link CheckoutShape.checkout} accepts.
 *
 * @remarks
 * Defaults: `ref` is `Event` when `repository` is the workflow's own
 * (case-insensitive), else `Default`; `path` `"."`; `credentials` `"job"`;
 * `clean` true; `depth` 1; `fetchTags` false; `sparse.cone` true; `lfs` false;
 * `submodules` false; `safeDirectory` true; `serverUrl` the runner's
 * `GITHUB_SERVER_URL` or `https://github.com` (an empty one counts as omitted);
 * `stateKey` `"effected-checkout"`; `retry` three attempts 10 to 20 seconds
 * apart.
 *
 * @public
 */
export interface CheckoutOptions {
	/** The repository to check out; the workflow's own when omitted. */
	readonly repository?: { readonly owner: string; readonly name: string };
	/** What to check out. */
	readonly ref?: CheckoutRef;
	/** The directory to check out into, relative to the workspace. */
	readonly path?: string;
	/** How to authenticate. */
	readonly auth: CheckoutAuth;
	/**
	 * Where the credential lives afterwards: for the job, for the action's own run, or nowhere. Under `"job"` and
	 * `"action"` both the token (through `includeIf`) and an SSH key's `core.sshCommand` are persisted in the
	 * repository and its submodules, so later git authenticates either way; `"action"` removes them when the scope
	 * closes.
	 */
	readonly credentials?: "job" | "action" | "none";
	/** Whether to clean the target directory first. */
	readonly clean?: boolean;
	/** The fetch depth, or `"full"` for all history. */
	readonly depth?: number | "full";
	/** Whether to fetch tags. */
	readonly fetchTags?: boolean;
	/** A partial-clone filter, such as `blob:none`. */
	readonly filter?: string;
	/** A sparse checkout. */
	readonly sparse?: { readonly patterns: ReadonlyArray<string>; readonly cone?: boolean };
	/** Whether to fetch Git LFS objects. */
	readonly lfs?: boolean;
	/** Whether to check out submodules, and whether recursively. */
	readonly submodules?: boolean | "recursive";
	/** Whether to mark the checkout a git `safe.directory`. */
	readonly safeDirectory?: boolean;
	/**
	 * The GitHub server URL: an absolute `http` or `https` URL, such as `https://ghe.example.com`. One without a scheme
	 * fails {@link CheckoutServerUrlError}.
	 */
	readonly serverUrl?: string;
	/** The remote URL to use instead of one derived from `serverUrl` and `repository`. */
	readonly remoteUrl?: string;
	/** Permits checking out fork pull request code from a privileged event. */
	readonly allowUnsafePrCheckout?: boolean;
	/**
	 * The state key the cleanup phase reads back. The runner keeps one value per key, so give each `"job"` checkout
	 * of a different path its own key, and call `cleanup({ stateKey })` for each; a second one under a key
	 * already in use fails `CheckoutStateKeyInUseError` before it writes anything.
	 */
	readonly stateKey?: string;
	/**
	 * How the network steps retry: the remote listing, the fetch and the LFS fetch. Three attempts with a random 10
	 * to 20 second delay between them by default, as the stock checkout action retries. A refused call, a missing ref
	 * and refused credentials are never retried, whatever the schedule: a credential the remote refused fails
	 * `CheckoutAuthError` on the first attempt of the listing, the fetch or the LFS fetch. The one exception is a bare
	 * HTTP 403, which GitHub also answers when it is throttling: it is retried, and fails `CheckoutAuthError` only
	 * once the retries are spent.
	 *
	 * @remarks
	 * `Schedule.recurs(0)` attempts each step once, so a test of a failing remote ends at the first failure instead
	 * of waiting out the delays. A bundle test runs the built action as a child process, where nothing outside the
	 * action can reach this option: an action that wants such a test reads the schedule from one of its own inputs
	 * and passes it here.
	 *
	 * @example
	 * ```ts
	 * import { Checkout } from "@effected/github-actions";
	 * import { Effect, Schedule } from "effect";
	 *
	 * const program = Effect.scoped(
	 *   Effect.gen(function* () {
	 *     const checkout = yield* Checkout;
	 *     return yield* checkout.checkout({ ...(yield* Checkout.fromInputs()), retry: Schedule.recurs(0) });
	 *   }),
	 * );
	 * ```
	 */
	readonly retry?: Schedule.Schedule<unknown, unknown>;
}

/**
 * Everything {@link CheckoutShape.checkout} can fail with: the checkout's own
 * {@link CheckoutError} classes, git's failures, and the runner's.
 *
 * @remarks
 * Match it coarsely with {@link Checkout.classify} rather than on `_tag`
 * strings, and print it with {@link Checkout.show}.
 *
 * Whose words a member's `message` is in:
 *
 * - The kit's own, built from the options and the checkout's state alone:
 *   every {@link CheckoutError} member but one, and `ActionStateError` and
 *   `ActionEnvironmentError`. {@link CheckoutDefaultBranchError}'s `message`
 *   is one of them: its `detail`, git's stderr when the listing failed, stays
 *   off it, and its `messageWithOutput()` renders it on request.
 * - {@link CheckoutAuthError}'s `detail` is a fixed phrase: one git or ssh
 *   prints on a refusal, or the kit's own.
 * - `GitCommandError`'s `message` names the arguments, the working directory
 *   and the exit code, never what git printed: that stays on its `stderr` and
 *   `detail`, which `messageWithOutput()` renders on request. Its `display` is
 *   `@effected/git`'s own words. A step that fails with one writes git's text,
 *   scrubbed, beneath its red line in the step log.
 * - `NotARepositoryError` and `UnknownRefError` are `@effected/git`'s words
 *   with the working directory in them, and `PlatformError` is the platform's,
 *   with a path and the operating system's description.
 *
 * The token, and its base64 basic credential, are removed from git's text in
 * these errors before `checkout` fails with them, so neither reaches a
 * consumer through one.
 *
 * @public
 */
export type CheckoutFailure =
	| CheckoutError
	| GitCommandError
	| NotARepositoryError
	| UnknownRefError
	| ActionStateError
	| ActionEnvironmentError
	| PlatformError.PlatformError;

/**
 * What a caller can do about a checkout failure, as {@link Checkout.classify}
 * reads it.
 *
 * @remarks
 * - `"notFound"`: the ref, the repository or its default branch does not
 *   exist on the remote ({@link CheckoutRefNotFoundError},
 *   {@link CheckoutDefaultBranchError} whose `reason` is `"noHead"` or whose
 *   `access` is `"not-found"`, a `GitCommandError` whose `access` is
 *   `"not-found"`). Check the ref and the repository.
 * - `"commitMismatch"`: the ref no longer resolves to the pinned commit
 *   ({@link CheckoutCommitMismatchError}). The run is stale.
 * - `"auth"`: the remote refused the credentials ({@link CheckoutAuthError},
 *   a `GitCommandError` whose `access` is `"authentication"`). Check the token
 *   or key and its access to the repository; a host that hides a private
 *   repository from an unauthorized request answers this too.
 * - `"options"`: the options were refused before any git ran: a path outside
 *   the workspace, an unqualified ref pinned to a commit, a `serverUrl` with
 *   no scheme, a state key already in use, or fork pull request code under a
 *   privileged event. Fix the call.
 * - `"runner"`: the runner cannot do it: its git is too old, its own
 *   `GITHUB_SERVER_URL` is not a URL (a {@link CheckoutServerUrlError} whose
 *   `origin` is `"runner"`), or a runner variable, the action's state or the
 *   filesystem failed.
 * - `"git"`: git failed otherwise, an unreachable host included (a
 *   `GitCommandError`, or a {@link CheckoutDefaultBranchError} whose listing
 *   failed with an `access` of `"unreachable"` or none). Its `detail` says
 *   what git said.
 *
 * @public
 */
export type CheckoutFailureKind = "notFound" | "commitMismatch" | "auth" | "options" | "runner" | "git";

/**
 * The members of the {@link Checkout} service: `checkout` a repository, and
 * `cleanup` after a `"job"` checkout in the post entry.
 *
 * @public
 */
export interface CheckoutShape {
	/**
	 * Checks a repository out, in the stock checkout action's order: version
	 * check, unsafe pull request guard, directory preparation, `init`, auth,
	 * default branch, one fetch, ref verification, LFS, sparse set, checkout,
	 * submodules. Into a directory with no repository yet, the credentials are
	 * written before `init` instead, so the remote can be listed first (see
	 * below).
	 *
	 * @remarks
	 * Requires git 2.39.0 or later and fails {@link CheckoutGitTooOldError}
	 * before any other git runs.
	 *
	 * Every secret is masked first, and in this order a consumer may rely on:
	 * the token, its `x-access-token` basic credential and an SSH key are each
	 * registered with the runner's log filter before the phase heading is
	 * written and before any git runs, so no heading, step line or git
	 * transcript can be printed ahead of its mask. Both forms of the token are
	 * scrubbed from the git text a failure carries (see {@link CheckoutFailure}).
	 *
	 * The runner variables it reads, as `ActionEnvironment` serves them:
	 * `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_OWNER`, `GITHUB_REF`, `GITHUB_SHA`,
	 * `GITHUB_EVENT_NAME`, `GITHUB_WORKSPACE` and `RUNNER_TEMP`, each required;
	 * `GITHUB_EVENT_PATH`, required under `pull_request_target` and
	 * `workflow_run` (the unsafe pull request guard reads the payload) and read
	 * where present otherwise; and, where present, `GITHUB_SERVER_URL` (else
	 * `https://github.com`), `RUNNER_OS`, `HOME` (or `USERPROFILE`), and for an
	 * SSH key `PATH` (or `Path`), and on Windows `USERDOMAIN` and `USERNAME`,
	 * which an SSH key then requires. git itself runs in the process
	 * environment.
	 *
	 * An existing repository of the same remote is reused (lock files removed,
	 * `HEAD` detached, local and conflicting remote-tracking branches deleted,
	 * and with `clean` a `clean -ffdx` and `reset --hard HEAD`); any other
	 * directory has its contents deleted. The fetch, the default branch lookup
	 * and the LFS fetch are retried under `options.retry`, as the stock action
	 * retries them. Every git step runs under a 30 minute ceiling: a checkout
	 * after a partial-clone fetch, an LFS smudge or a clean of a big tree can
	 * take as long as a fetch.
	 *
	 * The credentials' lifetime is `options.credentials`: `"job"` saves what
	 * was written under `stateKey` before any fetch, for
	 * {@link CheckoutShape.cleanup} in the post step, refusing a second `"job"`
	 * checkout of another path under a key already in use; `"action"` removes
	 * it when the calling `Scope` closes, on success, failure or interruption,
	 * which is why `Scope` is this member's one requirement; `"none"` removes it
	 * before this returns. The temporary global config holding `safe.directory`
	 * is discarded when this returns, whatever the lifetime.
	 *
	 * The log is one phase, `Checkout <owner>/<name> @ <ref>`, with one step
	 * per phase of work; each step's detail is the git transcript.
	 *
	 * Everything the checkout learns about the remote comes from git, never
	 * from the GitHub API: at most one `git ls-remote --symref` of `HEAD` (and
	 * of the ref being checked out), authenticated, retried and run as the
	 * fetch is. The default branch is the remote's own `HEAD`; a remote that
	 * lists none fails {@link CheckoutDefaultBranchError}. A new repository's
	 * object format is the pinned commit's (40 hex characters SHA-1, 64
	 * SHA-256), else the listing's, read before `init` because git cannot fetch
	 * into a repository of the other format. A checkout that needs neither
	 * answer lists nothing: one naming a ref or a commit that either reuses an
	 * existing repository or pins a full commit, whose length settles the
	 * format.
	 */
	readonly checkout: (options: CheckoutOptions) => Effect.Effect<CheckoutResult, CheckoutFailure, Scope.Scope>;
	/**
	 * Runs the post-step cleanup of a `"job"` checkout: reads the record saved
	 * under `stateKey` and removes everything the checkout wrote.
	 *
	 * @remarks
	 * No saved record is a no-op. Removal covers the credentials file, the SSH
	 * files, `includeIf`, the extraheader, `core.sshCommand` and the submodules'
	 * `insteadOf`, with `safe.directory` handled for the repository as the stock
	 * post step does. It never fails: every failure, an unreadable record
	 * included, becomes a warning, so a post step cannot turn a green job red.
	 * It is uninterruptible, so a cancelled job cannot leave credentials behind.
	 */
	readonly cleanup: (options?: { readonly stateKey?: string }) => Effect.Effect<void>;
}

/**
 * What {@link Checkout.recording} returns: the layer to provide and the calls
 * it was asked to make.
 *
 * @public
 */
export interface RecordingCheckout {
	/** The double. */
	readonly layer: Layer.Layer<Checkout>;
	/** A snapshot of the options each `checkout` call passed, in call order. */
	readonly checkouts: () => ReadonlyArray<CheckoutOptions>;
	/** A snapshot of the options each `cleanup` call passed, in call order; `{}` for a call that passed none. */
	readonly cleanups: () => ReadonlyArray<{ readonly stateKey?: string }>;
}

const dies = unstubbed("Checkout.makeTest");

/**
 * The result {@link Checkout.recording} answers with when given none: the
 * options' repository (`acme/example` when they name none, the identity
 * `ActionEnvironment.layerTest` defaults to), a commit of forty zeros, the
 * options' path or `"."`, and the empty ref of a bare commit.
 */
const placeholderResult = (options: CheckoutOptions): CheckoutResult =>
	new CheckoutResult({
		ref: "",
		commit: "0000000000000000000000000000000000000000",
		path: options.path ?? ".",
		repository: options.repository ?? { owner: "acme", name: "example" },
	});

const make = Effect.gen(function* () {
	// Only these services are resolved here and provided to each call. The rest of the calling fiber's context (its
	// span, log level, `ActionEnvironment.withEnv` overrides, `Git.withRunOptions` and the retry policy) stays a
	// call-time lookup: capturing the whole build-time context and providing it per call would replace those with
	// whatever was current when the layer was built.
	const services = Context.pick(
		Git,
		FileSystem.FileSystem,
		Path.Path,
		ChildProcessSpawner.ChildProcessSpawner,
		SecureRandom.SecureRandom,
		ActionEnvironment,
		ActionOutputs,
		ActionState,
		ActionLogger,
	)(
		yield* Effect.context<
			| Git
			| FileSystem.FileSystem
			| Path.Path
			| ChildProcessSpawner.ChildProcessSpawner
			| SecureRandom.SecureRandom
			| ActionEnvironment
			| ActionOutputs
			| ActionState
			| ActionLogger
		>(),
	);
	return {
		checkout: (options) => Effect.provideContext(getSource(options), services),
		cleanup: (options) =>
			Effect.uninterruptible(
				Effect.gen(function* () {
					const state = yield* ActionState;
					const git = yield* Git;
					const record = yield* state.getOptional(options?.stateKey ?? "effected-checkout", CredentialRecord);
					if (Option.isSome(record)) yield* remove(record.value, git);
				}).pipe(Effect.provideContext(services)),
			).pipe(
				Effect.catch((error) => logFailure("Warn", `Checkout cleanup failed: ${error.message}`, error)),
				Effect.catchDefect((defect) => Effect.logWarning(`Checkout cleanup failed: ${String(defect)}`)),
			),
	} satisfies CheckoutShape;
});

/**
 * Checks a repository out the way the stock checkout action does, on `@effected/git`.
 *
 * @remarks
 * A service: {@link Checkout.layer} is the live one, and
 * {@link Checkout.layerTest} and {@link Checkout.recording} stand in for it
 * in a test, so a program that checks out can be tested without git. Reading
 * the stock action's inputs ({@link Checkout.fromInputs}), declaring them
 * ({@link Checkout.inputs}) and publishing a result
 * ({@link Checkout.writeOutputs}) need no service and stay statics.
 *
 * `ActionRuntime.layer` does not provide `Checkout`, because it needs `Git`:
 * hand `Checkout.layer` over `Git.layer` to `Action.run`, with
 * `Layer.provideMerge` instead of `Layer.provide` when the program uses `Git`
 * itself.
 *
 * @example
 * ```ts
 * import { Git } from "@effected/git";
 * import { Action, Checkout } from "@effected/github-actions";
 * import { Effect, Layer } from "effect";
 *
 * const program = Effect.scoped(
 *   Effect.gen(function* () {
 *     const checkout = yield* Checkout;
 *     const result = yield* checkout.checkout(yield* Checkout.fromInputs());
 *     yield* Checkout.writeOutputs(result);
 *   }),
 * );
 *
 * await Action.run(program, { layer: Checkout.layer.pipe(Layer.provide(Git.layer)) });
 * ```
 *
 * @public
 */
export class Checkout extends Context.Service<Checkout, CheckoutShape>()("@effected/github-actions/Checkout") {
	/**
	 * The live service, over real git.
	 *
	 * @remarks
	 * Resolves its requirements once, when the layer is built, and provides
	 * exactly those to each call. Everything else a call observes is read from
	 * the calling fiber's context at the call: the current span and log level,
	 * `ActionEnvironment.withEnv` overrides and `Git.withRunOptions`. A `Scope`
	 * comes from the caller too, for the `"action"` credential lifetime. It
	 * needs no HTTP client and no GitHub API client: the checkout talks to the
	 * remote through git alone.
	 *
	 * `ActionRuntime.layer` provides every requirement but `Git`: provide
	 * `Git.layer` beneath it.
	 */
	static readonly layer: Layer.Layer<
		Checkout,
		never,
		| Git
		| FileSystem.FileSystem
		| Path.Path
		| ChildProcessSpawner.ChildProcessSpawner
		| SecureRandom.SecureRandom
		| ActionEnvironment
		| ActionOutputs
		| ActionState
		| ActionLogger
	> = Layer.effect(this, make);

	/** A test double. Unstubbed members die rather than answering with a checkout that did not happen. */
	static readonly makeTest = (overrides: Partial<CheckoutShape> = {}): CheckoutShape => ({
		checkout: () => dies("checkout"),
		cleanup: () => dies("cleanup"),
		...overrides,
	});

	/** {@link Checkout.makeTest} behind `Layer.succeed`. */
	static readonly layerTest = (overrides: Partial<CheckoutShape> = {}): Layer.Layer<Checkout> =>
		Layer.succeed(Checkout, Checkout.makeTest(overrides));

	/**
	 * A double that records every call and answers each `checkout` with one
	 * fixed answer.
	 *
	 * @remarks
	 * A sibling of `layerTest` rather than a recording `layerTest`, following
	 * `ActionOutputs.recording`: the doubles here are override-and-die, and a
	 * recorder is a different contract. `answer` is a {@link CheckoutResult}
	 * to succeed with, or an error of `checkout`'s error channel to fail with.
	 * Without one every `checkout` succeeds with a **placeholder** result: the
	 * options' repository (`acme/example` when they name none, the identity
	 * `ActionEnvironment.layerTest` defaults to), a commit of forty zeros, the
	 * options' `path` or `"."`, and the empty `ref` of a bare commit. Pass a
	 * result whenever the code under test reads it. `cleanup` records and
	 * succeeds. Nothing touches git or the filesystem.
	 *
	 * For an answer that depends on the call, or differs between calls, use
	 * `layerTest({ checkout: ... })` instead.
	 *
	 * Each call returns a fresh journal and a fresh layer: bind the result to a
	 * `const` and provide its `layer` once.
	 *
	 * @example
	 * ```ts
	 * import { Checkout } from "@effected/github-actions";
	 * import { Effect, Redacted } from "effect";
	 *
	 * const recorder = Checkout.recording();
	 * const program = Effect.scoped(
	 *   Effect.gen(function* () {
	 *     const checkout = yield* Checkout;
	 *     yield* checkout.checkout({ auth: { _tag: "Token", token: Redacted.make("t") }, path: "repo" });
	 *     return recorder.checkouts().map((options) => options.path);
	 *   }),
	 * );
	 * Effect.runPromise(Effect.provide(program, recorder.layer)).then(console.log);
	 * // => ["repo"]
	 * ```
	 */
	static readonly recording = (answer?: CheckoutResult | CheckoutFailure): RecordingCheckout => {
		const checkouts: Array<CheckoutOptions> = [];
		const cleanups: Array<{ readonly stateKey?: string }> = [];
		const layer = Layer.succeed(Checkout, {
			checkout: (options) =>
				Effect.suspend(() => {
					checkouts.push(options);
					if (answer === undefined) return Effect.succeed(placeholderResult(options));
					return answer instanceof CheckoutResult ? Effect.succeed(answer) : Effect.fail(answer);
				}),
			cleanup: (options) =>
				Effect.sync(() => {
					cleanups.push(options?.stateKey === undefined ? {} : { stateKey: options.stateKey });
				}),
		});
		return { layer, checkouts: () => checkouts.slice(), cleanups: () => cleanups.slice() };
	};

	/**
	 * Reads {@link CheckoutOptions} from the action's inputs, on the stock
	 * checkout action's input surface, so an action can expose a
	 * checkout-compatible interface unchanged.
	 *
	 * @remarks
	 * Reads `repository`, `ref`, `token`, `ssh-key`, `ssh-known-hosts`,
	 * `ssh-strict`, `ssh-user`, `persist-credentials`, `path`, `clean`, `filter`,
	 * `sparse-checkout`, `sparse-checkout-cone-mode`, `fetch-depth`,
	 * `fetch-tags`, `show-progress` (read and ignored), `lfs`, `submodules`,
	 * `set-safe-directory`, `github-server-url` and `allow-unsafe-pr-checkout`,
	 * each as `<prefix><name>` when a prefix is given. `token` is required; a
	 * present `ssh-key` makes the auth `Ssh`, carrying the token beside the key.
	 *
	 * `persist-credentials` true is `"job"` and false `"none"`; `fetch-depth` at
	 * or below zero, or not a number, is `"full"`; `submodules` is `recursive`,
	 * `true` or else false. Every boolean reads as the stock action reads it:
	 * true only for a case-insensitive `true`, false for any other value, and
	 * an absent or empty input takes the stock action's in-code default, which
	 * for `persist-credentials` is false, not the manifest's `true` (on a
	 * runner an unsupplied input arrives as the manifest default, so only an
	 * explicit empty value meets the in-code one). `ref` is trimmed of ASCII
	 * whitespace only, so a leading BOM or NBSP survives as part of a `Ref`:
	 * empty is `Event` for the workflow's own repository and `Default`
	 * otherwise, a bare 40 or 64 hex value is a `Commit`, anything else a `Ref`.
	 *
	 * The `path` is not validated here; {@link CheckoutShape.checkout} refuses
	 * one that leaves the workspace.
	 */
	static readonly fromInputs = (options?: {
		readonly prefix?: string;
	}): Effect.Effect<CheckoutOptions, Config.ConfigError | ActionEnvironmentError, ActionEnvironment> =>
		readInputs(options?.prefix ?? "");

	/**
	 * Declares the action inputs {@link Checkout.fromInputs} reads, with the
	 * stock checkout action's descriptions and defaults, for an author to merge
	 * into `action.yml`.
	 */
	static readonly inputs = (options?: { readonly prefix?: string }): Readonly<Record<string, ActionManifestInput>> =>
		Object.fromEntries(declarations.map(([name, input]) => [`${options?.prefix ?? ""}${name}`, input]));

	/**
	 * What a caller can do about a checkout failure: one of the closed set
	 * {@link CheckoutFailureKind}, for every member of {@link CheckoutFailure}.
	 *
	 * @remarks
	 * Total and pure. A `GitCommandError` is classified by its `access` field
	 * when git's output named a refusal (`"authentication"` is `"auth"`,
	 * `"not-found"` is `"notFound"`, `"unreachable"` is `"git"`), else `"git"`.
	 * A {@link CheckoutDefaultBranchError} reads the same `access` when the
	 * listing failed with one, else its `reason`: `"noHead"` is `"notFound"`,
	 * `"listingFailed"` is `"git"`. A {@link CheckoutServerUrlError} reads its
	 * `origin`: the caller's `serverUrl` is `"options"`, the runner's
	 * `GITHUB_SERVER_URL` is `"runner"`. Recover from one class with
	 * `Effect.catchTag`; map the whole channel with this.
	 *
	 * @example
	 * ```ts
	 * import { Checkout, CheckoutRefNotFoundError } from "@effected/github-actions";
	 *
	 * console.log(Checkout.classify(new CheckoutRefNotFoundError({ ref: "refs/heads/gone" })));
	 * // => "notFound"
	 * ```
	 */
	static readonly classify = (error: CheckoutFailure): CheckoutFailureKind => classify(error);

	/**
	 * One line for any checkout failure, safe to write to the log yourself:
	 * no runner parser reads it as a workflow command, and it holds no secret
	 * the checkout was given.
	 *
	 * @remarks
	 * Total and pure, for every member of {@link CheckoutFailure}, as
	 * {@link Checkout.classify} is: a static rather than a `display` on each
	 * member, because the union holds classes the checkout does not own.
	 * A `GitCommandError` is its `display`, which never holds git's stderr,
	 * an argument's value or a path; a `NotARepositoryError` or an
	 * `UnknownRefError` is a line naming no directory, which is less than the
	 * member's own `message` says, since that names the directory; every other
	 * member is its `message`. The line holds no secret the checkout was given: the
	 * token and its base64 basic credential were scrubbed from git's text
	 * before `checkout` failed.
	 *
	 * Line breaks become one space each, with the whitespace around them: CR,
	 * LF and CRLF, and also U+2028, U+2029 and NEL (U+0085), which are no
	 * workflow command but can draw as a break in an annotation. The line is
	 * then neutralized with
	 * `CommandNeutralizer.text` from `@effected/github-commands`: a leading
	 * `::` and every `##[` get a blank marker, so text from the remote (a
	 * `remote:` line in git's stderr) or from the caller (a ref) cannot become
	 * a workflow command, whether you print it with `console.log`, `Effect.log`
	 * or an error annotation. Neutralizing is idempotent, so the kit logger's
	 * own pass over it changes nothing.
	 *
	 * In a job summary the line is still live Markdown: an `@mention`, a `#123`
	 * reference or emphasis in it renders. Put it in `GitHubMarkdown.code` or
	 * `GitHubMarkdown.text` there.
	 *
	 * @example
	 * ```ts
	 * import { Checkout, CheckoutRefNotFoundError } from "@effected/github-actions";
	 *
	 * console.log(Checkout.show(new CheckoutRefNotFoundError({ ref: "refs/heads/gone" })));
	 * // => The ref "refs/heads/gone" was not found on the remote
	 * ```
	 */
	static readonly show = (error: CheckoutFailure): string => show(error);

	/** Publishes a {@link CheckoutResult}'s `ref` and `commit` as step outputs. */
	static readonly writeOutputs = (
		result: CheckoutResult,
		options?: { readonly prefix?: string },
	): Effect.Effect<void, ActionOutputError, ActionOutputs> =>
		Effect.gen(function* () {
			const outputs = yield* ActionOutputs;
			const prefix = options?.prefix ?? "";
			yield* outputs.set(`${prefix}ref`, result.ref);
			yield* outputs.set(`${prefix}commit`, result.commit);
		});
}
