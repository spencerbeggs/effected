// @module-tag int
// Real git and a real filesystem: the whole checkout sequence against local
// `file://` bare remotes. The remotes are built once; every test checks out
// into its own mkdtemp workspace with its own RUNNER_TEMP and HOME.

import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, afterEach, assert, beforeAll, describe, it } from "@effect/vitest";
import type { GitShape } from "@effected/git";
import { Git, GitCommandError } from "@effected/git";
import type { GitSpawn } from "@effected/git/testing";
import { GitFixture } from "@effected/git/testing";
import type { Duration, FileSystem, Path } from "effect";
import { Context, Deferred, Effect, Exit, Fiber, Layer, Option, Redacted, Schedule } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ActionEnvironment } from "../../src/ActionEnvironment.js";
import { ActionLogger } from "../../src/ActionLogger.js";
import { ActionOutputs } from "../../src/ActionOutputs.js";
import { ActionState, ActionStateError } from "../../src/ActionState.js";
import type { CheckoutFailure, CheckoutOptions } from "../../src/Checkout.js";
import { Checkout } from "../../src/Checkout.js";
import type { CheckoutDefaultBranchError } from "../../src/CheckoutError.js";
import { CredentialRecord } from "../../src/internal/checkout/credentials.js";
import { CheckoutRetry } from "../../src/internal/checkout/source.js";

const WINDOWS = process.platform === "win32";
const TOKEN = "ghs_0123456789abcdefTOKEN";
const FIXTURE_ENV = { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", GIT_ALLOW_PROTOCOL: "file" };

const fixtureGit = (cwd: string, args: ReadonlyArray<string>): string =>
	execFileSync(
		"git",
		[
			"-c",
			"user.name=t",
			"-c",
			"user.email=t@t",
			"-c",
			"protocol.file.allow=always",
			"-c",
			"init.defaultBranch=main",
			// Some fixture steps run inside a bare repository, which `safe.bareRepository=explicit` refuses.
			"-c",
			"safe.bareRepository=all",
			...args,
		],
		{ cwd, env: FIXTURE_ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
	).trim();

interface Remotes {
	readonly root: string;
	readonly url: string;
	readonly otherUrl: string;
	readonly first: string;
	readonly second: string;
	readonly feature: string;
	readonly pull: string;
	readonly withSub: string;
	readonly libTip: string;
	/** A remote whose `HEAD` names a branch it does not have. */
	readonly headlessUrl: string;
	/** A remote with no commits. */
	readonly emptyUrl: string;
	/** A SHA-256 remote whose `HEAD` is `trunk`, or none when the installed git cannot make one. */
	readonly sha256: Option.Option<{ readonly url: string; readonly tip: string }>;
}

let remotes: Remotes;

beforeAll(async () => {
	const root = await realpath(await mkdtemp(join(tmpdir(), "checkout-remotes-")));
	const commit = async (repo: string, file: string, content: string, message: string) => {
		await mkdir(join(repo, file, ".."), { recursive: true });
		await writeFile(join(repo, file), content);
		fixtureGit(repo, ["add", "--", file]);
		fixtureGit(repo, ["commit", "-q", "-m", message]);
		return fixtureGit(repo, ["rev-parse", "HEAD"]);
	};

	// The submodule's remote.
	const libWork = join(root, "lib-work");
	await mkdir(libWork, { recursive: true });
	fixtureGit(libWork, ["init", "-q"]);
	const libTip = await commit(libWork, "lib.txt", "lib\n", "lib");
	const libBare = join(root, "lib.git");
	fixtureGit(root, ["clone", "-q", "--bare", libWork, libBare]);

	const work = join(root, "work");
	await mkdir(work, { recursive: true });
	fixtureGit(work, ["init", "-q"]);
	await writeFile(join(work, "README.md"), "readme\n");
	await mkdir(join(work, "src"), { recursive: true });
	await writeFile(join(work, "src", "a.txt"), "a\n");
	await mkdir(join(work, "docs"), { recursive: true });
	await writeFile(join(work, "docs", "b.txt"), "b\n");
	fixtureGit(work, ["add", "."]);
	fixtureGit(work, ["commit", "-q", "-m", "first"]);
	const first = fixtureGit(work, ["rev-parse", "HEAD"]);
	fixtureGit(work, ["tag", "-a", "v1", "-m", "v1"]);

	fixtureGit(work, ["checkout", "-q", "-b", "feature/x"]);
	const feature = await commit(work, "feature.txt", "feature\n", "feature");
	fixtureGit(work, ["checkout", "-q", "main"]);

	fixtureGit(work, ["checkout", "-q", "-b", "pr"]);
	const pull = await commit(work, "pr.txt", "pr\n", "Merge pr into main");
	fixtureGit(work, ["checkout", "-q", "main"]);

	fixtureGit(work, ["checkout", "-q", "-b", "with-sub"]);
	fixtureGit(work, ["submodule", "add", "-q", `file://${libBare}`, "lib"]);
	fixtureGit(work, ["commit", "-q", "-m", "add submodule"]);
	const withSub = fixtureGit(work, ["rev-parse", "HEAD"]);
	fixtureGit(work, ["checkout", "-q", "main"]);

	const second = await commit(work, "second.txt", "second\n", "second");

	const bare = join(root, "remote.git");
	fixtureGit(root, ["clone", "-q", "--bare", work, bare]);
	fixtureGit(bare, ["update-ref", "refs/pull/1/merge", pull]);
	fixtureGit(bare, ["config", "uploadpack.allowFilter", "true"]);

	const otherWork = join(root, "other-work");
	await mkdir(otherWork, { recursive: true });
	fixtureGit(otherWork, ["init", "-q"]);
	await commit(otherWork, "other.txt", "other\n", "other");
	const otherBare = join(root, "other.git");
	fixtureGit(root, ["clone", "-q", "--bare", otherWork, otherBare]);
	// Its default branch is master: what the remote's HEAD names, not the fixture's own default.
	fixtureGit(otherBare, ["update-ref", "refs/heads/master", "refs/heads/main"]);
	fixtureGit(otherBare, ["symbolic-ref", "HEAD", "refs/heads/master"]);

	const headless = join(root, "headless.git");
	fixtureGit(root, ["clone", "-q", "--bare", otherWork, headless]);
	fixtureGit(headless, ["symbolic-ref", "HEAD", "refs/heads/gone"]);

	const empty = join(root, "empty.git");
	fixtureGit(root, ["init", "-q", "--bare", empty]);

	// git 2.29 creates SHA-256 repositories; one that cannot leaves the SHA-256 test skipped, saying why.
	let sha256 = Option.none<{ readonly url: string; readonly tip: string }>();
	try {
		const work256 = join(root, "work256");
		fixtureGit(root, ["init", "-q", "--object-format=sha256", "-b", "trunk", work256]);
		const tip = await commit(work256, "wide.txt", "wide\n", "wide");
		const bare256 = join(root, "remote256.git");
		fixtureGit(root, ["clone", "-q", "--bare", work256, bare256]);
		sha256 = Option.some({ url: `file://${bare256}`, tip });
	} catch {
		// Left none: the installed git cannot create a SHA-256 repository.
	}

	remotes = {
		root,
		url: `file://${bare}`,
		otherUrl: `file://${otherBare}`,
		first,
		second,
		feature,
		pull,
		withSub,
		libTip,
		headlessUrl: `file://${headless}`,
		emptyUrl: `file://${empty}`,
		sha256,
	};
});

afterAll(async () => {
	await rm(remotes.root, { recursive: true, force: true });
});

interface Workspace {
	readonly root: string;
	readonly workspace: string;
	readonly runnerTemp: string;
	readonly home: string;
	readonly saved: Array<{ readonly key: string; readonly value: unknown }>;
}

const roots: Array<string> = [];
afterEach(async () => {
	for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const workspace = async (): Promise<Workspace> => {
	const root = await realpath(await mkdtemp(join(tmpdir(), "checkout-ws-")));
	roots.push(root);
	const ws = { root, workspace: join(root, "ws"), runnerTemp: join(root, "temp"), home: join(root, "home"), saved: [] };
	for (const dir of [ws.workspace, ws.runnerTemp, ws.home]) await mkdir(dir, { recursive: true });
	return ws;
};

interface Faults {
	readonly git?: Layer.Layer<Git, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path>;
	readonly state?: Layer.Layer<ActionState>;
}

/**
 * git 2.38+ refuses a `file://` submodule remote unless the environment allows it, so every git step under test runs
 * with `GIT_ALLOW_PROTOCOL=file` through its run options, which reach each spawned git and its children.
 */
const provideFor =
	(w: Workspace, faults: Faults = {}) =>
	<A, E, R>(effect: Effect.Effect<A, E, R>) =>
		Git.withRunOptions(effect, { env: { GIT_ALLOW_PROTOCOL: "file" } }).pipe(Effect.provide(layerFor(w, faults)));

const layerFor = (w: Workspace, faults: Faults = {}) =>
	Checkout.layer.pipe(
		Layer.provideMerge(
			Layer.mergeAll(
				faults.git ?? Git.layer,
				ActionEnvironment.layerTest(
					{
						RUNNER_TEMP: w.runnerTemp,
						GITHUB_WORKSPACE: w.workspace,
						HOME: w.home,
						GITHUB_REPOSITORY: "own/repo",
						GITHUB_REPOSITORY_OWNER: "own",
						RUNNER_OS: WINDOWS ? "Windows" : process.platform === "darwin" ? "macOS" : "Linux",
						USERDOMAIN: process.env.USERDOMAIN ?? "",
						USERNAME: process.env.USERNAME ?? "",
					},
					{},
				),
				ActionOutputs.recording().layer,
				faults.state ??
					ActionState.layerTest({
						save: (key, value) => Effect.sync(() => void w.saved.push({ key, value })),
					}),
				ActionLogger.layerSilent,
				// No HTTP client and no GitHub client: a checkout that needed either would not build.
				NodeCrypto.layerSecureRandom,
			).pipe(Layer.provideMerge(NodeServices.layer)),
		),
	);

/** The service's `checkout`, from whichever `Checkout` layer the test provides. */
const checkoutCall = (options: CheckoutOptions) => Checkout.use((service) => service.checkout(options));

const base = (over: Partial<CheckoutOptions> = {}): CheckoutOptions => ({
	repository: { owner: "own", name: "repo" },
	ref: { _tag: "Branch", name: "main" },
	path: "repo",
	auth: { _tag: "Token", token: Redacted.make(TOKEN) },
	remoteUrl: remotes.url,
	...over,
});

const checkout = (w: Workspace, options: CheckoutOptions, faults: Faults = {}) =>
	Effect.scoped(checkoutCall(options)).pipe(
		Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
		provideFor(w, faults),
	);

/** The real `Git`, except that writing the first `includeIf` entry fails: after the credentials file exists. */
const includeIfFails: Layer.Layer<
	Git,
	never,
	ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> = Layer.effect(
	Git,
	Effect.map(
		Git.useSync((git) => git),
		(real) => ({
			...real,
			configSet: (cwd: string, key: string, value: string, options?: { readonly file?: string }) =>
				key.startsWith("includeIf.")
					? Effect.fail(
							new GitCommandError({ kind: "failed", args: ["config", key], cwd, exitCode: 1, stderr: "injected" }),
						)
					: real.configSet(cwd, key, value, options),
		}),
	),
).pipe(Layer.provide(Git.layer));

const repoOf = (w: Workspace) => join(w.workspace, "repo");
const exists = (path: string) =>
	stat(path).then(
		() => true,
		() => false,
	);
const credentialFiles = async (w: Workspace) =>
	(await readdir(w.runnerTemp)).filter((name) => /^git-credentials-.*\.config$/.test(name));

const ok = async <A, E>(effect: Effect.Effect<A, E, never>): Promise<A> => {
	const exit = await Effect.runPromiseExit(effect);
	if (Exit.isFailure(exit)) assert.fail(String(exit.cause));
	return (exit as Exit.Success<A, E>).value;
};

const failureTag = async <A, E>(effect: Effect.Effect<A, E, never>): Promise<string> => {
	const exit = await Effect.runPromiseExit(effect);
	assert.isTrue(Exit.isFailure(exit), "expected a failure");
	const failure = Exit.isFailure(exit) ? Option.getOrUndefined(Exit.findErrorOption(exit)) : undefined;
	return (failure as { _tag?: string } | undefined)?._tag ?? String(exit);
};

describe("Checkout.checkout against a file:// remote", () => {
	it("checks out a branch shallowly", async () => {
		const w = await workspace();
		const result = await ok(checkout(w, base({ credentials: "none" })));
		const repo = repoOf(w);
		assert.strictEqual(fixtureGit(repo, ["rev-parse", "HEAD"]), remotes.second);
		assert.strictEqual(fixtureGit(repo, ["rev-parse", "--abbrev-ref", "HEAD"]), "main");
		assert.isTrue(await exists(join(repo, ".git", "shallow")));
		assert.strictEqual(result.ref, "refs/heads/main");
		assert.strictEqual(result.commit, remotes.second);
		assert.strictEqual(result.path, repo);
		assert.deepStrictEqual(result.repository, { owner: "own", name: "repo" });
	});

	it("checks out an annotated tag detached", async () => {
		const w = await workspace();
		const result = await ok(checkout(w, base({ ref: { _tag: "Tag", name: "v1" }, credentials: "none" })));
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "HEAD"]), remotes.first);
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "--abbrev-ref", "HEAD"]), "HEAD");
		assert.strictEqual(result.ref, "refs/tags/v1");
	});

	it("checks out a bare commit", async () => {
		const w = await workspace();
		const result = await ok(checkout(w, base({ ref: { _tag: "Commit", sha: remotes.first }, credentials: "none" })));
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "HEAD"]), remotes.first);
		assert.strictEqual(result.ref, "");
		assert.strictEqual(result.commit, remotes.first);
	});

	it("checks out a pull request merge ref", async () => {
		const w = await workspace();
		const result = await ok(
			checkout(w, base({ ref: { _tag: "PullRequest", number: 1, kind: "merge" }, credentials: "none" })),
		);
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "HEAD"]), remotes.pull);
		assert.strictEqual(result.ref, "refs/pull/1/merge");
	});

	it("resolves an unqualified ref through the remote-tracking branch", async () => {
		const w = await workspace();
		await ok(checkout(w, base({ ref: { _tag: "Ref", ref: "feature/x" }, credentials: "none" })));
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "HEAD"]), remotes.feature);
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "--abbrev-ref", "HEAD"]), "feature/x");
	});

	it("fails CheckoutRefNotFoundError for an unknown unqualified ref", async () => {
		const w = await workspace();
		assert.strictEqual(
			await failureTag(checkout(w, base({ ref: { _tag: "Ref", ref: "nope" }, credentials: "none" }))),
			"CheckoutRefNotFoundError",
		);
	});

	it("fails CheckoutRefNotFoundError for an unknown branch", async () => {
		const w = await workspace();
		assert.strictEqual(
			await failureTag(checkout(w, base({ ref: { _tag: "Branch", name: "missing" }, credentials: "none" }))),
			"CheckoutRefNotFoundError",
		);
	});

	it("fails CheckoutCommitMismatchError when a tag no longer points at the pinned commit", async () => {
		const w = await workspace();
		assert.strictEqual(
			await failureTag(
				checkout(w, base({ ref: { _tag: "Tag", name: "v1", commit: remotes.second }, credentials: "none" })),
			),
			"CheckoutCommitMismatchError",
		);
	});

	it("fetches the full history and the tags with depth full", async () => {
		const w = await workspace();
		await ok(checkout(w, base({ depth: "full", credentials: "none" })));
		const repo = repoOf(w);
		assert.isFalse(await exists(join(repo, ".git", "shallow")));
		assert.strictEqual(fixtureGit(repo, ["rev-list", "--count", "HEAD"]), "2");
		assert.strictEqual(fixtureGit(repo, ["tag", "--list"]), "v1");
	});

	it("leaves only the cone and the root files in a sparse checkout", async () => {
		const w = await workspace();
		await ok(checkout(w, base({ sparse: { patterns: ["src"] }, credentials: "none" })));
		const entries = (await readdir(repoOf(w))).filter((name) => name !== ".git").sort();
		assert.deepStrictEqual(entries, ["README.md", "second.txt", "src"]);
	});

	it("populates submodules recursively", async () => {
		const w = await workspace();
		await ok(
			checkout(w, base({ ref: { _tag: "Branch", name: "with-sub" }, submodules: "recursive", credentials: "none" })),
		);
		assert.strictEqual(await readFile(join(repoOf(w), "lib", "lib.txt"), "utf8"), "lib\n");
		assert.strictEqual(fixtureGit(join(repoOf(w), "lib"), ["rev-parse", "HEAD"]), remotes.libTip);
	});
});

describe("an existing directory", () => {
	it("reuses a repository of the same remote, deleting local branches and untracked files", async () => {
		const w = await workspace();
		await ok(checkout(w, base({ credentials: "none" })));
		const repo = repoOf(w);
		await writeFile(join(repo, "untracked.txt"), "x\n");
		await writeFile(join(repo, ".git", "marker"), "kept when reused\n");
		fixtureGit(repo, ["branch", "local"]);

		await ok(checkout(w, base({ credentials: "none" })));
		assert.isTrue(await exists(join(repo, ".git", "marker")), "the repository was reused");
		assert.isFalse(await exists(join(repo, "untracked.txt")));
		assert.strictEqual(fixtureGit(repo, ["branch", "--list", "local"]), "");
		assert.strictEqual(fixtureGit(repo, ["rev-parse", "HEAD"]), remotes.second);
	});

	it("empties the directory and starts a fresh repository for a different remote", async () => {
		const w = await workspace();
		await ok(checkout(w, base({ credentials: "none" })));
		const repo = repoOf(w);
		await writeFile(join(repo, ".git", "marker"), "gone when replaced\n");

		await ok(checkout(w, base({ remoteUrl: remotes.otherUrl, credentials: "none" })));
		assert.isFalse(await exists(join(repo, ".git", "marker")));
		assert.isFalse(await exists(join(repo, "README.md")));
		assert.isTrue(await exists(join(repo, "other.txt")));
		assert.throws(() => fixtureGit(repo, ["cat-file", "-e", remotes.second]));
	});
});

describe("credential lifetimes", () => {
	const includeIf = async (w: Workspace) =>
		(await readFile(join(repoOf(w), ".git", "config"), "utf8")).includes("includeIf");

	it('"none" leaves no credentials file and no includeIf when it returns', async () => {
		const w = await workspace();
		await ok(checkout(w, base({ credentials: "none" })));
		assert.deepStrictEqual(await credentialFiles(w), []);
		assert.isFalse(await includeIf(w));
		assert.deepStrictEqual(w.saved, []);
	});

	it('"action" keeps the credentials until the scope closes', async () => {
		const w = await workspace();
		let during: { readonly files: number; readonly includeIf: boolean } | undefined;
		await ok(
			Effect.scoped(
				Effect.gen(function* () {
					yield* checkoutCall(base({ credentials: "action" }));
					during = yield* Effect.promise(async () => ({
						files: (await credentialFiles(w)).length,
						includeIf: await includeIf(w),
					}));
				}),
			).pipe(Effect.provideService(CheckoutRetry, Schedule.recurs(0)), provideFor(w)),
		);
		assert.deepStrictEqual(during, { files: 1, includeIf: true });
		assert.deepStrictEqual(await credentialFiles(w), []);
		assert.isFalse(await includeIf(w));
	});

	it('"action" persists core.sshCommand for an SSH checkout until the scope closes', async () => {
		const w = await workspace();
		const auth = { _tag: "Ssh", key: Redacted.make("-----KEY-----\n"), token: Redacted.make(TOKEN) } as const;
		const sshCommand = () => {
			try {
				return fixtureGit(repoOf(w), ["config", "--local", "--get", "core.sshCommand"]);
			} catch {
				return undefined;
			}
		};
		let during: string | undefined;
		await ok(
			Effect.scoped(
				Effect.gen(function* () {
					yield* checkoutCall(base({ auth, credentials: "action" }));
					during = sshCommand();
				}),
			).pipe(Effect.provideService(CheckoutRetry, Schedule.recurs(0)), provideFor(w)),
		);
		assert.isDefined(during);
		assert.include(during ?? "", "UserKnownHostsFile=");
		assert.isUndefined(sshCommand());
		assert.deepStrictEqual(await readdir(w.runnerTemp), []);
	});

	it('"action" removes the credentials when the checkout fails', async () => {
		const w = await workspace();
		assert.strictEqual(
			await failureTag(
				checkout(w, base({ ref: { _tag: "Tag", name: "v1", commit: remotes.second }, credentials: "action" })),
			),
			"CheckoutCommitMismatchError",
		);
		assert.deepStrictEqual(await credentialFiles(w), []);
		assert.isFalse(await includeIf(w));
	});

	it('"action" removes the credentials when the scope is interrupted after checkout returns', async () => {
		const w = await workspace();
		const observed = await ok(
			Effect.gen(function* () {
				const returned = yield* Deferred.make<void>();
				const fiber = yield* Effect.forkChild(
					Effect.scoped(
						Effect.andThen(
							checkoutCall(base({ credentials: "action" })),
							Effect.andThen(Deferred.succeed(returned, undefined), Effect.never),
						),
					),
				);
				yield* Deferred.await(returned);
				const before = yield* Effect.promise(() => credentialFiles(w));
				yield* Fiber.interrupt(fiber);
				return before.length;
			}).pipe(Effect.provideService(CheckoutRetry, Schedule.recurs(0)), provideFor(w)),
		);
		assert.strictEqual(observed, 1);
		assert.deepStrictEqual(await credentialFiles(w), []);
		assert.isFalse(await includeIf(w));
	});

	it('"job" keeps the credentials, discards the temporary global config and saves the record', async () => {
		const w = await workspace();
		await ok(checkout(w, base({ credentials: "job" })));
		assert.lengthOf(await credentialFiles(w), 1);
		assert.isTrue(await includeIf(w));
		// Only the credentials file is left under RUNNER_TEMP: the temporary global config's directory is gone.
		assert.deepStrictEqual(await readdir(w.runnerTemp), await credentialFiles(w));
		assert.lengthOf(w.saved, 1);
		const saved = w.saved[0];
		assert.strictEqual(saved?.key, "effected-checkout");
		assert.instanceOf(saved?.value, CredentialRecord);
		const record = saved?.value as CredentialRecord;
		assert.strictEqual(record.repositoryPath, repoOf(w));
		assert.isTrue(Option.isSome(record.credentialsFile));
		assert.isTrue(Option.isNone(record.temporaryGlobalConfig));
		assert.isTrue(record.safeDirectory);
	});

	for (const credentials of ["none", "action", "job"] as const) {
		it(`"${credentials}" rolls back a configure that fails after writing the token and the SSH key`, async () => {
			const w = await workspace();
			const auth = { _tag: "Ssh", key: Redacted.make("-----KEY-----\n"), token: Redacted.make(TOKEN) } as const;
			assert.strictEqual(
				await failureTag(checkout(w, base({ auth, credentials }), { git: includeIfFails })),
				"GitCommandError",
			);
			// Nothing at all is left: no credentials file, no SSH key, no known hosts, no temporary global config.
			assert.deepStrictEqual(await readdir(w.runnerTemp), []);
			assert.deepStrictEqual(w.saved, []);
		});
	}

	it('a second "job" checkout of another path under the same stateKey is refused before it writes anything', async () => {
		const w = await workspace();
		const both = Effect.gen(function* () {
			yield* Effect.scoped(checkoutCall(base({ credentials: "job" })));
			// The same path again replaces the first checkout's credentials, so it may share the key.
			yield* Effect.scoped(checkoutCall(base({ credentials: "job" })));
			const before = yield* Effect.promise(() => readdir(w.runnerTemp));
			const error = yield* Effect.flip(Effect.scoped(checkoutCall(base({ credentials: "job", path: "other" }))));
			assert.deepStrictEqual(yield* Effect.promise(() => readdir(w.runnerTemp)), before);
			return error;
		}).pipe(Effect.provideService(CheckoutRetry, Schedule.recurs(0)), provideFor(w));
		const error = await ok(both);
		assert.strictEqual(error._tag, "CheckoutStateKeyInUseError");
		assert.strictEqual(w.saved.length, 2);
		assert.isFalse(await exists(join(w.workspace, "other", ".git")));
		// Its own key is fine.
		await ok(checkout(w, base({ credentials: "job", path: "other", stateKey: "other-checkout" })));
	});

	it('"job" removes the credentials when saving the record fails', async () => {
		const w = await workspace();
		const state = ActionState.layerTest({
			save: (key) => Effect.fail(new ActionStateError({ reason: "writeFailed", key })),
		});
		assert.strictEqual(await failureTag(checkout(w, base({ credentials: "job" }), { state })), "ActionStateError");
		assert.deepStrictEqual(await readdir(w.runnerTemp), []);
		assert.isFalse(await includeIf(w));
	});
});

/** `@effected/git`'s run options, read by their key, so a test sees the ceiling a spawn inherits. */
const RunOptions = Context.Reference<{ readonly timeout?: Duration.Input }>("@effected/git/GitRunOptions", {
	defaultValue: () => ({}),
});

/** The real `Git`, recording the timeout in force for a few of its non-network members. */
const recordingTimeouts = (
	seen: Map<string, Duration.Input | undefined>,
): Layer.Layer<Git, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path> =>
	Layer.effect(
		Git,
		Effect.map(
			Git.useSync((git) => git),
			(real): GitShape => {
				const record = <A, E>(name: string, effect: Effect.Effect<A, E>) =>
					Effect.flatMap(RunOptions, (options) => {
						seen.set(name, options.timeout);
						return effect;
					});
				return {
					...real,
					version: (...args) => record("version", real.version(...args)),
					sparseCheckoutDisable: (...args) => record("sparseCheckoutDisable", real.sparseCheckoutDisable(...args)),
					checkout: (...args) => record("checkout", real.checkout(...args)),
				};
			},
		),
	).pipe(Layer.provide(Git.layer));

const failureOf = async <A, E>(effect: Effect.Effect<A, E, never>): Promise<unknown> => {
	const exit = await Effect.runPromiseExit(effect);
	assert.isTrue(Exit.isFailure(exit), "expected a failure");
	return Exit.isFailure(exit) ? Option.getOrUndefined(Exit.findErrorOption(exit)) : undefined;
};

/**
 * The options with no `remoteUrl`, so the checkout derives `https://github.com/<owner>/<name>`, while the workspace's
 * global config rewrites that URL to a local remote: the temporary global config the checkout runs under is seeded
 * from it.
 */
const viaDerivedUrl = async (w: Workspace, options: CheckoutOptions, remote: string): Promise<CheckoutOptions> => {
	const { remoteUrl: _ignored, ...derived } = options;
	const name = options.repository?.name ?? "repo";
	await writeFile(join(w.home, ".gitconfig"), `[url "${remote}"]\n\tinsteadOf = https://github.com/own/${name}\n`);
	return derived;
};

/** The checkout, with every git process its `Git` members spawn, and `include.path` as each one read it. */
const recorded = (w: Workspace, options: CheckoutOptions, faults: Faults = {}) =>
	GitFixture.recordSpawns(Effect.scoped(checkoutCall(options)), { config: ["include.path"] }).pipe(
		Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
		provideFor(w, faults),
	);

/** A spawn's git subcommand: the first argument after `git` that is neither a `-c` pair nor an option. */
const verbOf = (spawn: GitSpawn): string | undefined => {
	for (let index = 1; index < spawn.argv.length; index += 1) {
		const arg = spawn.argv[index] ?? "";
		if (arg === "-c") index += 1;
		else if (!arg.startsWith("-")) return arg;
	}
	return undefined;
};

/** The `ls-remote` processes the checkout itself started, each argv from `ls-remote` on. */
const listings = (spawns: ReadonlyArray<GitSpawn>): ReadonlyArray<ReadonlyArray<string>> =>
	spawns
		.filter((spawn) => !spawn.child && verbOf(spawn) === "ls-remote")
		.map((spawn) => spawn.argv.slice(spawn.argv.indexOf("ls-remote")));

describe("the object format", () => {
	it("initializes with the detected sha1 even when git's own default is sha256", async () => {
		const w = await workspace();
		const program = checkout(w, base({ ref: { _tag: "Commit", sha: remotes.second }, credentials: "none" }));
		await ok(Git.withRunOptions(program, { env: { GIT_DEFAULT_HASH: "sha256" } }));
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "--show-object-format"]), "sha1");
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "HEAD"]), remotes.second);
	});

	it("reads an unpinned checkout's sha1 from the listing even when git's own default is sha256", async () => {
		const w = await workspace();
		await ok(Git.withRunOptions(checkout(w, base({ credentials: "none" })), { env: { GIT_DEFAULT_HASH: "sha256" } }));
		assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "--show-object-format"]), "sha1");
	});

	for (const ref of [{ _tag: "Branch", name: "trunk" }, { _tag: "Default" }] as const) {
		it(`checks out an unpinned ${ref._tag} of a SHA-256 remote, reading the format from the listing`, async (context) => {
			if (Option.isNone(remotes.sha256)) {
				context.skip("the installed git cannot create a SHA-256 repository");
				return;
			}
			const remote = remotes.sha256.value;
			const w = await workspace();
			const result = await ok(checkout(w, base({ ref, remoteUrl: remote.url, credentials: "none" })));
			assert.strictEqual(fixtureGit(repoOf(w), ["rev-parse", "--show-object-format"]), "sha256");
			assert.strictEqual(result.commit, remote.tip);
			assert.strictEqual(result.ref, "refs/heads/trunk");
		});
	}
});

describe("the step timeout", () => {
	it("runs every git step, not only the network ones, under the 30 minute ceiling", async () => {
		const w = await workspace();
		const seen = new Map<string, Duration.Input | undefined>();
		await ok(checkout(w, base({ credentials: "none" }), { git: recordingTimeouts(seen) }));
		assert.deepStrictEqual(Object.fromEntries(seen), {
			version: "30 minutes",
			sparseCheckoutDisable: "30 minutes",
			checkout: "30 minutes",
		});
	});
});

describe("the remote listing", () => {
	it("takes the default branch from the remote's HEAD in the one listing that also settles the format", async () => {
		const w = await workspace();
		const [result, spawns] = await ok(
			recorded(w, base({ ref: { _tag: "Default" }, remoteUrl: remotes.otherUrl, credentials: "none" })),
		);
		assert.strictEqual(result.ref, "refs/heads/master");
		assert.deepStrictEqual(listings(spawns), [["ls-remote", "--symref", remotes.otherUrl, "HEAD"]]);
	});

	it("lists HEAD and the wanted ref, once, for an unpinned branch", async () => {
		const w = await workspace();
		const [, spawns] = await ok(recorded(w, base({ credentials: "none" })));
		assert.deepStrictEqual(listings(spawns), [["ls-remote", "--symref", remotes.url, "HEAD", "refs/heads/main"]]);
	});

	for (const ref of [
		{ _tag: "Commit", sha: "second" },
		{ _tag: "Branch", name: "main", commit: "second" },
	] as const) {
		it(`spawns no listing for ${ref._tag} pinned to a full commit`, async () => {
			const w = await workspace();
			const pinned =
				ref._tag === "Commit" ? { _tag: "Commit" as const, sha: remotes.second } : { ...ref, commit: remotes.second };
			const [result, spawns] = await ok(recorded(w, base({ ref: pinned, credentials: "none" })));
			assert.strictEqual(result.commit, remotes.second);
			assert.deepStrictEqual(listings(spawns), []);
			// The only network spawn on this path is the one fetch.
			const own = spawns.filter((spawn) => !spawn.child).map(verbOf);
			assert.deepStrictEqual(
				own.filter((verb) => verb === "fetch" || verb === "ls-remote"),
				["fetch"],
			);
		});
	}

	it("lists nothing when it reuses a repository to fetch a ref, and lists origin once for its default branch", async () => {
		const w = await workspace();
		await ok(checkout(w, base({ credentials: "none" })));
		const [, branch] = await ok(recorded(w, base({ credentials: "none" })));
		assert.deepStrictEqual(listings(branch), []);
		const [result, head] = await ok(recorded(w, base({ ref: { _tag: "Default" }, credentials: "none" })));
		assert.strictEqual(result.ref, "refs/heads/main");
		assert.deepStrictEqual(listings(head), [["ls-remote", "--symref", "origin", "HEAD"]]);
	});

	it("authenticates the listing before init from the staged credentials file", async () => {
		const w = await workspace();
		const [, spawns] = await ok(recorded(w, base({ credentials: "none" })));
		const listing = spawns.find((spawn) => !spawn.child && spawn.argv.includes("ls-remote"));
		const included = listing?.config.filter((entry) => entry.key === "include.path") ?? [];
		assert.lengthOf(included, 1);
		assert.strictEqual(included[0]?.scope, "command");
		assert.match(included[0]?.value ?? "", /git-credentials-[0-9a-f-]+\.config$/);
		// Nothing is left: the file it named was removed with the rest under "none".
		assert.deepStrictEqual(await credentialFiles(w), []);
	});

	it("never reads an enclosing repository's config for the listing before init", async () => {
		const w = await workspace();
		// The workspace is itself a repository whose config would send the listing to a remote that does not exist.
		fixtureGit(w.workspace, ["init", "-q"]);
		fixtureGit(w.workspace, ["config", `url.file://${join(w.root, "nowhere.git")}.insteadOf`, remotes.url]);
		const result = await ok(checkout(w, base({ ref: { _tag: "Default" }, credentials: "none" })));
		assert.strictEqual(result.ref, "refs/heads/main");
	});

	it("follows a derived GitHub URL's rewrite to the remote and takes its HEAD", async () => {
		const w = await workspace();
		const options = await viaDerivedUrl(w, base({ ref: { _tag: "Default" }, credentials: "none" }), remotes.otherUrl);
		const result = await ok(checkout(w, options));
		assert.strictEqual(result.ref, "refs/heads/master");
	});

	it("gives a wiki its remote's real HEAD, not master", async () => {
		const w = await workspace();
		const options = await viaDerivedUrl(
			w,
			base({ repository: { owner: "own", name: "repo.wiki" }, ref: { _tag: "Default" }, credentials: "none" }),
			remotes.url,
		);
		const result = await ok(checkout(w, options));
		assert.strictEqual(result.ref, "refs/heads/main");
	});

	it("needs no token: an Ssh auth without one lists and checks out", async () => {
		const w = await workspace();
		const auth = { _tag: "Ssh", key: Redacted.make("-----KEY-----\n") } as const;
		const result = await ok(checkout(w, base({ auth, ref: { _tag: "Default" }, credentials: "none" })));
		assert.strictEqual(result.ref, "refs/heads/main");
	});

	it("fails CheckoutServerUrlError, not a defect, for a serverUrl without a scheme", async () => {
		const w = await workspace();
		const { remoteUrl: _ignored, ...derived } = base({ serverUrl: "ghe.example.com", credentials: "none" });
		assert.strictEqual(await failureTag(checkout(w, derived)), "CheckoutServerUrlError");
	});

	for (const [name, url] of [
		["whose HEAD names a missing branch", () => remotes.headlessUrl],
		["with no commits", () => remotes.emptyUrl],
	] as const) {
		for (const credentials of ["none", "job"] as const) {
			it(`fails CheckoutDefaultBranchError for a remote ${name}, leaving nothing behind under "${credentials}"`, async () => {
				const w = await workspace();
				const error = (await failureOf(
					checkout(w, base({ ref: { _tag: "Default" }, remoteUrl: url(), credentials })),
				)) as CheckoutDefaultBranchError;
				assert.strictEqual(error._tag, "CheckoutDefaultBranchError");
				assert.strictEqual(error.detail, "the remote names no HEAD");
				assert.strictEqual(error.reason, "noHead");
				assert.strictEqual(Checkout.classify(error), "notFound");
				// Refused at the listing, before `init`: no repository, no credential file, no saved record.
				assert.isFalse(await exists(join(repoOf(w), ".git")));
				assert.deepStrictEqual(await readdir(w.runnerTemp), []);
				assert.deepStrictEqual(w.saved, []);
			});
		}
	}

	it("fails CheckoutDefaultBranchError carrying what git said when the listing fails, with no token in it", async () => {
		const w = await workspace();
		const missing = `file://${join(w.root, "missing.git")}`;
		const error = (await failureOf(
			checkout(w, base({ ref: { _tag: "Default" }, remoteUrl: missing }), {}),
		)) as CheckoutDefaultBranchError;
		assert.strictEqual(error._tag, "CheckoutDefaultBranchError");
		assert.include(error.detail, "does not appear to be a git repository");
		// The message is the kit's words; git's text is rendered on request.
		assert.notInclude(error.message, error.detail);
		assert.include(error.message, "the remote repository was not found");
		assert.include(error.messageWithOutput(), error.detail);
		assert.notInclude(error.messageWithOutput(), TOKEN);
		assert.strictEqual(error.reason, "listingFailed");
		assert.strictEqual(error.access, "not-found");
		assert.strictEqual(Checkout.classify(error), "notFound");
		// The staged credentials file is gone, and nothing was saved.
		assert.deepStrictEqual(await readdir(w.runnerTemp), []);
		assert.deepStrictEqual(w.saved, []);
	});

	it("carries git's unreachable reading when the default branch listing cannot connect, and classify reads git", async () => {
		const w = await workspace();
		// A closed loopback port: git reports `Failed to connect to`, with no network involved. The suite allows only
		// the file transport, so this one listing allows https.
		const closed = "https://127.0.0.1:1/own/repo.git";
		const error = (await failureOf(
			Git.withRunOptions(
				Effect.scoped(checkoutCall(base({ ref: { _tag: "Default" }, remoteUrl: closed, credentials: "none" }))),
				{ env: { GIT_ALLOW_PROTOCOL: "https" } },
			).pipe(Effect.provideService(CheckoutRetry, Schedule.recurs(0)), provideFor(w)),
		)) as CheckoutDefaultBranchError;
		assert.strictEqual(error._tag, "CheckoutDefaultBranchError");
		assert.include(error.detail, "Failed to connect to");
		assert.strictEqual(error.reason, "listingFailed");
		assert.strictEqual(error.access, "unreachable");
		assert.strictEqual(Checkout.classify(error), "git");
		assert.notInclude(error.message, TOKEN);
	});

	it("classifies a default branch listing that failed with no access reading as git, not notFound", async () => {
		const w = await workspace();
		// The suite allows only the file transport, so git refuses an https remote before connecting, saying nothing
		// about the repository: a failure git's stderr takes no access reading from, like a TLS error or a timeout.
		const refused = "https://127.0.0.1:1/own/repo.git";
		const error = (await failureOf(
			Effect.scoped(checkoutCall(base({ ref: { _tag: "Default" }, remoteUrl: refused, credentials: "none" }))).pipe(
				Effect.provideService(CheckoutRetry, Schedule.recurs(0)),
				provideFor(w),
			),
		)) as CheckoutDefaultBranchError;
		assert.strictEqual(error._tag, "CheckoutDefaultBranchError");
		assert.strictEqual(error.reason, "listingFailed");
		assert.isUndefined(error.access);
		assert.strictEqual(Checkout.classify(error), "git");
	});

	it("fails git's own error when a listing only for the format fails, and classify reads it", async () => {
		const w = await workspace();
		const missing = `file://${join(w.root, "missing.git")}`;
		const error = (await failureOf(checkout(w, base({ remoteUrl: missing, credentials: "none" })))) as CheckoutFailure;
		assert.strictEqual(error._tag, "GitCommandError");
		assert.strictEqual(Checkout.classify(error), "notFound");
		assert.isFalse(await exists(join(repoOf(w), ".git")), "nothing was initialized");
	});
});
