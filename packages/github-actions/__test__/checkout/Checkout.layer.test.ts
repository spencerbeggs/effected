// `Checkout.layer` resolves its services once, when it is built, and provides
// exactly those to each call. Everything else a call reads comes from the
// calling fiber: these tests build the layer under one value of a call-time
// reference and call it under another, so a layer that captured its whole
// build-time context and re-provided it per call would observe the build-time
// value and fail them.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Git } from "@effected/git";
import { Effect, Layer, Redacted, Schedule } from "effect";
import { ActionEnvironment } from "../../src/ActionEnvironment.js";
import { ActionLogger } from "../../src/ActionLogger.js";
import { ActionOutputs } from "../../src/ActionOutputs.js";
import { ActionState } from "../../src/ActionState.js";
import type { CheckoutOptions } from "../../src/Checkout.js";
import { Checkout } from "../../src/Checkout.js";
import { CheckoutRetry } from "../../src/internal/checkout/source.js";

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
	root = await realpath(await mkdtemp(join(tmpdir(), "checkout-layer-")));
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

/** A fresh run directory with three workspaces: the base one the environment seeds, and two to override it with. */
const run = Effect.promise(async () => {
	counter += 1;
	const base = join(root, `run-${counter}`);
	const dirs = {
		temp: join(base, "temp"),
		home: join(base, "home"),
		seeded: join(base, "seeded"),
		buildTime: join(base, "build-time"),
		callTime: join(base, "call-time"),
	};
	for (const dir of Object.values(dirs)) await mkdir(dir, { recursive: true });
	return dirs;
});

/** Everything `Checkout.layer` needs, plus the internal API client stub, with nothing reaching the network. */
const services = (dirs: { readonly temp: string; readonly home: string; readonly seeded: string }) =>
	Layer.mergeAll(
		Git.layer,
		ActionEnvironment.layerTest(
			{
				RUNNER_TEMP: dirs.temp,
				GITHUB_WORKSPACE: dirs.seeded,
				HOME: dirs.home,
				GITHUB_REPOSITORY: "own/repo",
				GITHUB_REPOSITORY_OWNER: "own",
				RUNNER_OS: process.platform === "win32" ? "Windows" : "Linux",
			},
			{},
		),
		ActionOutputs.recording().layer,
		ActionState.layerTest({ save: () => Effect.void }),
		ActionLogger.layerSilent,
		NodeCrypto.layerSecureRandom,
	).pipe(Layer.provideMerge(NodeServices.layer));

const options = (over: Partial<CheckoutOptions> = {}): CheckoutOptions => ({
	repository: { owner: "own", name: "repo" },
	ref: { _tag: "Branch", name: "main" },
	path: "repo",
	auth: { _tag: "Token", token: Redacted.make("ghs_0123456789abcdefTOKEN") },
	remoteUrl: url,
	credentials: "none",
	...over,
});

describe("Checkout.layer", () => {
	it.live("reads ActionEnvironment.withEnv overrides at the call, not when the layer is built", () =>
		Effect.gen(function* () {
			const dirs = yield* run;
			const result = yield* Effect.gen(function* () {
				const env = yield* ActionEnvironment;
				// The layer is built inside one override and called inside another.
				return yield* env.withEnv(
					{ GITHUB_WORKSPACE: dirs.buildTime },
					Effect.gen(function* () {
						const checkout = yield* Checkout;
						return yield* env.withEnv({ GITHUB_WORKSPACE: dirs.callTime }, Effect.scoped(checkout.checkout(options())));
					}).pipe(Effect.provide(Checkout.layer)),
				);
			}).pipe(Effect.provideService(CheckoutRetry, Schedule.recurs(0)), Effect.provide(services(dirs)));
			assert.strictEqual(result.path, join(dirs.callTime, "repo"));
		}),
	);

	it.live("reads the retry policy at the call, not when the layer is built", () =>
		Effect.gen(function* () {
			const dirs = yield* run;
			const retries: Array<"build" | "call"> = [];
			const policy = (label: "build" | "call") =>
				Schedule.recurs(1).pipe(Schedule.tap(() => Effect.sync(() => void retries.push(label))));
			// A remote that does not exist fails the fetch, which is retried.
			const failure = yield* Effect.gen(function* () {
				const checkout = yield* Checkout;
				return yield* Effect.scoped(
					checkout.checkout(options({ remoteUrl: `file://${join(root, "missing.git")}` })),
				).pipe(Effect.provideService(CheckoutRetry, policy("call")));
			}).pipe(
				Effect.provide(Checkout.layer),
				Effect.provideService(CheckoutRetry, policy("build")),
				Effect.provide(services(dirs)),
				Effect.flip,
			);
			assert.strictEqual(failure._tag, "GitCommandError");
			assert.deepStrictEqual(retries, ["call"]);
		}),
	);
});
