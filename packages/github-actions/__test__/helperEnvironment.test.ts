import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, describe, it } from "@effect/vitest";
import { ScriptedSpawner } from "@effected/commands/testing";
import { Git } from "@effected/git";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Option, Path, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import type { FileBlobTransfer } from "../src/index.js";
import { ActionCache, ActionEnvironment, ActionOutputs, Artifact, ToolInstaller } from "../src/index.js";
import { stage } from "../src/internal/checkout/credentials.js";
import type { Settings } from "../src/internal/checkout/settings.js";
import { RESULTS_ENV, json, twirpFetch } from "./results.js";

/**
 * The environment of every program this package starts for its own work: the archivers behind `Artifact`,
 * `ToolInstaller` and `ActionCache`, and the checkout's `icacls`. None of them needs the action's inputs, saved state
 * or runtime tokens, nor the step's command files, so none of those reaches them. Everything else does.
 *
 * @remarks
 * The spawner is scripted, so what is asserted is the block each command was handed. `extendEnv: false` is half of
 * the claim: without it the spawner merges `process.env` back in, private variables included. The ambient
 * `npm --version` probe, the one other such program, has the same case in `PackageManagerInstaller.test.ts`.
 */

/** What a helper must not see, in the runner's own spelling. */
const PRIVATE: Readonly<Record<string, string>> = {
	...RESULTS_ENV,
	INPUT_TOKEN: "an input",
	STATE_PHASE: "a saved state",
	ACTIONS_ID_TOKEN_REQUEST_TOKEN: "an oidc token",
	GITHUB_ENV: "/runner/env",
	GITHUB_OUTPUT: "/runner/output",
};

/** What a helper must still see. `ZIPOPT` and `TAR_OPTIONS` are the archivers' own variables. */
const KEPT: Readonly<Record<string, string>> = {
	HOME: "/home/runner",
	TMPDIR: "/tmp",
	ZIPOPT: "-q",
	TAR_OPTIONS: "--no-same-owner",
	ORDINARY: "kept",
};

const COMMON = { ...PRIVATE, ...KEPT, RUNNER_TOOL_CACHE: "/toolcache", RUNNER_TEMP: "/tmp", GITHUB_WORKSPACE: "/w" };

interface Host {
	readonly name: string;
	readonly env: Readonly<Record<string, string>>;
	/** The variables the host's child must keep, spelled as the host spells them. */
	readonly kept: Readonly<Record<string, string>>;
}

const POSIX: Host = {
	name: "POSIX",
	env: { ...COMMON, RUNNER_OS: "Linux", PATH: "/usr/bin:/bin" },
	kept: { ...KEPT, PATH: "/usr/bin:/bin" },
};

/** Windows names ignore case, so a private variable spelled another way is the same variable. */
const WINDOWS: Host = {
	name: "Windows",
	env: {
		...COMMON,
		RUNNER_OS: "Windows",
		Path: "C:\\Windows\\System32",
		SystemRoot: "C:\\Windows",
		USERDOMAIN: "FV-AZ1",
		USERNAME: "runneradmin",
		Input_Other: "an input",
		Github_State: "C:\\runner\\state",
	},
	kept: { ...KEPT, Path: "C:\\Windows\\System32", SystemRoot: "C:\\Windows" },
};

const isPrivate = (name: string): boolean => /^(INPUT_|STATE_|ACTIONS_|GITHUB_(ENV|OUTPUT|STATE)$)/i.test(name);

/** What the cache asks before it runs `tar`. */
const PROBE = "zstd";

/** `spawned` ends with a run of `program`, after nothing but probes, each with the withheld block and nothing merged back in. */
const assertWithheld = (spawned: ReadonlyArray<ScriptedSpawner.SpawnRecord>, program: string, host: Host): void => {
	assert.isAbove(spawned.length, 0, "nothing was spawned");
	assert.strictEqual(spawned.at(-1)?.command, program);
	for (const spawn of spawned) {
		if (spawn.command !== PROBE) assert.strictEqual(spawn.command, program);
		assert.strictEqual(spawn.extendEnv, false, "the parent's block must not be merged back in");
		const env = spawn.env ?? {};
		assert.deepStrictEqual(Object.keys(env).filter(isPrivate), [], `a private variable reached ${program}`);
		for (const [name, value] of Object.entries(host.kept)) assert.strictEqual(env[name], value, name);
	}
};

const SEED = { "/w/a.txt": "a\n", "/w/archive": "not really an archive" };

/** A transport that moves nothing: the archive step is what these cases are about. */
const idle: FileBlobTransfer = { uploadFile: () => Effect.void, downloadToFile: () => Effect.void };

const backend = twirpFetch({
	GetCacheEntryDownloadURL: () => json({ ok: true, signedDownloadUrl: "https://blob.example/cache" }),
	ListArtifacts: () => json({ artifacts: [{ databaseId: "4242", name: "logs", size: "10" }] }),
	GetSignedArtifactURL: () => json({ signedUrl: "https://blob.example/artifact" }),
}).fetch;

const platform = (host: Host, spawner: ScriptedSpawner.ScriptedSpawner) =>
	Layer.mergeAll(
		ActionEnvironment.layerTest(host.env),
		MemoryFileSystem.layerWith(SEED),
		Path.layer,
		spawner.layer,
		FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(backend))),
	);

/** An SSH checkout with nothing for git to write, so the key's `icacls` calls are the only children. */
const sshSettings: Settings = {
	owner: "own",
	name: "repo",
	path: "/w/repo",
	ref: "refs/heads/main",
	commit: "",
	isWorkflowRepository: true,
	clean: true,
	depth: 1,
	fetchTags: false,
	filter: Option.none(),
	sparse: Option.none(),
	lfs: false,
	submodules: false,
	nestedSubmodules: false,
	auth: { _tag: "Ssh", key: Redacted.make("a private key") },
	credentials: "none",
	safeDirectory: false,
	serverUrl: "https://github.com",
	remoteUrl: Option.none(),
	allowUnsafePrCheckout: false,
	stateKey: "effected-checkout",
	retry: Option.none(),
};

type Run = (host: Host, spawner: ScriptedSpawner.ScriptedSpawner) => Effect.Effect<unknown, unknown>;

const upload: Run = (host, spawner) =>
	Effect.flatMap(Artifact, (service) => service.upload("logs", ["/w/a.txt"], "/w")).pipe(
		Effect.provide(Artifact.layerWith(idle).pipe(Layer.provide(platform(host, spawner)))),
	);

const download: Run = (host, spawner) =>
	Effect.flatMap(Artifact, (service) => service.download(4242)).pipe(
		Effect.provide(Artifact.layerWith(idle).pipe(Layer.provide(platform(host, spawner)))),
	);

const extractTar: Run = (host, spawner) =>
	Effect.flatMap(ToolInstaller, (service) => service.extractTar("/w/archive")).pipe(
		Effect.provide(ToolInstaller.layer.pipe(Layer.provide(platform(host, spawner)))),
	);

const extractZip: Run = (host, spawner) =>
	Effect.flatMap(ToolInstaller, (service) => service.extractZip("/w/archive")).pipe(
		Effect.provide(ToolInstaller.layer.pipe(Layer.provide(platform(host, spawner)))),
	);

const save: Run = (host, spawner) =>
	Effect.flatMap(ActionCache, (service) => service.save(["/w/a.txt"], "key")).pipe(
		Effect.provide(ActionCache.layerWith(idle).pipe(Layer.provide(platform(host, spawner)))),
	);

const restore: Run = (host, spawner) =>
	Effect.flatMap(ActionCache, (service) => service.restore(["/w/a.txt"], "key")).pipe(
		Effect.provide(ActionCache.layerWith(idle).pipe(Layer.provide(platform(host, spawner)))),
	);

const writeSshKey: Run = (host, spawner) =>
	Effect.flatMap(Git, (git) => stage(sshSettings, git)).pipe(
		Effect.provide(
			Layer.mergeAll(Git.layer, ActionOutputs.recording().layer, NodeCrypto.layerSecureRandom).pipe(
				Layer.provideMerge(platform(host, spawner)),
			),
		),
	);

const CASES: ReadonlyArray<readonly [label: string, program: string, host: Host, run: Run]> = [
	["Artifact.upload", "zip", POSIX, upload],
	["Artifact.upload", "pwsh", WINDOWS, upload],
	["Artifact.download", "unzip", POSIX, download],
	["Artifact.download", "pwsh", WINDOWS, download],
	["ToolInstaller.extractTar", "tar", POSIX, extractTar],
	["ToolInstaller.extractTar", "tar", WINDOWS, extractTar],
	["ToolInstaller.extractZip", "unzip", POSIX, extractZip],
	["ToolInstaller.extractZip", "pwsh", WINDOWS, extractZip],
	["ActionCache.save", "tar", POSIX, save],
	["ActionCache.save", "tar", WINDOWS, save],
	["ActionCache.restore", "tar", POSIX, restore],
	["ActionCache.restore", "tar", WINDOWS, restore],
	["a checkout's SSH key", "icacls", WINDOWS, writeSshKey],
];

describe("a helper program gets the action's environment without its private variables", () => {
	for (const [label, program, host, run] of CASES) {
		it.effect(`${label} on ${host.name}: ${program}`, () =>
			Effect.gen(function* () {
				// Fails the program, so the call stops at the spawn this case is about.
				const spawner = ScriptedSpawner.make(() => ({ exit: 2 }));
				yield* Effect.exit(run(host, spawner));
				assertWithheld(spawner.spawns, program, host);
			}),
		);
	}
});
