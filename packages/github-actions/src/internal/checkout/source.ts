import type { GitRunOptions, GitShape, LsRemoteEntry, NotARepositoryError } from "@effected/git";
import { Git, GitCommandError, GitVersion, UnknownRefError } from "@effected/git";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import type { SecureRandom } from "effect/crypto";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { Base64 } from "effect/encoding";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type { ChildProcessSpawner } from "effect/process";
import * as Random from "effect/Random";
import * as Redacted from "effect/Redacted";
import * as Schedule from "effect/Schedule";
import type * as Scope from "effect/Scope";
import type { ActionEnvironmentError } from "../../ActionEnvironment.js";
import { ActionEnvironment } from "../../ActionEnvironment.js";
import type { StepOptions } from "../../ActionLogger.js";
import { ActionLogger } from "../../ActionLogger.js";
import type { ActionOutputs } from "../../ActionOutputs.js";
import type { ActionStateError } from "../../ActionState.js";
import { ActionState } from "../../ActionState.js";
import type { CheckoutOptions } from "../../Checkout.js";
import type { CheckoutError } from "../../CheckoutError.js";
import {
	CheckoutAuthError,
	CheckoutCommitMismatchError,
	CheckoutDefaultBranchError,
	CheckoutGitTooOldError,
	CheckoutRefNotFoundError,
	CheckoutStateKeyInUseError,
} from "../../CheckoutError.js";
import { CheckoutResult } from "../../CheckoutResult.js";
import { Secret } from "../../Secret.js";
import { OutputScrub, writeErrorOutput } from "../failureOutput.js";
import {
	CredentialRecord,
	configure,
	configureGlobalAuth,
	configureSubmodules,
	prepareGlobalConfig,
	register,
	remove,
	stage,
} from "./credentials.js";
import { ensureDirectory, prepareExistingDirectory } from "./directory.js";
import type { CheckoutInfoLookup, TestRefLookup } from "./refs.js";
import { checkoutInfo, fetchUrl, refSpec, refSpecForAllHistory, testRef } from "./refs.js";
import type { Settings } from "./settings.js";
import { lower } from "./settings.js";
import { scrubFailure } from "./show.js";

/**
 * The retry policy of a checkout's network steps: 3 attempts, a random 10–20
 * second delay between them, as checkout's `retry-helper` does. A pre-spawn
 * refusal, a missing ref and refused credentials are never retried under it,
 * nor under a caller's `retry`.
 *
 * @internal
 */
export const CheckoutRetry = Context.Reference<Schedule.Schedule<unknown, unknown>>(
	"@effected/github-actions/CheckoutRetry",
	{
		defaultValue: () =>
			Schedule.recurs(2).pipe(
				Schedule.modifyDelay(() => Effect.map(Random.nextIntBetween(10, 20), (seconds) => Duration.seconds(seconds))),
			),
	},
);

/** The oldest git a checkout runs on. */
const MINIMUM_GIT = new GitVersion({ major: 2, minor: 39, patch: 0 });

/**
 * The ceiling of every git spawn a checkout makes: a fetch of a real repository's full history is slow, and so is a
 * checkout after a partial-clone fetch, a sparse set on a partial clone, an LFS smudge, or a clean of a big tree.
 */
const NETWORK_TIMEOUT = "30 minutes";

/** git's hints, silenced for every run so they reach neither the log nor the transcript. */
const QUIET_CONFIG: Readonly<Record<string, string>> = {
	"advice.defaultBranchName": "false",
	"advice.detachedHead": "false",
	"advice.ignoredHook": "false",
};

/** stderr phrases git and ssh use when the remote refused the credentials. */
const AUTH_FAILURES = [
	"Authentication failed",
	"could not read Username",
	"Permission denied (publickey)",
	"terminal prompts disabled",
];

/** Anything the sequence fails with. */
type SourceError =
	| CheckoutError
	| GitCommandError
	| NotARepositoryError
	| UnknownRefError
	| ActionStateError
	| ActionEnvironmentError
	| PlatformError.PlatformError;

/** Everything the sequence needs. */
type SourceRequirements =
	| Scope.Scope
	| Git
	| FileSystem.FileSystem
	| Path.Path
	| ChildProcessSpawner.ChildProcessSpawner
	| SecureRandom.SecureRandom
	| ActionEnvironment
	| ActionOutputs
	| ActionState
	| ActionLogger;

/**
 * The state keys `"job"` checkouts saved, per `ActionState` service (one per action run), each with the path whose
 * credentials it records. The runner keeps one value per key, so a second checkout of another path under the same key
 * would leave the first one's credentials behind at cleanup.
 */
const savedStateKeys = new WeakMap<object, Map<string, string>>();

const short = (sha: string): string => sha.slice(0, 7);

/** A ref as a reader names it: `main` for `refs/heads/main`, `pull/40/merge` for `refs/pull/40/merge`. */
const displayRef = (ref: string): string => ref.replace(/^refs\/(?:heads\/|tags\/)?/, "");

const firstLine = (text: string): string => text.split(/\r\n|\r|\n/)[0] ?? "";

const tokenOf = (settings: Settings): Option.Option<Redacted.Redacted<string>> =>
	settings.auth._tag === "Token" ? Option.some(settings.auth.token) : Option.fromUndefinedOr(settings.auth.token);

/**
 * Registers every secret with the runner's log filter, before any git runs and before the phase heading, and answers
 * the two forms of the token git could print, for scrubbing: the token and its `x-access-token` basic credential. An
 * SSH key is masked and stays redacted: git never prints one.
 */
const maskSecrets = (settings: Settings): Effect.Effect<ReadonlyArray<string>, never, ActionOutputs> =>
	Effect.gen(function* () {
		const secrets: Array<string> = [];
		const token = tokenOf(settings);
		if (Option.isSome(token)) {
			const plaintext = yield* Secret.forSigning(token.value);
			const basic = Base64.encode(`x-access-token:${plaintext}`);
			yield* Secret.mask(Redacted.make(basic));
			secrets.push(plaintext, basic);
		}
		if (settings.auth._tag === "Ssh") {
			yield* Secret.mask(settings.auth.key);
		}
		return secrets.filter((secret) => secret !== "");
	});

/**
 * Retries an effect under `schedule`, else {@link CheckoutRetry}. A pre-spawn refusal, a missing ref and refused
 * credentials are never retried: none changes on a second attempt. Each network step maps refused credentials to
 * {@link CheckoutAuthError} inside the retry, so the exclusion sees them. A bare HTTP 403 is retried, because the
 * remote may be throttling, and becomes {@link CheckoutAuthError} only once the retries are spent.
 */
const retried = <A, E, R>(
	effect: Effect.Effect<A, E, R>,
	schedule: Option.Option<Schedule.Schedule<unknown, unknown>>,
): Effect.Effect<A, E, R> =>
	Effect.gen(function* () {
		return yield* Effect.retry(effect, {
			schedule: Option.isSome(schedule) ? schedule.value : yield* CheckoutRetry,
			while: (error: E) =>
				!(error instanceof CheckoutRefNotFoundError) &&
				!(error instanceof CheckoutAuthError) &&
				!(typeof error === "object" && error !== null && (error as { kind?: unknown }).kind === "refused"),
		});
	});

/** An object format, from a full object id's length: 40 hex characters for SHA-1, 64 for SHA-256. */
const formatOf = (id: string): Option.Option<"sha1" | "sha256"> =>
	/^[0-9a-fA-F]{64}$/.test(id)
		? Option.some("sha256")
		: /^[0-9a-fA-F]{40}$/.test(id)
			? Option.some("sha1")
			: Option.none();

/**
 * What one `git ls-remote --symref` of the remote said: the full ref its `HEAD` points at, and the object format its
 * ids are in. Either is none when the remote listed nothing to read it from: a remote with no commits lists nothing,
 * and one whose `HEAD` points at a branch that does not exist lists no `HEAD`.
 */
interface RemoteListing {
	readonly head: Option.Option<string>;
	readonly format: Option.Option<"sha1" | "sha256">;
}

const readListing = (entries: ReadonlyArray<LsRemoteEntry>): RemoteListing => ({
	head: Option.fromUndefinedOr(entries.find((entry) => entry.ref === "HEAD")?.symref),
	format: Option.firstSomeOf(entries.map((entry) => formatOf(entry.sha))),
});

/**
 * What git prints for an HTTP 403. GitHub answers 403 both for a credential it will not accept and for a request it
 * is throttling, and git reads either as `access: "authentication"`, so a 403 alone does not say which.
 */
const FORBIDDEN = "The requested URL returned error: 403";

/**
 * Whether a network step's failure is the remote refusing the credentials: one of the phrases git and ssh print,
 * else git's own `access` reading. The listing, the fetch and the LFS fetch all read it. A bare 403 counts only
 * when `settled`, that is once the retries are spent: it may be throttling, which a second attempt can clear.
 */
const authFailure = (error: unknown, settled: boolean): Option.Option<string> => {
	if (!(error instanceof GitCommandError)) return Option.none();
	const phrase = AUTH_FAILURES.find((candidate) => error.stderr.includes(candidate));
	if (phrase !== undefined) return Option.some(phrase);
	if (error.access !== "authentication") return Option.none();
	return settled || !error.stderr.includes(FORBIDDEN) ? Option.some("the remote demanded credentials") : Option.none();
};

const toAuthFailure =
	(settings: Settings, settled: boolean) =>
	<E>(error: E): E | CheckoutAuthError =>
		Option.match(authFailure(error, settled), {
			onNone: () => error,
			onSome: (detail) => new CheckoutAuthError({ repository: `${settings.owner}/${settings.name}`, detail }),
		});

/**
 * `error` as {@link CheckoutAuthError} when it is certainly the remote refusing the credentials, else unchanged.
 * Runs inside the retry, so a refusal is not asked twice and a bare 403 is.
 */
const asAuthFailure = (settings: Settings) => toAuthFailure(settings, false);

/** As {@link asAuthFailure}, after the retries: a 403 that outlasted them is refused credentials too. */
const asSettledAuthFailure = (settings: Settings) => toAuthFailure(settings, true);

/** Whether the checkout names neither a ref nor a commit, so it lands on the remote's default branch. */
const needsHead = (settings: Settings): boolean => !settings.ref && !settings.commit;

/** What git said about a failure, on one line, for an error's `detail`. */
const gitSaid = (error: unknown): string => {
	if (error instanceof GitCommandError) {
		const stderr = error.stderr.trim().replace(/\s*\r?\n\s*/g, " ");
		if (stderr !== "") return stderr;
	}
	return error instanceof Error ? error.message : String(error);
};

/**
 * Lists the remote's `HEAD` (and the ref being checked out, so a remote whose `HEAD` names no branch still shows an
 * object id) in one `git ls-remote --symref`, retried as the fetch is, under `runOptions` on top of the caller's.
 *
 * @remarks
 * Refused credentials fail {@link CheckoutAuthError}, as a fetch's do. When the checkout needs the default branch,
 * every other failure is {@link CheckoutDefaultBranchError} carrying what git said, scrubbed of the token, and git's
 * `access` reading when it took one; otherwise it is git's own error.
 */
const listRemote = (
	settings: Settings,
	git: GitShape,
	remote: string,
	scrub: (text: string) => string,
	runOptions: GitRunOptions,
): Effect.Effect<
	RemoteListing,
	CheckoutAuthError | CheckoutDefaultBranchError | GitCommandError | NotARepositoryError | UnknownRefError
> => {
	const repository = `${settings.owner}/${settings.name}`;
	const patterns = needsHead(settings) || settings.ref === "" ? ["HEAD"] : ["HEAD", settings.ref];
	return retried(
		git.lsRemote(settings.path, remote, { symref: true, patterns }).pipe(Effect.mapError(asAuthFailure(settings))),
		settings.retry,
	).pipe(
		Effect.mapError(asSettledAuthFailure(settings)),
		(listing) => Git.withRunOptions(listing, runOptions),
		Effect.map(readListing),
		Effect.mapError((error) =>
			error instanceof CheckoutAuthError || !needsHead(settings)
				? error
				: new CheckoutDefaultBranchError({
						repository,
						reason: "listingFailed",
						detail: scrub(gitSaid(error)),
						...(error instanceof GitCommandError && error.access !== undefined ? { access: error.access } : {}),
					}),
		),
	);
};

/**
 * The default branch, `refs/heads/`-prefixed: the remote's own `HEAD`, from `listing`. A remote that lists no `HEAD`
 * (no commits yet, or a `HEAD` naming a branch that does not exist) fails {@link CheckoutDefaultBranchError}.
 */
const defaultBranch = (settings: Settings, listing: RemoteListing): Effect.Effect<string, CheckoutDefaultBranchError> =>
	Option.match(listing.head, {
		onNone: () =>
			Effect.fail(
				new CheckoutDefaultBranchError({
					repository: `${settings.owner}/${settings.name}`,
					reason: "noHead",
					detail: "the remote names no HEAD",
				}),
			),
		onSome: (name) =>
			Effect.as(
				Effect.logInfo(`Default branch '${displayRef(name)}'`),
				name.startsWith("refs/") ? name : `refs/heads/${name}`,
			),
	});

/** Whether exactly `ref` exists locally. */
const refExists = (git: GitShape, cwd: string, ref: string): Effect.Effect<boolean> =>
	git.forEachRef(cwd, { patterns: [ref] }).pipe(
		Effect.map((entries) => entries.some((entry) => entry.ref === ref)),
		Effect.orElseSucceed(() => false),
	);

/** The lookups `checkoutInfo` and `testRef` ask of the repository. */
const lookups = (git: GitShape, cwd: string): CheckoutInfoLookup & TestRefLookup => ({
	branchExists: (remoteName) => refExists(git, cwd, `refs/remotes/${remoteName}`),
	tagExists: (name) => refExists(git, cwd, `refs/tags/${name}`),
	shaExists: (sha) => git.refExists(cwd, `${sha}^{object}`).pipe(Effect.orElseSucceed(() => false)),
	revParse: (ref) => git.revParse(cwd, ref).pipe(Effect.orElseSucceed(() => "")),
});

/**
 * A fetch failure in checkout's terms: a missing ref, or refused credentials (read as {@link authFailure} does).
 *
 * @remarks
 * `ref` is the ref being fetched, after default-branch resolution, so a missing
 * default branch is named rather than reported as `""`. A shallow fetch whose
 * refspecs are all globs (an unqualified ref) and match nothing exits 1 with no
 * output at all; that silence is a missing ref too.
 */
const classifyFetch =
	(settings: Settings, ref: string, refspecs: ReadonlyArray<string>) =>
	<E>(error: E): E | CheckoutRefNotFoundError | CheckoutAuthError => {
		if (error instanceof UnknownRefError) {
			return new CheckoutRefNotFoundError({ ref });
		}
		if (
			error instanceof GitCommandError &&
			error.exitCode === 1 &&
			error.stderr.trim() === "" &&
			refspecs.every((spec) => spec.includes("*"))
		) {
			return new CheckoutRefNotFoundError({ ref });
		}
		return asAuthFailure(settings)(error);
	};

/** The fetch step's red line. */
const fetchFailure = (cause: Cause.Cause<unknown>): string => {
	const error = Option.getOrUndefined(Cause.findErrorOption(cause));
	if (error instanceof CheckoutRefNotFoundError) {
		return `fetch failed · branch or tag '${displayRef(error.ref)}' not found`;
	}
	if (error instanceof CheckoutCommitMismatchError) {
		return `fetch failed · ref moved past ${short(error.expected)}`;
	}
	if (error instanceof CheckoutAuthError) {
		return "fetch failed · authentication refused";
	}
	if (error instanceof CheckoutDefaultBranchError) {
		// Its message, never its `detail`: that is git's text, written beneath this line.
		return `fetch failed · ${firstLine(error.message)}`;
	}
	const squashed = Cause.squash(cause);
	return `fetch failed · ${firstLine(squashed instanceof Error ? squashed.message : String(squashed))}`;
};

/**
 * Checks a repository out the way checkout v7's `getSource` does, one step per
 * phase of work under one phase heading.
 *
 * @internal
 */
export const getSource = (options: CheckoutOptions): Effect.Effect<CheckoutResult, SourceError, SourceRequirements> =>
	Effect.gen(function* () {
		const env = yield* ActionEnvironment;
		const git = yield* Git;
		const logger = yield* ActionLogger;
		const state = yield* ActionState;
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		// Only the variables the checkout uses, so a runner (or a test) that leaves the rest unset still checks out.
		const github = {
			...(yield* env.pickGitHub("repository", "repositoryOwner", "ref", "sha", "eventName")),
			serverUrl: Option.getOrElse(yield* env.getOptional("GITHUB_SERVER_URL"), () => ""),
		};
		const workspace = yield* env.get("GITHUB_WORKSPACE");
		// A privileged event's payload decides the unsafe pull request guard: never guess it.
		const privileged = github.eventName === "pull_request_target" || github.eventName === "workflow_run";
		const payload = privileged ? yield* env.payload : yield* env.payload.pipe(Effect.orElseSucceed(() => ({})));
		const settings = yield* lower(options, { github, workspace, payload });
		if (settings.credentials === "job") {
			const recorded = savedStateKeys.get(state)?.get(settings.stateKey);
			if (recorded !== undefined && recorded !== settings.path) {
				return yield* new CheckoutStateKeyInUseError({ stateKey: settings.stateKey, path: recorded });
			}
		}
		const repositoryUrl = Option.getOrElse(settings.remoteUrl, () => fetchUrl(settings));
		// Masked here, before the phase heading and before any git runs: an order a consumer may rely on.
		const secrets = yield* maskSecrets(settings);
		/** Removes the token and its basic credential from text bound for an error. */
		const scrub = (text: string): string =>
			secrets.reduce((scrubbed, secret) => scrubbed.replaceAll(secret, "***"), text);
		const target = settings.ref
			? displayRef(settings.ref)
			: settings.commit
				? short(settings.commit)
				: "default branch";

		/** The run environment so far: `GIT_CONFIG_GLOBAL` once it exists, `GIT_SSH_COMMAND` once configured. */
		let runEnv: Record<string, string> = {};
		const withRun = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
			Effect.suspend(() => Git.withRunOptions(effect, { env: { ...runEnv } }));

		let temporaryConfig = Option.none<string>();
		/** What removal removes, set once the credentials are written. */
		let credentials = Option.none<CredentialRecord>();

		const discardGlobalConfig = Effect.suspend(() =>
			Option.match(temporaryConfig, {
				onNone: () => Effect.void,
				onSome: (file) => fs.remove(path.dirname(file), { recursive: true, force: true }).pipe(Effect.ignore),
			}),
		);
		// Scrubbed here as well as around the phase: as a finalizer it runs with the context it was added in.
		const removeCredentials = Effect.suspend(() =>
			Option.match(credentials, {
				onNone: () => Effect.void,
				onSome: (record) => logger.step("credentials removed", remove(record, git), { window: "10 seconds" }),
			}),
		).pipe(Effect.provideService(OutputScrub, scrub));

		if (settings.credentials === "action") {
			// Registered before anything is written, so an interruption at any later point still removes it.
			yield* Effect.addFinalizer(() => removeCredentials);
		}

		const prepare = Effect.gen(function* () {
			const existing = yield* ensureDirectory(settings.path);
			const version = yield* git.version(settings.path);
			if (!GitVersion.atLeast(version, MINIMUM_GIT)) {
				return yield* new CheckoutGitTooOldError({ found: version.toString(), required: MINIMUM_GIT.toString() });
			}

			if (settings.safeDirectory || settings.submodules) {
				// Uninterruptible, so the directory it makes is recorded for discarding as soon as it exists.
				yield* Effect.uninterruptible(
					Effect.tap(prepareGlobalConfig(settings, git), (file) =>
						Effect.sync(() => {
							temporaryConfig = Option.some(file);
							runEnv = { ...runEnv, GIT_CONFIG_GLOBAL: file };
						}),
					),
				);
			}

			return yield* withRun(
				Effect.gen(function* () {
					const prepared = existing
						? yield* prepareExistingDirectory(git, settings.path, repositoryUrl, settings.clean, settings.ref)
						: { reused: false, cleaned: false };
					const temporaryGlobalConfig = Option.isSome(temporaryConfig)
						? { temporaryGlobalConfig: temporaryConfig.value }
						: undefined;

					/**
					 * Saves the record under `"job"` and records what removal removes. Run uninterruptibly, so the
					 * credentials are either all recorded for removal or rolled back by the caller.
					 */
					const keep = (record: CredentialRecord) =>
						Effect.gen(function* () {
							// The temporary global config is discarded when checkout ends, so a later removal makes its own.
							const lasting = CredentialRecord.make({ ...record, temporaryGlobalConfig: Option.none() });
							if (settings.credentials === "job") {
								yield* state.save(settings.stateKey, lasting, CredentialRecord);
								const keys = savedStateKeys.get(state) ?? new Map<string, string>();
								savedStateKeys.set(state, keys.set(settings.stateKey, settings.path));
							}
							credentials = Option.some(settings.credentials === "none" ? record : lasting);
						});

					const gcOff = git
						.configSet(settings.path, "gc.auto", "0")
						.pipe(
							Effect.catch(() =>
								Effect.logWarning(
									"Unable to turn off git automatic garbage collection. The git fetch operation may trigger garbage collection and cause a delay.",
								),
							),
						);

					if (yield* fs.exists(path.join(settings.path, ".git"))) {
						yield* gcOff;
						// Uninterruptible, so the credentials are either all recorded for removal or rolled back:
						// `configure` removes its own partial writes, and a failed save removes the whole layout.
						const written = yield* Effect.uninterruptible(
							Effect.tap(configure(settings, git, temporaryGlobalConfig), (configured) =>
								keep(configured.record).pipe(Effect.onError(() => remove(configured.record, git))),
							),
						);
						runEnv = { ...runEnv, ...written.runEnv };
						return { version, prepared, record: written.record, head: Option.none<string>() };
					}

					// A fresh repository: its object format is fixed at `init`, and git cannot fetch across formats, so a
					// format the pinned commit does not settle is read from the remote first, with the credentials the
					// fetch will use. They are written before the repository exists and registered in it after `init`.
					const pinned = formatOf(settings.commit);
					const listFirst = needsHead(settings) || Option.isNone(pinned);
					const fresh = yield* Effect.uninterruptibleMask((restore) =>
						Effect.flatMap(stage(settings, git, temporaryGlobalConfig), (staged) =>
							Effect.gen(function* () {
								const head = yield* restore(
									Effect.gen(function* () {
										const listing = listFirst
											? Option.some(
													yield* listRemote(
														settings,
														git,
														repositoryUrl,
														scrub,
														// The listing runs before the repository exists: the credential comes from the staged
														// file, and the ceiling keeps git from reading an enclosing repository's config.
														{
															env: { ...staged.runEnv, GIT_CEILING_DIRECTORIES: path.dirname(settings.path) },
															config: Option.match(staged.record.credentialsFile, {
																onNone: () => ({}),
																onSome: (file) => ({ "include.path": file }),
															}),
														},
													),
												)
											: Option.none<RemoteListing>();
										// Resolved here, so a remote with no default branch is refused before anything is
										// initialized or saved.
										const head =
											needsHead(settings) && Option.isSome(listing)
												? Option.some(yield* defaultBranch(settings, listing.value))
												: Option.none<string>();
										const format = Option.orElse(pinned, () => Option.flatMap(listing, (listed) => listed.format));
										if (Option.contains(format, "sha256")) {
											yield* Effect.logInfo("Detected SHA-256 repository object format");
										} else if (Option.isNone(format)) {
											yield* Effect.logDebug(
												"Unable to determine the repository object format: the remote listed no object",
											);
										}
										// The detected format either way, so a runner's GIT_DEFAULT_HASH cannot change it.
										yield* git.init(
											settings.path,
											settings.path,
											Option.match(format, { onNone: () => ({}), onSome: (objectFormat) => ({ objectFormat }) }),
										);
										yield* git.remoteAdd(settings.path, "origin", repositoryUrl);
										yield* gcOff;
										return head;
									}),
								);
								yield* register(settings, staged.record, git);
								yield* keep(staged.record);
								runEnv = { ...runEnv, ...staged.runEnv };
								return { record: staged.record, head };
							}).pipe(Effect.onError(() => remove(staged.record, git))),
						),
					);
					return { version, prepared, record: fresh.record, head: fresh.head };
				}),
			);
		});

		/** Fetches `refspecs` for `ref`, the resolved ref every failure names. */
		const fetch = (ref: string, refspecs: ReadonlyArray<string>, filter: Option.Option<string>) =>
			Effect.gen(function* () {
				const shallow = yield* fs.exists(path.join(settings.path, ".git", "shallow"));
				yield* retried(
					git
						.fetchRefspecs(settings.path, {
							refspecs,
							...(settings.depth > 0 ? { depth: settings.depth } : shallow ? { unshallow: true } : {}),
							...(Option.isSome(filter) ? { filter: filter.value } : {}),
							noTags: true,
							prune: true,
							noRecurseSubmodules: true,
							protocolVersion: 2,
						})
						.pipe(Effect.mapError(classifyFetch(settings, ref, refspecs))),
					settings.retry,
				).pipe(Effect.mapError(asSettledAuthFailure(settings)));
			});

		/** Fetches the ref, the default branch `prepare` resolved, else (a reused repository) the one origin lists. */
		const fetchRef = (head: Option.Option<string>) =>
			withRun(
				Effect.gen(function* () {
					const ref = !needsHead(settings)
						? settings.ref
						: Option.isSome(head)
							? head.value
							: yield* Effect.flatMap(listRemote(settings, git, "origin", scrub, {}), (listing) =>
									defaultBranch(settings, listing),
								);
					const commit = settings.commit;
					if (settings.lfs) {
						yield* git.lfsInstall(settings.path, { local: true });
					}
					const filter = Option.isSome(settings.filter)
						? settings.filter
						: Option.isSome(settings.sparse)
							? Option.some("blob:none")
							: Option.none<string>();
					const lookup = lookups(git, settings.path);
					const mismatch = () => new CheckoutCommitMismatchError({ ref, expected: commit });

					if (settings.depth <= 0) {
						yield* fetch(ref, refSpecForAllHistory(ref, commit), filter);
						// The ref may have moved since the event: fetch the pinned commit explicitly.
						if (!(yield* testRef(lookup, ref, commit))) {
							yield* fetch(ref, refSpec(ref, commit, false), filter);
							if (!(yield* testRef(lookup, ref, commit))) return yield* mismatch();
						}
					} else {
						yield* fetch(ref, refSpec(ref, commit, settings.fetchTags), filter);
						if (!(yield* testRef(lookup, ref, commit))) return yield* mismatch();
					}

					const info = yield* checkoutInfo(lookup, ref, commit);
					const fetched = yield* git.revParse(
						settings.path,
						`${Option.getOrElse(info.startPoint, () => info.ref)}^{commit}`,
					);
					return { ref, info, fetched };
				}),
			);

		const checkoutRef = (info: { readonly ref: string; readonly startPoint: Option.Option<string> }) =>
			withRun(
				Effect.gen(function* () {
					if (Option.isSome(settings.sparse)) {
						yield* git.sparseCheckoutSet(settings.path, settings.sparse.value.patterns, {
							cone: settings.sparse.value.cone,
						});
					} else {
						yield* git.sparseCheckoutDisable(settings.path);
					}
					if (Option.isSome(info.startPoint)) {
						yield* git.checkout(settings.path, info.startPoint.value, { force: true, branch: info.ref });
					} else {
						yield* git.checkout(settings.path, info.ref, { force: true });
					}
					const commit = yield* git.revParse(settings.path, "HEAD");
					const subject = firstLine((yield* git.commitInfo(settings.path, "HEAD")).message);
					return { commit, subject, branch: Option.map(info.startPoint, () => info.ref) };
				}),
			);

		const updateSubmodules = (record: CredentialRecord) =>
			withRun(
				Effect.gen(function* () {
					const recursive = settings.nestedSubmodules;
					yield* configureGlobalAuth(settings, record, git);
					yield* git.submoduleSync(settings.path, { recursive });
					yield* git.submoduleUpdate(settings.path, {
						init: true,
						force: true,
						...(settings.depth > 0 ? { depth: settings.depth } : {}),
						recursive,
						protocolVersion: 2,
					});
					yield* git.submoduleForeach(settings.path, "git config --local gc.auto 0", { recursive });
					yield* configureSubmodules(settings, record, git);
					return (yield* git.submoduleStatus(settings.path, { recursive })).length;
				}),
			);

		/**
		 * A step whose failure is scrubbed of the token before its red line reads the message, and which, when the
		 * failure carries git's output, writes it beneath that line: neither the error's `message` nor
		 * `@effected/git`'s transcript carries git's text, and the `Console` route keeps it out of every span.
		 */
		const step = <A, E, R>(name: string, effect: Effect.Effect<A, E, R>, options?: StepOptions<A>) =>
			logger.step(
				name,
				effect.pipe(
					Effect.mapError((error) => scrubFailure(error, scrub)),
					Effect.tapError((error) => writeErrorOutput("Error", error)),
				),
				options,
			);

		const sequence = Effect.gen(function* () {
			const setup = yield* step("prepare", prepare, {
				window: "10 seconds",
				summary: ({ version, prepared }) =>
					`git ${version} · ${prepared.reused ? (prepared.cleaned ? "reused, cleaned" : "reused") : "fresh clone"}`,
			});

			const fetched = yield* step("fetch", fetchRef(setup.head), {
				window: "2 minutes",
				summary: ({ fetched }) =>
					`fetched ${short(fetched)} · ${settings.depth > 0 ? `depth ${settings.depth}` : "full history"}`,
				failure: fetchFailure,
			});

			if (settings.lfs && Option.isNone(settings.sparse)) {
				// One explicit fetch downloads the LFS objects in parallel; a sparse checkout fetches them lazily.
				yield* step(
					"lfs",
					withRun(
						retried(
							git
								.lfsFetch(settings.path, {
									ref: Option.getOrElse(fetched.info.startPoint, () => fetched.info.ref),
								})
								.pipe(Effect.mapError(asAuthFailure(settings))),
							settings.retry,
						).pipe(Effect.mapError(asSettledAuthFailure(settings))),
					),
					{ window: "2 minutes", summary: () => "fetched LFS objects" },
				);
			}

			const checkedOut = yield* step("checkout", checkoutRef(fetched.info), {
				window: "10 seconds",
				summary: ({ commit, subject, branch }) =>
					`checked out ${short(commit)} (${Option.getOrElse(branch, () => "detached")}) "${subject}"`,
			});

			if (settings.submodules) {
				yield* step("submodules", updateSubmodules(setup.record), {
					window: "2 minutes",
					summary: (count) => `${count} submodule${count === 1 ? "" : "s"} checked out`,
				});
			}

			if (settings.credentials === "job") {
				yield* logger.step("credentials kept for the job", Effect.void);
			} else if (settings.credentials === "action") {
				yield* logger.step("credentials removed when the action ends", Effect.void);
			}

			return CheckoutResult.make({
				ref: fetched.ref,
				commit: checkedOut.commit,
				path: settings.path,
				repository: { owner: settings.owner, name: settings.name },
			});
		});

		const body = settings.credentials === "none" ? Effect.ensuring(sequence, removeCredentials) : sequence;
		// Every recovered failure inside writes its line and git's text through the scrub, the cleanup's included.
		return yield* logger
			.phase(`Checkout ${settings.owner}/${settings.name} @ ${target}`, Effect.ensuring(body, discardGlobalConfig))
			.pipe(
				Effect.provideService(OutputScrub, scrub),
				Effect.mapError((error) => scrubFailure(error, scrub)),
			);
	}).pipe(
		Git.withRunOptions({
			env: options.lfs === true ? {} : { GIT_LFS_SKIP_SMUDGE: "1" },
			config: QUIET_CONFIG,
			timeout: NETWORK_TIMEOUT,
		}),
	);
