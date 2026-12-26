// The step log a checkout writes: its structure through the recording double,
// and, for a failed fetch, the rendered text through the real logger, which
// must show the transcript and never the token.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import type { GitShape } from "@effected/git";
import { Git, GitCommandError } from "@effected/git";
import type { FileSystem } from "effect";
import { Effect, Layer, Redacted, Schedule } from "effect";
import { Base64 } from "effect/encoding";
import { TestConsole } from "effect/testing";
import { ActionEnvironment } from "../../src/ActionEnvironment.js";
import type { StepLogEntry } from "../../src/ActionLogger.js";
import { ActionLogger } from "../../src/ActionLogger.js";
import { ActionOutputs } from "../../src/ActionOutputs.js";
import { ActionState } from "../../src/ActionState.js";
import type { CheckoutOptions } from "../../src/Checkout.js";
import { Checkout } from "../../src/Checkout.js";
import { CheckoutDefaultBranchError } from "../../src/CheckoutError.js";
import { CheckoutRetry } from "../../src/internal/checkout/source.js";

const TOKEN = "ghs_0123456789abcdefTOKEN";
const BASIC = Base64.encode(`x-access-token:${TOKEN}`);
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
/** A remote whose `HEAD` names a branch it does not have, so it lists no `HEAD`. */
let headless: string;

beforeAll(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), "checkout-log-")));
	const work = join(root, "work");
	await mkdir(work, { recursive: true });
	fixtureGit(work, ["init", "-q"]);
	await writeFile(join(work, "a.txt"), "a\n");
	fixtureGit(work, ["add", "a.txt"]);
	fixtureGit(work, ["commit", "-q", "-m", "the subject"]);
	fixtureGit(root, ["clone", "-q", "--bare", work, join(root, "remote.git")]);
	url = `file://${join(root, "remote.git")}`;
	fixtureGit(root, ["clone", "-q", "--bare", work, join(root, "headless.git")]);
	fixtureGit(join(root, "headless.git"), ["symbolic-ref", "HEAD", "refs/heads/gone"]);
	headless = `file://${join(root, "headless.git")}`;
});

afterAll(async () => {
	await rm(root, { recursive: true, force: true });
});

let counter = 0;
const env = () => {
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

const services = (
	vars: Readonly<Record<string, string>>,
	outputs: Layer.Layer<ActionOutputs, never, FileSystem.FileSystem> = ActionOutputs.recording().layer,
	git: typeof Git.layer = Git.layer,
) =>
	Layer.mergeAll(
		git,
		ActionEnvironment.layerTest(vars, {}),
		outputs,
		ActionState.layerTest({ save: () => Effect.void }),
		NodeCrypto.layerSecureRandom,
	).pipe(Layer.provideMerge(NodeServices.layer));

/** The live `Checkout` over these services, which also stay in the program's context. */
const withCheckout = <ROut, E, RIn>(services: Layer.Layer<ROut, E, RIn>) =>
	Checkout.layer.pipe(Layer.provideMerge(services));

/** The service's `checkout`. */
const checkoutCall = (options: CheckoutOptions) => Checkout.use((service) => service.checkout(options));

const options = (over: Partial<CheckoutOptions> = {}): CheckoutOptions => ({
	repository: { owner: "own", name: "repo" },
	ref: { _tag: "Branch", name: "main" },
	path: "repo",
	auth: { _tag: "Token", token: Redacted.make(TOKEN) },
	remoteUrl: url,
	...over,
});

const prepare = (vars: Readonly<Record<string, string>>) =>
	Effect.promise(async () => {
		for (const dir of [vars.RUNNER_TEMP, vars.GITHUB_WORKSPACE, vars.HOME]) {
			await mkdir(dir as string, { recursive: true });
		}
	});

const steps = (entries: ReadonlyArray<StepLogEntry>) =>
	entries.filter((entry): entry is Extract<StepLogEntry, { kind: "step" }> => entry.kind === "step");

describe("the checkout step log", () => {
	it.live("records one phase and a green step per phase of work", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const recording = ActionLogger.recording();
			yield* Effect.scoped(checkoutCall(options())).pipe(
				Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
				Effect.provide(withCheckout(Layer.merge(services(vars), recording.layer))),
			);
			const entries = recording.entries();
			assert.deepStrictEqual(entries[0], { kind: "phase", title: "Checkout own/repo @ main" });
			const recorded = steps(entries);
			assert.strictEqual(recorded.length, entries.length - 1, "nothing outside the phase's steps");
			for (const step of recorded) assert.strictEqual(step.outcome, "success", step.summary);
			const summaries = recorded.map((step) => step.summary);
			assert.match(summaries[0] ?? "", /^git \d+\.\d+\.\d+ · fresh clone$/);
			assert.match(summaries[1] ?? "", /^fetched [0-9a-f]{7} · depth 1$/);
			assert.match(summaries[2] ?? "", /^checked out [0-9a-f]{7} \(main\) "the subject"$/);
			assert.strictEqual(summaries[3], "credentials kept for the job");
			assert.strictEqual(summaries.length, 4);
			assert.deepStrictEqual(recorded[3]?.detail, []);
			// The git transcript is each step's detail.
			assert.isTrue(recorded[1]?.detail.some((line) => line.includes(" fetch ")));
		}),
	);

	it.live("records a red fetch step whose detail holds the fetch argv and the size of git's stderr", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const recording = ActionLogger.recording();
			yield* Effect.scoped(checkoutCall(options({ ref: { _tag: "Branch", name: "missing" } }))).pipe(
				Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
				Effect.provide(withCheckout(Layer.merge(services(vars), recording.layer))),
				Effect.flip,
			);
			const failed = steps(recording.entries()).find((step) => step.outcome === "failure");
			assert.isDefined(failed);
			assert.strictEqual(failed?.summary, "fetch failed · branch or tag 'missing' not found");
			const detail = failed?.detail.join("\n") ?? "";
			assert.match(detail, /git -c protocol\.version=2 fetch .*refs\/heads\/missing/);
			// `@effected/git`'s transcript states a stream's size, never its text; a missing ref is git's
			// `UnknownRefError`, which holds no stderr, and the red line says what git said in the kit's words.
			assert.match(detail, /stderr: <\d+ bytes, \d+ lines?>/);
			assert.notInclude(detail, "couldn't find remote ref");
		}),
	);

	it.live("resolves the default branch from one listing of the remote, logged in the prepare step", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const recording = ActionLogger.recording();
			const result = yield* Effect.scoped(checkoutCall(options({ ref: { _tag: "Default" } }))).pipe(
				Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
				Effect.provide(withCheckout(Layer.merge(services(vars), recording.layer))),
			);
			assert.strictEqual(result.ref, "refs/heads/main");
			const recorded = steps(recording.entries());
			for (const step of recorded) assert.strictEqual(step.outcome, "success", step.summary);
			const listings = recorded.flatMap((step) => step.detail.filter((line) => line.includes(" ls-remote ")));
			assert.lengthOf(listings, 1, "one listing answers the format and the default branch");
			assert.include(recorded[0]?.detail.join("\n") ?? "", " ls-remote --symref ");
		}),
	);

	it.live("records a red prepare step naming the missing default branch when the remote lists no HEAD", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const recording = ActionLogger.recording();
			const failure = yield* Effect.scoped(
				checkoutCall(options({ ref: { _tag: "Default" }, remoteUrl: headless })),
			).pipe(
				Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
				Effect.provide(withCheckout(Layer.merge(services(vars), recording.layer))),
				Effect.flip,
			);
			assert.strictEqual(failure._tag, "CheckoutDefaultBranchError");
			// Refused while the remote is listed, before `init`: the fetch step never starts.
			const recorded = steps(recording.entries());
			const failed = recorded.find((step) => step.outcome === "failure");
			assert.strictEqual(failed?.name, "prepare");
			assert.include(failed?.summary ?? "", "the remote names no HEAD");
			assert.isUndefined(recorded.find((step) => step.name === "fetch"));
		}),
	);

	it.effect("renders the failing transcript through the real logger without the token", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const failure = yield* Effect.scoped(checkoutCall(options({ ref: { _tag: "Branch", name: "missing" } }))).pipe(
				Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
				Effect.provide(
					withCheckout(
						Layer.mergeAll(
							services(vars),
							ActionLogger.layer.pipe(Layer.provide(ActionEnvironment.layerTest(vars, {}))),
							ActionLogger.layerLogger,
						),
					),
				),
				Effect.flip,
			);
			assert.strictEqual(failure._tag, "CheckoutRefNotFoundError");
			const output = (yield* TestConsole.logLines).map(String).join("\n");
			assert.include(output, "fetch failed · branch or tag 'missing' not found");
			assert.match(output, /stderr: <\d+ bytes, \d+ lines?>/);
			assert.match(output, /git -c protocol\.version=2 fetch /);
			assert.notInclude(output, TOKEN);
			assert.notInclude(output, BASIC);
			const errors = (yield* TestConsole.errorLines).map(String).join("\n");
			assert.notInclude(errors, TOKEN);
			assert.notInclude(errors, BASIC);
		}),
	);
});

/** A remote that does not exist, whose path carries the token and its basic credential, so git's stderr does. */
const leakyRemote = () => `file://${join(root, "absent", TOKEN, BASIC)}.git`;

/** How many listings of the remote a recorded log ran. */
const listings = (entries: ReadonlyArray<StepLogEntry>) =>
	steps(entries).flatMap((step) => step.detail.filter((line) => line.includes(" ls-remote "))).length;

describe("a checkout failure's text", () => {
	it.live("scrubs the token and its basic credential from a default-branch listing's detail, for show too", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const failure = yield* Effect.scoped(
				checkoutCall(options({ ref: { _tag: "Default" }, remoteUrl: leakyRemote(), retry: Schedule.recurs(0) })),
			).pipe(Effect.provide(withCheckout(Layer.merge(services(vars), ActionLogger.recording().layer))), Effect.flip);
			assert.instanceOf(failure, CheckoutDefaultBranchError);
			const error = failure as CheckoutDefaultBranchError;
			assert.include(error.detail, "***", "git's text named the remote");
			for (const text of [error.detail, error.message, Checkout.show(failure)]) {
				assert.notInclude(text, TOKEN);
				assert.notInclude(text, BASIC);
			}
		}),
	);

	it.live("scrubs a GitCommandError's stderr, arguments and message, and shows its display", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const failure = yield* Effect.scoped(
				checkoutCall(options({ remoteUrl: leakyRemote(), retry: Schedule.recurs(0) })),
			).pipe(Effect.provide(withCheckout(Layer.merge(services(vars), ActionLogger.recording().layer))), Effect.flip);
			assert.strictEqual(failure._tag, "GitCommandError");
			if (failure._tag !== "GitCommandError") return;
			assert.include(failure.stderr, "***", "git's stderr named the remote");
			const shown = Checkout.show(failure);
			assert.strictEqual(shown, failure.display);
			assert.notMatch(shown, /[\r\n]/);
			for (const text of [failure.stderr, failure.message, failure.args.join(" "), shown]) {
				assert.notInclude(text, TOKEN);
				assert.notInclude(text, BASIC);
			}
		}),
	);
});

describe("the checkout's retry option", () => {
	it.live("retries the listing as the option says, over the CheckoutRetry default", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const recording = ActionLogger.recording();
			yield* Effect.scoped(
				checkoutCall(options({ ref: { _tag: "Default" }, remoteUrl: leakyRemote(), retry: Schedule.recurs(1) })),
			).pipe(
				// The default this option replaces: were it read, the listing would run once.
				Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
				Effect.provide(withCheckout(Layer.merge(services(vars), recording.layer))),
				Effect.flip,
			);
			assert.strictEqual(listings(recording.entries()), 2);
		}),
	);

	it.live("attempts a failing listing once under Schedule.recurs(0)", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			const recording = ActionLogger.recording();
			yield* Effect.scoped(
				checkoutCall(options({ ref: { _tag: "Default" }, remoteUrl: leakyRemote(), retry: Schedule.recurs(0) })),
			).pipe(Effect.provide(withCheckout(Layer.merge(services(vars), recording.layer))), Effect.flip);
			assert.strictEqual(listings(recording.entries()), 1);
		}),
	);
});

/** Which network step a test makes fail, and the git member behind it. */
type NetworkStep = "listing" | "fetch" | "lfs";

/**
 * The real `Git`, with one network step's member failing every attempt as `failure` says and counting its calls.
 * The LFS case also stubs `lfsInstall`, so the test needs no git-lfs on the host.
 */
const failingGit = (step: NetworkStep, failure: (args: ReadonlyArray<string>) => GitCommandError) => {
	let attempts = 0;
	const fail = (args: ReadonlyArray<string>) =>
		Effect.suspend(() => {
			attempts += 1;
			return Effect.fail(failure(args));
		});
	const layer = Layer.effect(
		Git,
		Effect.gen(function* () {
			const git: GitShape = yield* Git;
			return {
				...git,
				...(step === "listing" ? { lsRemote: () => fail(["ls-remote"]) } : {}),
				...(step === "fetch" ? { fetchRefspecs: () => fail(["fetch"]) } : {}),
				...(step === "lfs" ? { lfsInstall: () => Effect.void, lfsFetch: () => fail(["lfs", "fetch"]) } : {}),
			};
		}),
	).pipe(Layer.provide(Git.layer));
	return { layer, attempts: () => attempts };
};

/** A refused credential as git reports it: `access` read as authentication, or one of the phrases ssh prints. */
const refused = {
	access: (args: ReadonlyArray<string>) =>
		new GitCommandError({
			kind: "failed",
			args,
			cwd: "",
			exitCode: 128,
			stderr: "fatal: denied",
			access: "authentication",
		}),
	phrase: (args: ReadonlyArray<string>) =>
		new GitCommandError({
			kind: "failed",
			args,
			cwd: "",
			exitCode: 1,
			stderr: "git@host: Permission denied (publickey).",
		}),
	/** A bare HTTP 403: refused credentials or throttling, which only a second attempt tells apart. */
	forbidden: (args: ReadonlyArray<string>) =>
		new GitCommandError({
			kind: "failed",
			args,
			cwd: "",
			exitCode: 128,
			stderr: "fatal: unable to access 'https://github.com/o/r/': The requested URL returned error: 403",
			access: "authentication",
		}),
	/** The control: a transient failure, which is retried. */
	transient: (args: ReadonlyArray<string>) =>
		new GitCommandError({ kind: "failed", args, cwd: "", exitCode: 128, stderr: "fatal: the remote end hung up" }),
};

/** One checkout whose `step` fails as `failure` says, under the caller's `retry` or else the `CheckoutRetry` default. */
const attemptsOf = (
	step: NetworkStep,
	failure: (args: ReadonlyArray<string>) => GitCommandError,
	schedule: {
		readonly retry?: Schedule.Schedule<unknown, unknown>;
		readonly checkoutRetry?: Schedule.Schedule<unknown, unknown>;
	},
) =>
	Effect.gen(function* () {
		const vars = env();
		yield* prepare(vars);
		const git = failingGit(step, failure);
		const failed = yield* Effect.scoped(
			checkoutCall(
				options({
					...(step === "listing" ? { ref: { _tag: "Default" } } : {}),
					...(step === "lfs" ? { lfs: true } : {}),
					...(schedule.retry === undefined ? {} : { retry: schedule.retry }),
				}),
			),
		).pipe(
			(program) =>
				schedule.checkoutRetry === undefined
					? program
					: Effect.provideService(program, CheckoutRetry, schedule.checkoutRetry),
			Effect.provide(withCheckout(Layer.merge(services(vars, undefined, git.layer), ActionLogger.recording().layer))),
			Effect.flip,
		);
		return { failed, attempts: git.attempts() };
	});

describe("refused credentials are never retried", () => {
	// Both schedules WOULD retry: two more attempts, with no delay, so a retry shows in the count, not the clock.
	const schedules = {
		"the CheckoutRetry default": { checkoutRetry: Schedule.recurs(2) },
		"a caller's retry": { retry: Schedule.recurs(2), checkoutRetry: Schedule.recurs(0) },
	} as const;
	for (const step of ["listing", "fetch", "lfs"] as const) {
		for (const [name, schedule] of Object.entries(schedules)) {
			it.live(`the ${step} fails CheckoutAuthError on the first attempt under ${name}`, () =>
				Effect.gen(function* () {
					for (const failure of [refused.access, refused.phrase]) {
						const { failed, attempts } = yield* attemptsOf(step, failure, schedule);
						assert.strictEqual(failed._tag, "CheckoutAuthError");
						assert.strictEqual(attempts, 1, "a refused credential is asked once");
					}
				}),
			);
		}
		it.live(`a bare 403 from the ${step} is retried, then fails CheckoutAuthError`, () =>
			Effect.gen(function* () {
				const { failed, attempts } = yield* attemptsOf(step, refused.forbidden, { retry: Schedule.recurs(2) });
				assert.strictEqual(failed._tag, "CheckoutAuthError");
				assert.strictEqual(attempts, 3, "a 403 may be throttling, so it is asked again");
			}),
		);
		it.live(`the control: a transient ${step} failure is retried under the same schedule`, () =>
			Effect.gen(function* () {
				const { failed, attempts } = yield* attemptsOf(step, refused.transient, { retry: Schedule.recurs(2) });
				// The listing of a default-branch checkout reports it as CheckoutDefaultBranchError.
				assert.strictEqual(failed._tag, step === "listing" ? "CheckoutDefaultBranchError" : "GitCommandError");
				assert.strictEqual(attempts, 3);
			}),
		);
	}
});

describe("what the checkout reads from the runner", () => {
	it.live("checks out with every GITHUB_* variable it does not use unset", () =>
		Effect.gen(function* () {
			const vars = {
				...env(),
				GITHUB_REF_NAME: "",
				GITHUB_WORKFLOW: "",
				GITHUB_JOB: "",
				GITHUB_RUN_ID: "",
				GITHUB_RUN_ATTEMPT: "",
				GITHUB_ACTOR: "",
				GITHUB_SERVER_URL: "",
				GITHUB_API_URL: "",
				GITHUB_GRAPHQL_URL: "",
				RUNNER_ARCH: "",
				RUNNER_NAME: "",
				RUNNER_TOOL_CACHE: "",
			};
			yield* prepare(vars);
			const result = yield* Effect.scoped(checkoutCall(options({ retry: Schedule.recurs(0) }))).pipe(
				Effect.provide(withCheckout(Layer.merge(services(vars), ActionLogger.recording().layer))),
			);
			assert.strictEqual(result.ref, "refs/heads/main");
		}),
	);
});

describe("the masking order", () => {
	it.effect("masks the token and its basic credential before the phase heading and before any git output", () =>
		Effect.gen(function* () {
			const vars = env();
			yield* prepare(vars);
			yield* Effect.scoped(checkoutCall(options({ retry: Schedule.recurs(0) }))).pipe(
				Effect.provide(
					withCheckout(
						Layer.mergeAll(
							services(vars, ActionOutputs.layer.pipe(Layer.provide(ActionEnvironment.layerTest(vars, {})))),
							ActionLogger.layer.pipe(Layer.provide(ActionEnvironment.layerTest(vars, {}))),
							ActionLogger.layerLogger,
						),
					),
				),
			);
			const lines = (yield* TestConsole.logLines).map(String);
			const first = (predicate: (line: string) => boolean) => lines.findIndex(predicate);
			const tokenMask = first((line) => line.includes(`::add-mask::${TOKEN}`));
			const basicMask = first((line) => line.includes(`::add-mask::${BASIC}`));
			const heading = first((line) => line.includes("Checkout own/repo @ main"));
			const git = first((line) => /\bgit\b/.test(line) && !line.includes("::add-mask::"));
			assert.isAtLeast(tokenMask, 0, "the token is masked");
			assert.isAtLeast(basicMask, 0, "the basic credential is masked");
			assert.isAbove(heading, Math.max(tokenMask, basicMask), "both masks precede the heading");
			assert.isAbove(git, heading, "git output follows the heading");
		}),
	);
});
