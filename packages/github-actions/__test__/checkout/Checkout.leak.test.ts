// What git printed reaches the runner's log, and never a span. A checkout that recovers from a git failure logs a
// line in its own words and writes git's text beneath it through `Console`, which no logger sees: core's
// `tracerLogger` writes every log line emitted inside a span to that span as an event, so a line holding git's text
// would put it in the caller's trace. A failed step writes the failing git invocation's text into its detail the
// same way.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect, stripVTControlCharacters } from "node:util";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { ScriptedSpawner } from "@effected/commands/testing";
import type { GitShape } from "@effected/git";
import { Git, GitCommandError } from "@effected/git";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Layer, Logger, Option, Path, Redacted, References, Schedule, Schema, Tracer } from "effect";
import { TestConsole } from "effect/testing";
import { ActionEnvironment } from "../../src/ActionEnvironment.js";
import { ActionLogger } from "../../src/ActionLogger.js";
import { ActionOutputs } from "../../src/ActionOutputs.js";
import { ActionState } from "../../src/ActionState.js";
import type { CheckoutOptions } from "../../src/Checkout.js";
import { Checkout } from "../../src/Checkout.js";
import { CheckoutDefaultBranchError } from "../../src/CheckoutError.js";
import { CredentialRecord } from "../../src/internal/checkout/credentials.js";
import { CheckoutRetry } from "../../src/internal/checkout/source.js";

const MARK = "GIT-OUTPUT-MARK";

/** A failure of `git <member>` whose stderr carries the marker and the member's name. */
const gitFailure = (member: string, cwd: string) =>
	new GitCommandError({ kind: "failed", args: [member], cwd, exitCode: 128, stderr: `fatal: ${MARK}-${member}\n` });

/** Runs `program` under a recording tracer and answers every span it opened. */
const traced = <A, E, R>(program: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const exit = yield* Effect.exit(program.pipe(Effect.withSpan("caller"), Effect.withTracer(tracer)));
		return { exit, spans: started };
	});

/**
 * Every span holds no marker in its events or attributes. With `logged`, at least one log line became a span event,
 * so the check can fail: inside a live step the step's own logger replaces every other, `tracerLogger` included.
 */
const assertNoSpanHolds = (spans: ReadonlyArray<Tracer.NativeSpan>, logged = true) => {
	assert.isTrue(spans.length > 0, "no span was recorded");
	if (logged) {
		assert.isTrue(
			spans.some((span) => span.events.length > 0),
			"no log line became a span event, so the check below proves nothing",
		);
	}
	for (const span of spans) {
		assert.notInclude(inspect(span.events, { depth: null }), MARK, `${span.name}'s events hold git's output`);
		assert.notInclude(inspect(span.attributes, { depth: null }), MARK, `${span.name}'s attributes hold git's output`);
	}
};

/** Every logger an ordinary program has, rendered the way the runner sees it, plus the span-event writer. */
const runnerLoggers = Logger.layer([ActionLogger.logger, Logger.tracerLogger]);

/** What the runner's log received, line by line. */
const runnerLines = Effect.map(TestConsole.logLines, (lines) => lines.map(String).join("\n").split("\n"));

describe("Checkout.cleanup, recovering from git failures", () => {
	const record = CredentialRecord.make({
		repositoryPath: "/w/repo",
		origin: "https://github.com",
		credentialsFile: Option.none(),
		sshKeyPath: Option.none(),
		knownHostsPath: Option.none(),
		temporaryGlobalConfig: Option.none(),
		safeDirectory: true,
		submodules: true,
	});
	const state = Schema.encodeSync(Schema.fromJsonString(CredentialRecord))(record);
	const env = ActionEnvironment.layerTest({
		RUNNER_TEMP: "/runner-temp",
		HOME: "/home/runner",
		"STATE_effected-checkout": state,
	});
	const git = Git.layerTest({
		configAdd: (cwd) => Effect.fail(gitFailure("configAdd", cwd)),
		configList: (cwd) => Effect.fail(gitFailure("configList", cwd)),
		submoduleForeach: (cwd) => Effect.fail(gitFailure("submoduleForeach", cwd)),
	});
	const platform = Layer.mergeAll(
		MemoryFileSystem.layerWith({ "/w/repo/.git/config": "", "/runner-temp/.keep": "" }),
		Path.layer,
		env,
		ScriptedSpawner.make(() => ({ stderr: "unscripted", exit: 127 })).layer,
		NodeCrypto.layerSecureRandom,
	);
	const services = Layer.mergeAll(git, ActionLogger.layerTest(), ActionState.layer).pipe(
		Layer.provideMerge(ActionOutputs.recording().layer),
		Layer.provideMerge(platform),
	);
	const layer = Checkout.layer.pipe(Layer.provide(services));

	it.effect("writes each failure's git text to the runner and none to a span, at every level that shows", () =>
		Effect.gen(function* () {
			const { spans } = yield* traced(Checkout.use((service) => service.cleanup())).pipe(
				Effect.provide(layer),
				Effect.provide(runnerLoggers),
				Effect.provideService(References.MinimumLogLevel, "Debug"),
			);
			assertNoSpanHolds(spans);
			const lines = yield* runnerLines;
			const output = lines.join("\n");
			// The three sites: the fresh safe.directory config, each removal step, the submodule listing.
			for (const member of ["configAdd", "configList", "submoduleForeach"]) {
				assert.include(output, `fatal: ${MARK}-${member}`, `git's text for ${member} reached the runner`);
			}
			// Each warning is in the kit's words alone; git's text follows it on lines of its own.
			const warnings = lines.filter((line) => line.startsWith("::warning::"));
			assert.isTrue(
				warnings.some((line) => line.startsWith("::warning::Failed to list submodules: git submoduleForeach")),
				warnings.join("\n"),
			);
			for (const line of warnings) assert.notInclude(line, MARK);
		}),
	);

	it.effect("writes no git text when the warning's level does not show", () =>
		Effect.gen(function* () {
			yield* traced(Checkout.use((service) => service.cleanup())).pipe(
				Effect.provide(layer),
				Effect.provide(runnerLoggers),
				Effect.provideService(References.MinimumLogLevel, "Error"),
			);
			assert.notInclude((yield* runnerLines).join("\n"), MARK);
		}),
	);

	it.effect("writes no git text when no logger is installed", () =>
		Effect.gen(function* () {
			yield* Checkout.use((service) => service.cleanup()).pipe(Effect.provide(layer), Effect.provide(Logger.layer([])));
			assert.deepStrictEqual(yield* TestConsole.logLines, []);
		}),
	);
});

const TOKEN = "ghs_0123456789abcdefLEAKTOKEN";
const FIXTURE_ENV = { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0" };

const fixtureGit = (cwd: string, args: ReadonlyArray<string>): string =>
	execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...args], {
		cwd,
		env: FIXTURE_ENV,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();

let root: string;
let url: string;

beforeAll(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "checkout-leak-")));
	const work = join(root, "work");
	await mkdir(work, { recursive: true });
	fixtureGit(work, ["init", "-q"]);
	await writeFile(join(work, "a.txt"), "a\n");
	fixtureGit(work, ["add", "a.txt"]);
	fixtureGit(work, ["commit", "-q", "-m", "the subject"]);
	fixtureGit(root, ["clone", "-q", "--bare", work, join(root, "remote.git")]);
	url = `file://${join(root, "remote.git")}`;
});

afterAll(async () => {
	await rm(root, { recursive: true, force: true });
});

let counter = 0;
const runEnv = () => {
	counter += 1;
	const base = join(root, `run-${counter}`);
	return {
		RUNNER_TEMP: join(base, "temp"),
		GITHUB_WORKSPACE: join(base, "ws"),
		HOME: join(base, "home"),
		GITHUB_REPOSITORY: "own/repo",
		GITHUB_REPOSITORY_OWNER: "own",
		RUNNER_OS: process.platform === "win32" ? "Windows" : "Linux",
	};
};

const prepare = (vars: Readonly<Record<string, string>>) =>
	Effect.promise(async () => {
		for (const dir of [vars.RUNNER_TEMP, vars.GITHUB_WORKSPACE, vars.HOME]) {
			await mkdir(dir as string, { recursive: true });
		}
	});

/** The live `Git`, with `safe.directory` writes and `git clean` failing with the marker. */
const failingGit = Layer.effect(
	Git,
	Effect.map(
		Git,
		(git): GitShape => ({
			...git,
			configAdd: (cwd, key, value, options) =>
				key === "safe.directory" ? Effect.fail(gitFailure("configAdd", cwd)) : git.configAdd(cwd, key, value, options),
			clean: (cwd) => Effect.fail(gitFailure("clean", cwd)),
		}),
	),
).pipe(Layer.provide(Git.layer));

/** The live checkout over `git`, logging through `logger`. */
const checkoutLayer = (
	vars: Readonly<Record<string, string>>,
	git: typeof Git.layer,
	logger: Layer.Layer<ActionLogger>,
) =>
	Checkout.layer.pipe(
		Layer.provideMerge(
			Layer.mergeAll(
				git,
				ActionEnvironment.layerTest(vars, {}),
				ActionOutputs.recording().layer,
				ActionState.layerTest({ save: () => Effect.void }),
				NodeCrypto.layerSecureRandom,
				logger,
			).pipe(Layer.provideMerge(NodeServices.layer)),
		),
	);

const options = (over: Partial<CheckoutOptions> = {}): CheckoutOptions => ({
	repository: { owner: "own", name: "repo" },
	ref: { _tag: "Branch", name: "main" },
	path: "repo",
	auth: { _tag: "Token", token: Redacted.make(TOKEN) },
	remoteUrl: url,
	retry: Schedule.recurs(0),
	...over,
});

const checkoutCall = (o: CheckoutOptions) => Effect.scoped(Checkout.use((service) => service.checkout(o)));

/** The two `ActionLogger`s a checkout runs under: the live step log, and the pass-through double. */
const LOGGERS = ["the live step log", "the pass-through double"] as const;

const loggerFor = (
	label: (typeof LOGGERS)[number],
	vars: Readonly<Record<string, string>>,
): Layer.Layer<ActionLogger> =>
	label === "the live step log"
		? ActionLogger.layer.pipe(Layer.provide(ActionEnvironment.layerTest(vars, {})))
		: ActionLogger.layerTest();

describe("Checkout.checkout, recovering from git failures", () => {
	for (const label of LOGGERS) {
		it.effect(
			`writes the safe.directory and clean failures' git text to the runner and none to a span, under ${label}`,
			() =>
				Effect.gen(function* () {
					const vars = runEnv();
					yield* prepare(vars);
					const logger = loggerFor(label, vars);
					// A first checkout leaves a repository the second one reuses, and so cleans.
					yield* checkoutCall(options()).pipe(
						Effect.provide(checkoutLayer(vars, Git.layer, logger)),
						Effect.provide(Logger.layer([])),
					);
					const { exit, spans } = yield* traced(checkoutCall(options())).pipe(
						Effect.provide(checkoutLayer(vars, failingGit, logger)),
						Effect.provide(runnerLoggers),
						Effect.provideService(References.MinimumLogLevel, "Debug"),
					);
					assert.strictEqual(exit._tag, "Success", String(exit));
					assertNoSpanHolds(spans, label === "the pass-through double");
					const output = (yield* runnerLines).join("\n");
					assert.include(output, `fatal: ${MARK}-configAdd`, "the safe.directory failure's git text");
					assert.include(output, `fatal: ${MARK}-clean`, "the clean failure's git text");
					assert.include(output, "Unable to clean or reset the repository");
				}),
		);
	}
});

/**
 * The lines of `output` that hold the token, other than `@effected/git`'s transcript of an invocation: these tests'
 * contrived remote carries the token in its path, so the argv the transcript names does too. That is the caller's
 * input, not git's output, and a real checkout's token is never in its argv (it rides in a config file).
 */
const tokenLines = (output: string): ReadonlyArray<string> =>
	output.split("\n").filter((line) => line.includes(TOKEN) && !/^\s*git /.test(stripVTControlCharacters(line)));

describe("a failed checkout step", () => {
	/** A remote that does not exist, whose path carries the token, so git's stderr does. */
	const leaky = () => `file://${join(root, "absent", TOKEN)}.git`;

	for (const label of LOGGERS) {
		it.effect(
			`writes the failing git invocation's text, scrubbed, to the runner and none to a span, under ${label}`,
			() =>
				Effect.gen(function* () {
					const vars = runEnv();
					yield* prepare(vars);
					const logger = loggerFor(label, vars);
					const { exit, spans } = yield* traced(checkoutCall(options({ remoteUrl: leaky() }))).pipe(
						Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
						Effect.provide(checkoutLayer(vars, Git.layer, logger)),
						Effect.provide(runnerLoggers),
					);
					assert.strictEqual(exit._tag, "Failure");
					for (const span of spans) {
						assert.notInclude(inspect(span.events, { depth: null }), "does not appear to be a git repository");
						assert.notInclude(inspect(span.events, { depth: null }), TOKEN);
					}
					const output = (yield* runnerLines).join("\n");
					assert.include(output, "does not appear to be a git repository", "git's complaint reached the runner");
					assert.include(output, "***", "git's text named the remote, scrubbed");
					// Every line is scrubbed, the step's red line too: the message's first line names the argv, and the
					// runner masks only the basic credential, never the token's plaintext.
					assert.deepStrictEqual(tokenLines(output), []);
				}),
		);

		it.effect(
			`keeps a default-branch listing's git text off the red line and writes it, scrubbed, under ${label}`,
			() =>
				Effect.gen(function* () {
					const vars = runEnv();
					yield* prepare(vars);
					const logger = loggerFor(label, vars);
					const { exit, spans } = yield* traced(
						checkoutCall(options({ ref: { _tag: "Default" }, remoteUrl: leaky() })),
					).pipe(
						Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
						Effect.provide(checkoutLayer(vars, Git.layer, logger)),
						Effect.provide(runnerLoggers),
					);
					assert.strictEqual(exit._tag, "Failure");
					const failure = exit._tag === "Failure" ? Cause.squash(exit.cause) : undefined;
					assert.instanceOf(failure, CheckoutDefaultBranchError);
					const error = failure as CheckoutDefaultBranchError;
					assert.notInclude(error.message, "does not appear to be a git repository");
					assert.include(error.messageWithOutput(), "does not appear to be a git repository");
					for (const span of spans) {
						assert.notInclude(inspect(span.events, { depth: null }), "does not appear to be a git repository");
						assert.notInclude(inspect(span.events, { depth: null }), TOKEN);
					}
					const lines = yield* runnerLines;
					const output = lines.join("\n");
					assert.include(output, "does not appear to be a git repository", "git's complaint reached the runner");
					assert.deepStrictEqual(tokenLines(output), []);
					// The live step log's red line is the message: the kit's words, git's text on the lines beneath it. (The
					// pass-through double draws no step lines.)
					if (label === "the live step log") {
						const red = lines.filter((line) => line.includes("listing the remote failed"));
						assert.isNotEmpty(red, output);
						for (const line of red) assert.notInclude(line, "does not appear", line);
					}
				}),
		);
	}
});

describe("a checkout recovering from a git failure that names the token", () => {
	/** A failure of `git <member>` whose argv and stderr both carry the token. */
	const tokenFailure = (member: string, cwd: string) =>
		new GitCommandError({
			kind: "failed",
			args: [member, TOKEN],
			cwd,
			exitCode: 128,
			stderr: `fatal: ${MARK}-${member} ${TOKEN}\n`,
		});

	const tokenGit = Layer.effect(
		Git,
		Effect.map(
			Git,
			(git): GitShape => ({
				...git,
				configAdd: (cwd, key, value, options) =>
					key === "safe.directory"
						? Effect.fail(tokenFailure("configAdd", cwd))
						: git.configAdd(cwd, key, value, options),
				clean: (cwd) => Effect.fail(tokenFailure("clean", cwd)),
			}),
		),
	).pipe(Layer.provide(Git.layer));

	/** The live `Git`, with every config listing failing as {@link tokenFailure} says, so each removal step fails. */
	const listingGit = Layer.effect(
		Git,
		Effect.map(Git, (git): GitShape => ({ ...git, configList: (cwd) => Effect.fail(tokenFailure("configList", cwd)) })),
	).pipe(Layer.provide(Git.layer));

	for (const label of LOGGERS) {
		it.effect(`writes a removal failure scrubbed of the token when the action's credentials go, under ${label}`, () =>
			Effect.gen(function* () {
				const vars = runEnv();
				yield* prepare(vars);
				const logger = loggerFor(label, vars);
				const { exit } = yield* traced(checkoutCall(options({ credentials: "action" }))).pipe(
					Effect.provide(checkoutLayer(vars, listingGit, logger)),
					Effect.provide(runnerLoggers),
				);
				assert.strictEqual(exit._tag, "Success", String(exit));
				const lines = yield* runnerLines;
				// The removal that runs as the scope closes, a finalizer added before the run's scrub was in place.
				const removed = lines.findIndex((line) => line.includes("credentials removed"));
				const after = (removed === -1 ? lines : lines.slice(removed)).join("\n");
				assert.include(after, `fatal: ${MARK}-configList ***`);
				assert.notInclude(lines.join("\n"), TOKEN);
			}),
		);

		it.effect(`writes the safe.directory and clean failures scrubbed of the token, under ${label}`, () =>
			Effect.gen(function* () {
				const vars = runEnv();
				yield* prepare(vars);
				const logger = loggerFor(label, vars);
				yield* checkoutCall(options()).pipe(
					Effect.provide(checkoutLayer(vars, Git.layer, logger)),
					Effect.provide(Logger.layer([])),
				);
				const { exit, spans } = yield* traced(checkoutCall(options())).pipe(
					Effect.provide(checkoutLayer(vars, tokenGit, logger)),
					Effect.provide(runnerLoggers),
					Effect.provideService(References.MinimumLogLevel, "Debug"),
				);
				assert.strictEqual(exit._tag, "Success", String(exit));
				for (const span of spans) assert.notInclude(inspect(span.events, { depth: null }), TOKEN, span.name);
				const output = (yield* runnerLines).join("\n");
				// The control: both failures' git text reached the runner, with the token in its place.
				assert.include(output, `fatal: ${MARK}-configAdd ***`);
				assert.include(output, `fatal: ${MARK}-clean ***`);
				assert.notInclude(output, TOKEN);
			}),
		);
	}
});
