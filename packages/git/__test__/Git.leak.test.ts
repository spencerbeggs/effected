// Nothing git printed is in what an `effected.git.*` span ends with, by any rendering of its exit a tracer could make:
// every `Git` member's span ends with a withheld success value and a stand-in failure (`Git.standIn`), while the caller
// still receives the real value and the real error. A `GitCommandError`'s `message` never names git's output either;
// `messageWithOutput()` renders it on request.

import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Cause, ConfigProvider, Effect, Exit, Fiber, Option, References, Tracer } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import type { GitShape } from "../src/Git.js";
import { Git, GitCommandError, SigningFailedError } from "../src/Git.js";
import { GitFixture, GitFixtureError } from "../src/testing.js";
import type { ScriptResult } from "./fixtures.js";
import { GitOverMemory, scripted } from "./fixtures.js";
import { shapeMembers } from "./shapeMembers.js";

const MARK = "GIT-LEAK-MARK";
const cwd = "/repo";
const decoder = new TextDecoder();

/** Every string reachable through own property values (symbols and non-enumerables included), map and set entries. */
const ownStrings = (root: unknown): ReadonlyArray<string> => {
	const found: Array<string> = [];
	const seen = new WeakSet<object>();
	const stack: Array<unknown> = [root];
	while (stack.length > 0) {
		const value = stack.pop();
		if (typeof value === "string") {
			found.push(value);
			continue;
		}
		if (typeof value !== "object" || value === null || seen.has(value)) continue;
		seen.add(value);
		if (value instanceof Uint8Array) {
			found.push(decoder.decode(value));
			continue;
		}
		if (value instanceof Map) for (const [key, entry] of value) stack.push(key, entry);
		if (value instanceof Set) for (const entry of value) stack.push(entry);
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (descriptor !== undefined && "value" in descriptor) stack.push(descriptor.value);
		}
	}
	return found;
};

/**
 * The renderings of `exit` that hold the marker, by name: `inspect` with hidden properties, JSON, a walk of every
 * reachable string, and for a failure the message and stack of each error `Cause.prettyErrors` makes (what an OTLP
 * exporter records) and the whole `Cause.pretty` text.
 */
const leaksOf = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(exit, { depth: null, showHidden: true })],
		["json", JSON.stringify(exit) ?? ""],
		["walk", ownStrings(exit).join("\n")],
	];
	if (Exit.isFailure(exit)) {
		for (const error of Cause.prettyErrors(exit.cause)) {
			renderings.push(["prettyErrors.message", error.message], ["prettyErrors.stack", error.stack ?? ""]);
		}
		renderings.push(["pretty", Cause.pretty(exit.cause)]);
	}
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

/** What else a span carries that an exporter writes: its attributes and its events. */
const spanLeaks = (span: Tracer.NativeSpan): ReadonlyArray<string> => {
	const found: Array<string> = [];
	if (inspect(span.attributes, { depth: null }).includes(MARK)) found.push("attributes");
	if (inspect(span.events, { depth: null }).includes(MARK)) found.push("events");
	return found;
};

interface Recorded {
	readonly exit: Exit.Exit<unknown, unknown>;
	readonly spans: ReadonlyArray<Tracer.NativeSpan>;
}

/** Runs `program` under a recording tracer, driving the clock past any timeout, and answers its exit and spans. */
const record = <A, E>(program: Effect.Effect<A, E>): Effect.Effect<Recorded> =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const fiber = yield* Effect.forkChild(Effect.exit(program.pipe(Effect.withTracer(tracer))));
		yield* TestClock.adjust("10 minutes");
		const exit = yield* Fiber.join(fiber);
		return { exit, spans: started };
	});

/** Asserts every `effected.git.*` span ended and holds no marker, and that the one named `name` was opened. */
/**
 * `exit` with each `GitCommandError` in it reduced to its argv and working directory blanked: what a check reads when a
 * member legitimately ran a later git command on a name or path an earlier one printed (`followState`'s upstream
 * branch, `checkoutExpecting`'s repository root), which the invocation, not git's output, carries.
 */
const withoutInvocation = (exit: Exit.Exit<unknown, unknown>): Exit.Exit<unknown, unknown> =>
	Exit.isSuccess(exit)
		? exit
		: Exit.failCause(
				Cause.fromReasons(
					exit.cause.reasons.map((reason) =>
						Cause.isFailReason(reason) && reason.error instanceof GitCommandError
							? Cause.makeFailReason(GitCommandError.make({ ...reason.error, args: [], cwd: "" }))
							: reason,
					),
				),
			);

/**
 * Asserts every `effected.git.*` span ended and holds no marker, and that the one named `name` was opened. With
 * `derived`, a marker in a failure's argv or working directory, or in a span's attributes (an argument), is allowed: the scripted spawner answers every process
 * with it, so a name an earlier answer gave reaches the next invocation.
 */
const assertSpansClean = (recorded: Recorded, name: string, derived = false) => {
	if (!recorded.spans.some((span) => span.name === name)) return assert.fail(`no ${name} span`);
	for (const span of recorded.spans) {
		if (!span.name.startsWith("effected.git.")) continue;
		if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
		const exit = derived ? withoutInvocation(span.status.exit) : span.status.exit;
		assert.deepStrictEqual(leaksOf(exit), [], `${span.name}'s exit holds git's output`);
		// A derived name reaches the inner member's arguments too, and with them its span attributes.
		const leaks = spanLeaks(span).filter((where) => !(derived && where === "attributes"));
		assert.deepStrictEqual(leaks, [], `${span.name} holds git's output`);
	}
};

/** Members whose later invocation is built from an earlier answer, as `withoutInvocation` explains. */
const DERIVED_INVOCATION: ReadonlyArray<keyof GitShape> = ["checkoutExpecting", "followState"];

const errorOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;

/** Every `GitShape` member, called with arguments that reach a spawn where the member allows it. */
const calls: { readonly [K in keyof GitShape]: (git: GitShape) => Effect.Effect<unknown, unknown> } = {
	show: (git) => git.show(cwd, "HEAD", "README.md"),
	diffFile: (git) => git.diffFile(cwd, "HEAD", "README.md"),
	lsTree: (git) => git.lsTree(cwd, "HEAD"),
	refExists: (git) => git.refExists(cwd, "main"),
	mergeBase: (git) => git.mergeBase(cwd, "main", "topic"),
	mergeBaseOption: (git) => git.mergeBaseOption(cwd, "main", "topic"),
	changedFiles: (git) => git.changedFiles(cwd, { base: "main", head: "topic" }),
	workingChanges: (git) => git.workingChanges(cwd),
	revParse: (git) => git.revParse(cwd, "HEAD"),
	checkout: (git) => git.checkout(cwd, "main"),
	checkoutExpecting: (git) => git.checkoutExpecting(cwd, "main", []),
	fetch: (git) => git.fetch(cwd, { ref: "main" }),
	fetchAny: (git) => git.fetchAny(cwd, { ref: "main" }),
	fetchRefspecs: (git) => git.fetchRefspecs(cwd, { refspecs: ["+refs/heads/main:refs/remotes/origin/main"] }),
	fetchUnshallow: (git) => git.fetchUnshallow(cwd),
	isShallow: (git) => git.isShallow(cwd),
	commitsThatAdd: (git) => git.commitsThatAdd(cwd, ["README.md"]),
	reset: (git) => git.reset(cwd),
	clean: (git) => git.clean(cwd),
	restore: (git) => git.restore(cwd, ["README.md"]),
	branchCreate: (git) => git.branchCreate(cwd, "topic"),
	branchDelete: (git) => git.branchDelete(cwd, "topic"),
	submoduleUpdate: (git) => git.submoduleUpdate(cwd),
	submoduleAdd: (git) => git.submoduleAdd(cwd, { url: "https://example.invalid/sub.git", path: "sub" }),
	submoduleStatus: (git) => git.submoduleStatus(cwd),
	submoduleInit: (git) => git.submoduleInit(cwd),
	submoduleDeinit: (git) => git.submoduleDeinit(cwd, { all: true }),
	submoduleSync: (git) => git.submoduleSync(cwd),
	submoduleSetUrl: (git) => git.submoduleSetUrl(cwd, "sub", "https://example.invalid/sub.git"),
	submoduleSetBranch: (git) => git.submoduleSetBranch(cwd, "sub", { branch: "main" }),
	submoduleAbsorbgitdirs: (git) => git.submoduleAbsorbgitdirs(cwd),
	submoduleForeach: (git) => git.submoduleForeach(cwd, "true"),
	sparseCheckoutSet: (git) => git.sparseCheckoutSet(cwd, ["src"], { cone: true }),
	sparseCheckoutDisable: (git) => git.sparseCheckoutDisable(cwd),
	sparseCheckoutList: (git) => git.sparseCheckoutList(cwd),
	clone: (git) => git.clone(cwd, { url: "https://example.invalid/repo.git", directory: "repo" }),
	aheadBehind: (git) => git.aheadBehind(cwd, "main", "topic"),
	followState: (git) => git.followState(cwd),
	workTreeState: (git) => git.workTreeState(cwd),
	operationInProgress: (git) => git.operationInProgress(cwd),
	submoduleState: (git) => git.submoduleState(cwd, "sub"),
	submoduleUrlBase: (git) => git.submoduleUrlBase(cwd),
	mergeFastForward: (git) => git.mergeFastForward(cwd, "topic"),
	infoExcludeList: (git) => git.infoExcludeList(cwd),
	infoExcludeAdd: (git) => git.infoExcludeAdd(cwd, "*.log"),
	lfsInstall: (git) => git.lfsInstall(cwd),
	lfsFetch: (git) => git.lfsFetch(cwd, { ref: "main" }),
	remoteHead: (git) => git.remoteHead(cwd, "origin"),
	configSet: (git) => git.configSet(cwd, "user.name", "someone"),
	configAdd: (git) => git.configAdd(cwd, "user.name", "someone"),
	init: (git) => git.init(cwd, "new"),
	version: (git) => git.version(cwd),
	add: (git) => git.add(cwd, ["README.md"]),
	nameStatus: (git) => git.nameStatus(cwd, { base: "main" }),
	unstagedChanges: (git) => git.unstagedChanges(cwd),
	stagedChanges: (git) => git.stagedChanges(cwd),
	untrackedFiles: (git) => git.untrackedFiles(cwd),
	ignoredFiles: (git) => git.ignoredFiles(cwd),
	defaultBranch: (git) => git.defaultBranch(cwd),
	currentBranch: (git) => git.currentBranch(cwd),
	repoRoot: (git) => git.repoRoot(cwd),
	commonDir: (git) => git.commonDir(cwd),
	gitDir: (git) => git.gitDir(cwd),
	stamp: (git) => git.stamp(cwd),
	treeIdentity: (git) => git.treeIdentity(cwd),
	upstream: (git) => git.upstream(cwd),
	configGet: (git) => git.configGet(cwd, "user.name"),
	remoteUrl: (git) => git.remoteUrl(cwd),
	commitInfo: (git) => git.commitInfo(cwd),
	log: (git) => git.log(cwd),
	status: (git) => git.status(cwd),
	lsRemote: (git) => git.lsRemote(cwd, "origin"),
	remoteAdd: (git) => git.remoteAdd(cwd, "upstream", "https://example.invalid/repo.git"),
	remoteRemove: (git) => git.remoteRemove(cwd, "upstream"),
	remoteSetUrl: (git) => git.remoteSetUrl(cwd, "upstream", "https://example.invalid/repo.git"),
	stashPush: (git) => git.stashPush(cwd),
	stashPop: (git) => git.stashPop(cwd),
	stashApply: (git) => git.stashApply(cwd),
	stashDrop: (git) => git.stashDrop(cwd),
	stashList: (git) => git.stashList(cwd),
	branchList: (git) => git.branchList(cwd),
	tagCreate: (git) => git.tagCreate(cwd, "v1"),
	tagDelete: (git) => git.tagDelete(cwd, "v1"),
	tagList: (git) => git.tagList(cwd),
	forEachRef: (git) => git.forEachRef(cwd),
	revList: (git) => git.revList(cwd, "HEAD"),
	commit: (git) => git.commit(cwd, "a message"),
	workTreePatch: (git) => git.workTreePatch(cwd, "HEAD"),
	workTreePatchEntries: (git) => git.workTreePatchEntries(cwd, "HEAD"),
	wouldOverwrite: (git) => git.wouldOverwrite(cwd, "main"),
	apply: (git) => git.apply(cwd, "diff --git a/x b/x\n"),
	applyReport: (git) => git.applyReport(cwd, "diff --git a/x b/x\n"),
	raw: (git) => git.raw(cwd, ["status"]),
	objectInfo: (git) => git.objectInfo(cwd, "HEAD"),
	readObject: (git) => git.readObject(cwd, "0".repeat(40)),
	hashObject: (git) => git.hashObject(cwd, "content"),
	hashFile: (git) => git.hashFile(cwd, "README.md"),
	conflictMarkers: (git) => git.conflictMarkers(cwd),
	push: (git) => git.push(cwd),
	pull: (git) => git.pull(cwd),
	configList: (git) => git.configList(cwd),
	configListWithScope: (git) => git.configListWithScope(cwd),
	configGetAll: (git) => git.configGetAll(cwd, "remote.origin.url"),
	configUnset: (git) => git.configUnset(cwd, "user.name"),
	configRemoveSection: (git) => git.configRemoveSection(cwd, "alias"),
	configRenameSection: (git) => git.configRenameSection(cwd, "alias", "aliases"),
	rm: (git) => git.rm(cwd, ["README.md"]),
	mv: (git) => git.mv(cwd, "README.md", "READ.md"),
	checkIgnore: (git) => git.checkIgnore(cwd, ["dist"]),
	worktreeAdd: (git) => git.worktreeAdd(cwd, "../wt"),
	worktreeList: (git) => git.worktreeList(cwd),
	worktreeRemove: (git) => git.worktreeRemove(cwd, "../wt"),
	lsFiles: (git) => git.lsFiles(cwd),
};

/** Runs one member over `Git.layer` and a spawner that answers every git process with `result`. */
const runMember = (member: keyof GitShape, result: ScriptResult) =>
	Effect.gen(function* () {
		const git = yield* Git;
		return yield* calls[member](git);
	}).pipe(
		Effect.provide(GitOverMemory),
		Effect.provide(scripted(() => result)),
		Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))),
	);

const succeeded: ScriptResult = { stdout: `${MARK}\n`, stderr: `warning: ${MARK}\n`, exit: 0 };
const failed: ScriptResult = { stdout: `${MARK}\n`, stderr: `fatal: ${MARK}\n`, exit: 128 };

/** Members whose answer is text git printed, as the scripted success hands it back. */
const TEXT_ANSWERS: ReadonlyArray<keyof GitShape> = ["show", "diffFile", "revParse", "raw", "configGet", "remoteUrl"];

describe("no effected.git span ends with what git printed", () => {
	it("the table calls every GitShape member", () => {
		assert.deepStrictEqual(Object.keys(calls).sort(), [...shapeMembers().keys()].sort());
	});

	for (const member of Object.keys(calls) as ReadonlyArray<keyof GitShape>) {
		const name = `effected.git.Git.${member}`;

		it.effect(`${member}, git printing the marker and exiting 0`, () =>
			Effect.gen(function* () {
				const recorded = yield* record(runMember(member, succeeded));
				assertSpansClean(recorded, name, DERIVED_INVOCATION.includes(member));
				const span = recorded.spans.find((candidate) => candidate.name === name);
				// The span ended the way the caller's run did.
				if (span?.status._tag === "Ended") assert.strictEqual(span.status.exit._tag, recorded.exit._tag);
				if (TEXT_ANSWERS.includes(member)) {
					// The control: the caller still receives what git printed.
					assert.isTrue(Exit.isSuccess(recorded.exit), `${member} succeeded`);
					assert.include(leaksOf(recorded.exit), "walk", `${member}'s caller receives the output`);
				}
			}),
		);

		it.effect(`${member}, git printing the marker and exiting 128`, () =>
			Effect.gen(function* () {
				const recorded = yield* record(runMember(member, failed));
				assertSpansClean(recorded, name, DERIVED_INVOCATION.includes(member));
				const error = errorOf(recorded.exit);
				const span = recorded.spans.find((candidate) => candidate.name === name);
				if (span?.status._tag === "Ended") {
					assert.strictEqual(span.status.exit._tag, recorded.exit._tag);
					const veiled = errorOf(span.status.exit) as { readonly _tag?: unknown } | undefined;
					assert.strictEqual(veiled?._tag, (error as { readonly _tag?: unknown } | undefined)?._tag);
				}
				if (error instanceof GitCommandError && error.kind === "failed" && error.exitCode === 128) {
					// The caller keeps git's text on the field, the message never names it, and the tail comes on request.
					assert.include(error.stderr, MARK);
					assert.notInclude(error.message, MARK);
					assert.include(error.messageWithOutput(), MARK);
				}
			}),
		);
	}

	it.effect("a failing member hands its caller the GitCommandError with git's stderr", () =>
		Effect.gen(function* () {
			const recorded = yield* record(runMember("show", failed));
			const error = errorOf(recorded.exit);
			if (!(error instanceof GitCommandError)) return assert.fail(`expected a GitCommandError, got ${String(error)}`);
			assert.strictEqual(error.stderr, `fatal: ${MARK}\n`);
			assert.strictEqual(error.exitCode, 128);
		}),
	);

	it.effect("a succeeding member hands its caller the text git printed", () =>
		Effect.gen(function* () {
			const recorded = yield* record(runMember("show", succeeded));
			assert.deepStrictEqual(recorded.exit, Exit.succeed(Option.some(`${MARK}\n`)));
		}),
	);

	it.effect("unparseable output quoted in detail stays out of the span and the message", () =>
		Effect.gen(function* () {
			const recorded = yield* record(runMember("version", succeeded));
			assertSpansClean(recorded, "effected.git.Git.version");
			const error = errorOf(recorded.exit);
			if (!(error instanceof GitCommandError)) return assert.fail(`expected a GitCommandError, got ${String(error)}`);
			assert.include(error.detail ?? "", MARK);
			assert.notInclude(error.message, MARK);
			assert.include(error.messageWithOutput(), MARK);
		}),
	);
});

/**
 * The span events that hold the marker, as `"<span>: <event>"`. Core's default loggers include `tracerLogger`, which
 * writes every log line emitted inside a span (message, annotations and any logged cause) to that span as an event, so
 * at a Debug minimum level the per-spawn transcript lands in the trace. With `derived`, the first line of an event's
 * message (the redacted argv) may hold the marker, as `withoutInvocation` explains.
 */
const eventLeaks = (spans: ReadonlyArray<Tracer.NativeSpan>, derived: boolean): ReadonlyArray<string> =>
	spans.flatMap((span) =>
		span.events
			.filter(([message, , attributes]) => {
				const text = derived ? message.split("\n").slice(1).join("\n") : message;
				return text.includes(MARK) || inspect(attributes, { depth: null }).includes(MARK);
			})
			.map(([message]) => `${span.name}: ${message}`),
	);

describe("no log line inside an effected.git span carries what git printed", () => {
	const atDebug = <A, E>(program: Effect.Effect<A, E>) =>
		record(Effect.provideService(program, References.MinimumLogLevel, "Debug"));

	// `upstream` and `pull` build a later argv from the current branch an earlier answer named; their exits need no
	// allowance because no failure they end with carries that argv.
	const derivedArgv: ReadonlyArray<keyof GitShape> = [...DERIVED_INVOCATION, "upstream", "pull"];

	for (const member of Object.keys(calls) as ReadonlyArray<keyof GitShape>) {
		const derived = derivedArgv.includes(member);

		it.effect(`${member} at Debug, git printing the marker and exiting 0 and 128`, () =>
			Effect.gen(function* () {
				for (const result of [succeeded, failed]) {
					const { spans } = yield* atDebug(runMember(member, result));
					assert.deepStrictEqual(eventLeaks(spans, derived), [], `${member} logged git's output into a span`);
				}
			}),
		);
	}

	it.effect("the control: the Debug transcript reaches the span as an event, with counts in place of the text", () =>
		Effect.gen(function* () {
			const { spans } = yield* atDebug(runMember("show", failed));
			const span = spans.find((candidate) => candidate.name === "effected.git.Git.show");
			const events = span?.events.map(([message]) => message) ?? [];
			assert.lengthOf(events, 1, "one transcript line per spawn");
			assert.strictEqual(events[0], "git show HEAD:README.md\nstdout: <14 bytes, 1 line>\nstderr: <21 bytes, 1 line>");
			const attributes = span?.events[0]?.[2] ?? {};
			assert.strictEqual(attributes["effected.git.exit_code"], 128);
			assert.isNumber(attributes["effected.git.duration_ms"]);
		}),
	);

	it.effect("the control: nothing reaches the span at the default level", () =>
		Effect.gen(function* () {
			const { spans } = yield* record(runMember("show", failed));
			assert.deepStrictEqual(
				spans.flatMap((span) => span.events),
				[],
			);
		}),
	);
});

describe("Git.standIn", () => {
	it("withholds a GitCommandError's stderr, detail, keys and work tree, and keeps the rest", () => {
		const error = GitCommandError.make({
			kind: "failed",
			args: ["fetch", "origin"],
			cwd,
			exitCode: 128,
			stderr: MARK,
			detail: MARK,
			access: "authentication",
			keys: [MARK],
			workTree: MARK,
			displayDetail: "git fetch failed (exit 128)",
		});
		const standIn = Git.standIn(error);
		if (!(standIn instanceof GitCommandError)) return assert.fail("expected a GitCommandError");
		assert.notInclude(inspect(standIn, { depth: null, showHidden: true }), MARK);
		assert.strictEqual(standIn.stderr, "");
		assert.deepStrictEqual(
			[standIn.kind, standIn.args, standIn.cwd, standIn.exitCode, standIn.access, standIn.displayDetail],
			[error.kind, error.args, error.cwd, error.exitCode, error.access, error.displayDetail],
		);
		// The message reads only fields the stand-in keeps.
		assert.strictEqual(standIn.message, error.message);
	});

	it("withholds a SigningFailedError's stderr and passes any other value as it is", () => {
		const error = SigningFailedError.make({ cwd, stderr: MARK });
		const standIn = Git.standIn(error);
		if (!(standIn instanceof SigningFailedError)) return assert.fail("expected a SigningFailedError");
		assert.strictEqual(standIn.stderr, "");
		assert.strictEqual(standIn.message, error.message);
		const other = new Error(MARK);
		assert.strictEqual(Git.standIn(other), other);
	});
});

describe("messageWithOutput renders the tail on request", () => {
	const base = { kind: "failed", args: ["status"], cwd } as const;

	it("a GitCommandError's message names the invocation and exit, never stderr or detail", () => {
		const error = GitCommandError.make({ ...base, exitCode: 2, stderr: `fatal: ${MARK}` });
		assert.strictEqual(error.message, "git status in /repo failed (exit 2)");
		assert.strictEqual(error.messageWithOutput(), `git status in /repo failed (exit 2):\nfatal: ${MARK}`);
	});

	it("falls back to detail when stderr is empty, and adds nothing when neither has text", () => {
		const detailed = GitCommandError.make({ ...base, stderr: " ", detail: `unparseable: ${MARK}` });
		assert.notInclude(detailed.message, MARK);
		assert.strictEqual(detailed.messageWithOutput(), `${detailed.message}:\nunparseable: ${MARK}`);
		const silent = GitCommandError.make({ ...base, exitCode: 1, stderr: "" });
		assert.strictEqual(silent.messageWithOutput(), silent.message);
	});

	it("bounds the tail to its last 2000 characters", () => {
		const error = GitCommandError.make({ ...base, exitCode: 1, stderr: `${"a".repeat(500)}${"b".repeat(2000)}` });
		const rendered = error.messageWithOutput();
		assert.include(rendered, "500 chars truncated from head");
		assert.isTrue(rendered.endsWith("b".repeat(2000)));
		assert.notInclude(rendered, "aaaa");
	});

	it("a SigningFailedError and a GitFixtureError keep git's text out of the message", () => {
		const signing = SigningFailedError.make({ cwd, stderr: `error: gpg failed: ${MARK}` });
		assert.notInclude(signing.message, MARK);
		assert.include(signing.messageWithOutput(), MARK);
		const fixture = GitFixtureError.make({ code: "git-failed", cwd, args: ["status"], exitCode: 1, stderr: MARK });
		assert.notInclude(fixture.message, MARK);
		assert.include(fixture.messageWithOutput(), MARK);
	});
});

describe("no effected.git.GitFixture span ends with what git printed", () => {
	const over =
		<A, E>(effect: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>) =>
		(result: ScriptResult) =>
			record(effect.pipe(Effect.provide(scripted(() => result))));

	it.effect("GitFixture.git, success and failure", () =>
		Effect.gen(function* () {
			const run = over(GitFixture.git(cwd, ["rev-parse", "HEAD"]));
			const ok = yield* run(succeeded);
			assertSpansClean(ok, "effected.git.GitFixture.git");
			assert.deepStrictEqual(ok.exit, Exit.succeed(MARK));
			const bad = yield* run(failed);
			assertSpansClean(bad, "effected.git.GitFixture.git");
			const error = errorOf(bad.exit);
			if (!(error instanceof GitFixtureError)) return assert.fail("expected a GitFixtureError");
			assert.include(error.stderr ?? "", MARK);
		}),
	);

	it.effect("GitFixture.gitBytes, success and failure", () =>
		Effect.gen(function* () {
			const run = over(GitFixture.gitBytes(cwd, ["cat-file", "blob", "HEAD:README.md"]));
			const ok = yield* run(succeeded);
			assertSpansClean(ok, "effected.git.GitFixture.gitBytes");
			assert.include(leaksOf(ok.exit), "walk");
			const bad = yield* run(failed);
			assertSpansClean(bad, "effected.git.GitFixture.gitBytes");
			assert.include(leaksOf(bad.exit), "walk");
		}),
	);
});
