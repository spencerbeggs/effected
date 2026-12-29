import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { ScriptResult } from "@effected/commands";
import { ScriptedSpawner } from "@effected/commands";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { PackageManagerPin } from "@effected/npm";
import { Cause, Effect, Exit, Layer, Logger, Option, Path, References, Tracer } from "effect";
import { FetchHttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestConsole } from "effect/testing";
import type { FileBlobTransfer } from "../src/index.js";
import {
	ActionCache,
	ActionCacheError,
	ActionEnvironment,
	ActionLogger,
	Artifact,
	ArtifactError,
	PackageManagerInstaller,
	ToolInstaller,
	ToolInstallerError,
} from "../src/index.js";
import { RESULTS_ENV, json, twirpFetch } from "./results.js";

/**
 * What an extraction or archiving tool prints never reaches what a span here records. Every span over the package's
 * own spawn path (`internal/spawn.ts`: tar, unzip, PowerShell) ends with a stand-in, and the errors keep the output on
 * `stderr` alone: their `message` never renders it, and `messageWithOutput()` does on request.
 *
 * @remarks
 * The spawner is scripted: every archiving tool prints the marker on stdout and stderr, and fails unless the case
 * says otherwise. A tracer may render, serialize or walk a span's exit object, so every rendering is checked, plus
 * the span's attributes and events, for every `effected.github_actions.*` span the run opened.
 */

const MARK = "TOOL-OUTPUT-MARK";

const tools = new Set(["tar", "unzip", "zip", "pwsh", "powershell"]);

/** Archiving tools print the marker and end with `exit`; `npm --version` (the installer's ambient probe) answers a version no pin asks for. */
const spawnerFor = (exit: number) =>
	ScriptedSpawner.make((command): ScriptResult => {
		if (tools.has(command)) return { stdout: `${MARK}-out\n`, stderr: `${MARK}-err\n`, exit };
		if (command === "npm") return { stdout: "0.0.1\n" };
		return { stderr: `unscripted ${command}`, exit: 127 };
	}).layer;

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
 * The renderings of `exit` that hold the marker, by name: `inspect`, JSON, a walk of its own values, and for a failure
 * the message and stack of each error `Cause.prettyErrors` makes (what an OTLP exporter records) and `Cause.pretty`.
 */
const leaksOf = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(exit, { depth: null, showHidden: true })],
		["json", JSON.stringify(exit) ?? ""],
		["walk", ownStrings(exit).join("\n")],
	];
	if (Exit.isFailure(exit)) {
		const errors = Cause.prettyErrors(exit.cause);
		renderings.push(["prettyErrors", errors.map((error) => `${error.message}\n${error.stack ?? ""}`).join("\n")]);
		renderings.push(["pretty", Cause.pretty(exit.cause)]);
	}
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

/** The marker anywhere a span holds it: its exit's renderings, its attributes, its events. */
const spanLeaks = (span: Tracer.NativeSpan): ReadonlyArray<string> => {
	const found: Array<string> = [];
	if (span.status._tag === "Ended") found.push(...leaksOf(span.status.exit).map((name) => `exit-${name}`));
	if (inspect(span.attributes, { depth: null, showHidden: true }).includes(MARK)) found.push("attributes");
	if (inspect(span.events, { depth: null, showHidden: true }).includes(MARK)) found.push("events");
	return found;
};

interface Recorded {
	readonly exit: Exit.Exit<unknown, unknown>;
	readonly spans: ReadonlyArray<Tracer.NativeSpan>;
}

/** Runs `program` under a recording tracer and answers its exit and the package's spans. */
const record = (program: Effect.Effect<unknown, unknown>): Effect.Effect<Recorded> =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const exit = yield* Effect.exit(program.pipe(Effect.withTracer(tracer)));
		return { exit, spans: started.filter((span) => span.name.startsWith("effected.github_actions.")) };
	});

/** A fetch that serves `body` for every url: the download a `provision*` or `install` call makes. */
const serving =
	(body: string): typeof globalThis.fetch =>
	async () =>
		new Response(body, { status: 200 });

const http = (fetch: typeof globalThis.fetch) =>
	FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch)));

/** The seeded volume every case runs on: a workspace with two files, and an archive to extract. */
const SEED = { "/w/a.txt": "a\n", "/w/b.txt": "b\n", "/w/archive.tgz": "not really an archive" };

const ENV = { ...RESULTS_ENV, RUNNER_TOOL_CACHE: "/toolcache", RUNNER_TEMP: "/tmp", GITHUB_WORKSPACE: "/w" };

const platform = (exit: number, fetch: typeof globalThis.fetch) =>
	Layer.mergeAll(
		ActionEnvironment.layerTest(ENV),
		MemoryFileSystem.layerWith(SEED),
		Path.layer,
		spawnerFor(exit),
		http(fetch),
		Logger.layer([]),
	);

const installers = (exit: number) =>
	PackageManagerInstaller.layer.pipe(
		Layer.provideMerge(ToolInstaller.layer),
		Layer.provide(platform(exit, serving("a downloaded archive"))),
	);

/** A transport that moves nothing: the archive step is what the cases are about. */
const idle: FileBlobTransfer = { uploadFile: () => Effect.void, downloadToFile: () => Effect.void };

const backend = twirpFetch({
	CreateCacheEntry: () => json({ ok: true, signedUploadUrl: "https://blob.example/cache" }),
	FinalizeCacheEntryUpload: () => json({ ok: true }),
	GetCacheEntryDownloadURL: () => json({ ok: true, signedDownloadUrl: "https://blob.example/cache" }),
	ListArtifacts: () => json({ artifacts: [{ databaseId: "4242", name: "logs", size: "10" }] }),
	GetSignedArtifactURL: () => json({ signedUrl: "https://blob.example/artifact" }),
	CreateArtifact: () => json({ ok: true, signedUploadUrl: "https://blob.example/artifact" }),
}).fetch;

const cache = (exit: number) => ActionCache.layerWith(idle).pipe(Layer.provide(platform(exit, backend)));

const artifacts = (exit: number) => Artifact.layerWith(idle).pipe(Layer.provide(platform(exit, backend)));

const parsedPin = PackageManagerPin.parseResult("npm@2.0.1");
if (parsedPin._tag !== "Success") throw new Error("test pin npm@2.0.1 did not parse");
const pin = parsedPin.success;

const archive = {
	tool: "fake",
	version: "1.0.0",
	url: "https://example.test/fake.tgz",
	format: "tar",
	binary: "fake",
} as const;

/** The output an error carries, wherever its class keeps it: `stderr`, or the `stderr` of a ToolInstallerError cause. */
const carried = (error: unknown): ToolInstallerError | ActionCacheError | ArtifactError | undefined => {
	if (error instanceof ToolInstallerError || error instanceof ActionCacheError || error instanceof ArtifactError) {
		return error;
	}
	const cause = (error as { readonly cause?: unknown } | undefined)?.cause;
	return cause instanceof ToolInstallerError ? cause : undefined;
};

type Case = readonly [label: string, span: string, program: (exit: number) => Effect.Effect<unknown, unknown>];

const cases: ReadonlyArray<Case> = [
	[
		"ToolInstaller.extractTar",
		"effected.github_actions.ToolInstaller.extractTar",
		(exit) =>
			Effect.flatMap(ToolInstaller, (installer) => installer.extractTar("/w/archive.tgz")).pipe(
				Effect.provide(installers(exit)),
			),
	],
	[
		"ToolInstaller.extractZip",
		"effected.github_actions.ToolInstaller.extractZip",
		(exit) =>
			Effect.flatMap(ToolInstaller, (installer) => installer.extractZip("/w/archive.tgz")).pipe(
				Effect.provide(installers(exit)),
			),
	],
	[
		"ToolInstaller.provisionArchive, a tarball",
		"effected.github_actions.ToolInstaller.provisionArchive",
		(exit) =>
			Effect.flatMap(ToolInstaller, (installer) => installer.provisionArchive(archive)).pipe(
				Effect.provide(installers(exit)),
			),
	],
	[
		"ToolInstaller.provisionArchive, a zip",
		"effected.github_actions.ToolInstaller.provisionArchive",
		(exit) =>
			Effect.flatMap(ToolInstaller, (installer) => installer.provisionArchive({ ...archive, format: "zip" })).pipe(
				Effect.provide(installers(exit)),
			),
	],
	[
		"PackageManagerInstaller.install",
		"effected.github_actions.PackageManagerInstaller.install",
		(exit) =>
			Effect.flatMap(PackageManagerInstaller, (installer) => installer.install(pin)).pipe(
				Effect.provide(installers(exit)),
			),
	],
	[
		"ActionCache.save",
		"effected.github_actions.ActionCache.save",
		(exit) =>
			Effect.flatMap(ActionCache, (service) => service.save(["/w/a.txt"], "key")).pipe(Effect.provide(cache(exit))),
	],
	[
		"ActionCache.restore",
		"effected.github_actions.ActionCache.restore",
		(exit) =>
			Effect.flatMap(ActionCache, (service) => service.restore(["/w/a.txt"], "key")).pipe(Effect.provide(cache(exit))),
	],
	[
		"Artifact.upload",
		"effected.github_actions.Artifact.upload",
		(exit) =>
			Effect.flatMap(Artifact, (service) => service.upload("logs", ["/w/a.txt", "/w/b.txt"], "/w")).pipe(
				Effect.provide(artifacts(exit)),
			),
	],
	[
		"Artifact.download",
		"effected.github_actions.Artifact.download",
		(exit) => Effect.flatMap(Artifact, (service) => service.download(4242)).pipe(Effect.provide(artifacts(exit))),
	],
];

/** Every package span ended and holds no marker, and the named span is among them. */
const assertClean = (recorded: Recorded, name: string) => {
	assert.isTrue(
		recorded.spans.some((span) => span.name === name),
		`no ${name} span among ${recorded.spans.map((span) => span.name).join(", ")}`,
	);
	for (const span of recorded.spans) {
		assert.strictEqual(span.status._tag, "Ended", `${span.name} did not end`);
		assert.deepStrictEqual(spanLeaks(span), [], `${span.name} holds the tool's output`);
	}
};

describe("a failing archiving tool's output stays out of every span's exit", () => {
	for (const [label, name, program] of cases) {
		it.effect(label, () =>
			Effect.gen(function* () {
				const recorded = yield* record(program(2));
				assertClean(recorded, name);
				// The control: the run failed, the span with it, and the caller still receives the output.
				if (Exit.isSuccess(recorded.exit)) return assert.fail("the run succeeded");
				const span = recorded.spans.find((candidate) => candidate.name === name);
				assert.strictEqual(span?.status._tag === "Ended" ? span.status.exit._tag : undefined, "Failure");
				const error = Option.getOrUndefined(Cause.findErrorOption(recorded.exit.cause));
				const holder = carried(error);
				if (holder === undefined) return assert.fail(`no output-bearing error: ${String(error)}`);
				assert.include(holder.stderr ?? "", MARK);
				assert.notInclude(holder.message, MARK);
				assert.notInclude((error as Error).message, MARK);
				assert.include(holder.messageWithOutput(), MARK);
			}),
		);
	}
});

describe("a succeeding archiving tool's output stays out of the span's exit", () => {
	it.effect("ToolInstaller.extractTar answers its destination, and the span ends with neither it nor the output", () =>
		Effect.gen(function* () {
			const recorded = yield* record(
				Effect.flatMap(ToolInstaller, (installer) =>
					installer.extractTar("/w/archive.tgz", { destination: "/w/out" }),
				).pipe(Effect.provide(installers(0))),
			);
			assertClean(recorded, "effected.github_actions.ToolInstaller.extractTar");
			assert.deepStrictEqual(recorded.exit, Exit.succeed("/w/out"));
		}),
	);
});

describe("messageWithOutput renders the tail on request", () => {
	const errors = [
		new ToolInstallerError({ reason: "extractFailed", subject: "/w/archive.tgz", stderr: MARK }),
		new ActionCacheError({ reason: "archiveFailed", key: "k", stderr: MARK }),
		new ArtifactError({ reason: "archiveFailed", artifact: "logs", stderr: MARK }),
	];
	for (const error of errors) {
		it(`${error._tag}: message, then the output`, () => {
			assert.notInclude(error.message, MARK);
			assert.strictEqual(error.messageWithOutput(), `${error.message}:\n${MARK}`);
		});
	}

	it("adds nothing when the output holds no text", () => {
		const error = new ToolInstallerError({ reason: "extractFailed", subject: "x", stderr: "  \n" });
		assert.strictEqual(error.messageWithOutput(), error.message);
	});

	it("bounds the tail to its last 2000 characters", () => {
		const error = new ArtifactError({
			reason: "archiveFailed",
			stderr: `${"a".repeat(500)}${"b".repeat(2000)}`,
		});
		const rendered = error.messageWithOutput();
		assert.include(rendered, "500 chars truncated from head");
		assert.isTrue(rendered.endsWith("b".repeat(2000)));
		assert.notInclude(rendered, "aaaa");
	});
});

describe("ActionLogger.command's child output stays out of the span it runs in", () => {
	/** A child that prints the marker on both streams and exits 0. */
	const child = ScriptedSpawner.make(() => ({ stdout: `${MARK}-out\n`, stderr: `${MARK}-err\n` })).layer;

	/** Inside a span at Debug, with the runner's renderer and the span-event writer both installed. */
	const run = <A, E>(program: Effect.Effect<A, E, ActionLogger | ChildProcessSpawner.ChildProcessSpawner>) =>
		record(
			program.pipe(
				Effect.withSpan("effected.github_actions.test"),
				Effect.provide(Layer.mergeAll(ActionLogger.layer.pipe(Layer.provide(ActionEnvironment.layerTest({}))), child)),
				Effect.provide(Logger.layer([ActionLogger.logger, Logger.tracerLogger])),
				Effect.provideService(References.MinimumLogLevel, "Debug"),
			),
		);

	it.effect("outside a step: the lines reach the runner, the span's events hold the command line alone", () =>
		Effect.gen(function* () {
			const recorded = yield* run(ActionLogger.command(ChildProcess.make("tool", []), { display: "tool" }));
			assert.isTrue(Exit.isSuccess(recorded.exit));
			const span = recorded.spans.find((candidate) => candidate.name === "effected.github_actions.test");
			assert.isDefined(span);
			// The control: the kit's own lines are span events, so a child line logged the same way would be one.
			assert.include(inspect(span?.events, { depth: null }), "$ tool");
			assert.include(inspect(span?.events, { depth: null }), "exit 0");
			// Events and attributes only: this span is the caller's, and its exit is the call's result, the output.
			assert.notInclude(inspect(span?.events, { depth: null, showHidden: true }), MARK);
			assert.notInclude(inspect(span?.attributes, { depth: null, showHidden: true }), MARK);
			const lines = (yield* TestConsole.logLines).map(String);
			assert.deepStrictEqual(lines.slice(0, 1), ["$ tool"]);
			assert.sameMembers(lines.slice(1, 3), [`${MARK}-out`, `${MARK}-err`]);
			assert.strictEqual(lines[3], "exit 0");
		}),
	);

	it.effect("writes no child line when Info does not show, or when no logger is installed", () =>
		Effect.gen(function* () {
			yield* ActionLogger.command(ChildProcess.make("tool", [])).pipe(
				Effect.provide(child),
				Effect.provide(Logger.layer([ActionLogger.logger])),
				Effect.provideService(References.MinimumLogLevel, "Warn"),
			);
			yield* ActionLogger.command(ChildProcess.make("tool", [])).pipe(
				Effect.provide(child),
				Effect.provide(Logger.layer([])),
			);
			assert.deepStrictEqual(yield* TestConsole.logLines, []);
		}),
	);
});
