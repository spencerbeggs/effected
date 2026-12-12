import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Cause, Context, Effect, Exit, Layer, Logger, Option, Schema, Tracer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import type { ProvisionedFile, ToolEntry } from "../src/index.js";
import { ActionEnvironment, ToolInstaller, ToolInstallerError } from "../src/index.js";

/** The cache root and the arch segment `ActionEnvironment.layerTest` implies (`RUNNER_ARCH: "X64"`). */
const ROOT = "/cache";
const ENTRY = `${ROOT}/biome/2.0.0/x64`;

/** The caller's own error: what a version probe fails with. Its text must never reach a span or a log line. */
class ProbeFailed extends Schema.TaggedError<ProbeFailed>()("ProbeFailed", { said: Schema.String }) {}
const MARKER = "SECRET-PROBE-OUTPUT";

/** An HTTP client that answers every request with `body`, counting the requests. */
const serving = (body: string) => {
	let requests = 0;
	const layer = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() => {
				requests += 1;
				return HttpClientResponse.fromWeb(request, new Response(body, { status: 200 }));
			}),
		),
	);
	return { layer, requests: () => requests };
};

/** The live installer over a memory volume: no network but `http`, and no subprocess at all. */
const live = (handle: MemoryFileSystemHandle, http: Layer.Layer<HttpClient.HttpClient>) =>
	ToolInstaller.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: ROOT, RUNNER_TEMP: "/runner-temp", RUNNER_OS: "Linux" }),
				handle.layer,
				http,
				Layer.succeed(
					ChildProcessSpawner.ChildProcessSpawner,
					ChildProcessSpawner.make(() => Effect.die(new Error("no subprocess is expected"))),
				),
			),
		),
	);

const BIOME = { tool: "biome", version: "2.0.0", url: "https://h.test/biome", binary: "biome" } as const;

/**
 * A `verify` that reads the binary and passes only when it holds `wanted`, recording every entry it was handed. Its
 * failure carries {@link MARKER}, which the tests then look for everywhere the kit records anything.
 */
const probing = (handle: MemoryFileSystemHandle, wanted: string) => {
	const seen: Array<ToolEntry> = [];
	const verify = (entry: ToolEntry) =>
		Effect.suspend(() => {
			seen.push(entry);
			return handle.volume.text(entry.binary) === wanted
				? Effect.void
				: Effect.fail(new ProbeFailed({ said: `${MARKER}: ${handle.volume.text(entry.binary)}` }));
		});
	return { seen, verify };
};

/** A tracer recording every ended span with a rendering of its exit, and a logger recording every line. */
const recording = () => {
	const spans: Array<{ readonly name: string; readonly exit: string }> = [];
	const lines: Array<string> = [];
	const tracer = Tracer.make({
		span: (options) => {
			const span = new Tracer.NativeSpan(options);
			const end = span.end.bind(span);
			span.end = (endTime, exit) => {
				end(endTime, exit);
				spans.push({
					name: span.name,
					exit: Exit.isFailure(exit) ? Cause.pretty(exit.cause) : JSON.stringify(exit.value ?? null),
				});
			};
			return span;
		},
	});
	const layer = Layer.mergeAll(
		Layer.succeed(Tracer.Tracer, tracer),
		Logger.layer([Logger.make(({ message }) => void lines.push(JSON.stringify(message)))]),
	);
	return { layer, spans, lines };
};

describe("ToolInstaller verify", () => {
	it.effect("a hit that passes is answered as it is: no download, hit, not replaced", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "v2" });
		const http = serving("fresh");
		const probe = probing(handle, "v2");
		return Effect.gen(function* () {
			const provisioned = yield* (yield* ToolInstaller).provisionFile({ ...BIOME, verify: probe.verify });
			assert.deepStrictEqual(provisioned, {
				directory: ENTRY,
				binDir: ENTRY,
				binary: `${ENTRY}/biome`,
				hit: true,
				verified: false,
				replaced: false,
			});
			assert.deepStrictEqual(probe.seen, [
				{ directory: ENTRY, binDir: ENTRY, binary: `${ENTRY}/biome`, hit: true, verified: false },
			]);
			assert.strictEqual(http.requests(), 0);
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("a hit that fails is evicted and installed once more, then checked again and answered replaced", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "poisoned", [`${ENTRY}/stale.txt`]: "old" });
		const http = serving("v2");
		const probe = probing(handle, "v2");
		return Effect.gen(function* () {
			const provisioned = yield* (yield* ToolInstaller).provisionFile({ ...BIOME, verify: probe.verify });
			assert.isTrue(provisioned.replaced, "the caller can say the cached entry was replaced");
			assert.isFalse(provisioned.hit);
			assert.deepStrictEqual(
				probe.seen.map((entry) => entry.hit),
				[true, false],
				"checked as a hit, then as the fresh install",
			);
			assert.strictEqual(http.requests(), 1);
			assert.strictEqual(handle.volume.text(`${ENTRY}/biome`), "v2");
			assert.isFalse(handle.volume.has(`${ENTRY}/stale.txt`), "the evicted entry is gone, not merged");
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("a fresh install that fails fails the call with the caller's own error, typed, and is evicted", () => {
		const handle = MemoryFileSystem.makeSync({});
		const http = serving("wrong");
		const probe = probing(handle, "v2");
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			// The call's error is the union: the caller's own class, never a wrapped cause.
			const call: Effect.Effect<ProvisionedFile, ToolInstallerError | ProbeFailed> = installer.provisionFile({
				...BIOME,
				verify: probe.verify,
			});
			const error = yield* Effect.flip(call);
			assert.instanceOf(error, ProbeFailed);
			assert.deepStrictEqual(
				probe.seen.map((entry) => entry.hit),
				[false],
			);
			assert.strictEqual(http.requests(), 1, "no second install");
			assert.isFalse(handle.volume.has(ENTRY), "the entry that failed is not left for the next run");
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect(
		"a hit that fails, then a reinstall that fails too, fails with the caller's error after one download",
		() => {
			const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "poisoned" });
			const http = serving("still wrong");
			const probe = probing(handle, "v2");
			return Effect.gen(function* () {
				const error = yield* Effect.flip((yield* ToolInstaller).provisionFile({ ...BIOME, verify: probe.verify }));
				assert.instanceOf(error, ProbeFailed);
				assert.strictEqual(http.requests(), 1, "one reinstall, never a loop");
				assert.isFalse(handle.volume.has(ENTRY));
			}).pipe(Effect.provide(live(handle, http.layer)));
		},
	);

	it.effect(
		"a hit that fails is evicted before the reinstall: a reinstall that cannot download leaves no entry",
		() => {
			const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "poisoned" });
			const http = Layer.succeed(
				HttpClient.HttpClient,
				HttpClient.make((request) =>
					Effect.succeed(HttpClientResponse.fromWeb(request, new Response("gone", { status: 404 }))),
				),
			);
			const probe = probing(handle, "v2");
			return Effect.gen(function* () {
				const error = yield* Effect.flip((yield* ToolInstaller).provisionFile({ ...BIOME, verify: probe.verify }));
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "downloadFailed");
				assert.isFalse(handle.volume.has(ENTRY), "the entry that failed its check is not left for the next run");
			}).pipe(Effect.provide(live(handle, http)));
		},
	);

	it.effect("reinstall: true skips the hit check, so verify runs once, on the fresh install", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "v2" });
		const http = serving("v2");
		const probe = probing(handle, "v2");
		return Effect.gen(function* () {
			const provisioned = yield* (yield* ToolInstaller).provisionFile({
				...BIOME,
				reinstall: true,
				verify: probe.verify,
			});
			assert.deepStrictEqual(
				probe.seen.map((entry) => entry.hit),
				[false],
			);
			assert.isFalse(provisioned.replaced, "replaced is a hit that failed its check, not a requested reinstall");
			assert.strictEqual(http.requests(), 1);
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("a defect in verify is not a failed check: it ends the call, and nothing is evicted", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "v2" });
		const http = serving("v2");
		return Effect.gen(function* () {
			const exit = yield* Effect.exit(
				(yield* ToolInstaller).provisionFile({ ...BIOME, verify: () => Effect.die("probe crashed") }),
			);
			assert.isTrue(Exit.hasDies(exit));
			assert.strictEqual(handle.volume.text(`${ENTRY}/biome`), "v2", "the entry stays");
			assert.strictEqual(http.requests(), 0);
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("verify's requirements are the call's", () => {
		class Probe extends Context.Service<Probe, { readonly expected: string }>()("test/Probe") {}
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "v2" });
		return Effect.gen(function* () {
			const call = (yield* ToolInstaller).provisionFile({
				...BIOME,
				verify: (entry) =>
					Effect.gen(function* () {
						const { expected } = yield* Probe;
						if (handle.volume.text(entry.binary) !== expected) {
							return yield* Effect.fail(new ProbeFailed({ said: "" }));
						}
					}),
			});
			const provisioned = yield* call.pipe(Effect.provideService(Probe, { expected: "v2" }));
			assert.isTrue(provisioned.hit);
		}).pipe(Effect.provide(live(handle, serving("").layer)));
	});

	it.effect("what verify failed with is in no span exit and no log line the kit records", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/biome`]: "poisoned" });
		const http = serving("still wrong");
		const probe = probing(handle, "v2");
		const recorder = recording();
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const error = yield* Effect.flip(installer.provisionFile({ ...BIOME, verify: probe.verify }));
			assert.include(error instanceof ProbeFailed ? error.said : "", MARKER, "the caller does get it");
			// The control: the installer's own spans were recorded, the eviction's and both attempts' among them.
			const names = recorder.spans.map((span) => span.name);
			assert.include(names, "effected.github_actions.ToolInstaller.provisionFile");
			assert.include(names, "effected.github_actions.ToolInstaller.remove");
			for (const span of recorder.spans) {
				assert.notInclude(span.exit, MARKER, `${span.name}'s exit`);
				assert.notInclude(span.exit, "ProbeFailed", `${span.name}'s exit`);
			}
			for (const line of recorder.lines) assert.notInclude(line, MARKER);
		}).pipe(Effect.provide(live(handle, http.layer)), Effect.provide(recorder.layer));
	});

	describe("provisionArchive's typing", () => {
		it.effect(
			"a call naming a binary answers it typed present; one naming only requires answers it possibly absent",
			() =>
				Effect.gen(function* () {
					const installer = ToolInstaller.makeTest(
						{ download: () => Effect.succeed("/downloaded") },
						{ cached: [], root: "/cache", arch: "x64" },
					);
					const named = yield* installer.provisionArchive({
						tool: "node",
						version: "1",
						url: "https://h.test/node.tgz",
						format: "tar",
						binary: "node",
					});
					const present: string = named.binary;
					assert.strictEqual(present, "/cache/node/1/x64/node");
					const library = yield* installer.provisionArchive({
						tool: "bats-support",
						version: "0.3.0",
						url: "https://h.test/bats-support.tgz",
						format: "tar",
						requires: ["load.bash"],
					});
					const absent: string | undefined = library.binary;
					assert.isUndefined(absent);
					// A call naming neither, or an empty requires, does not compile.
					const neither = () =>
						// @ts-expect-error a call must name a binary or requires
						installer.provisionArchive({ tool: "x", version: "1", url: "https://h.test/x.tgz", format: "tar" });
					const empty = () =>
						installer.provisionArchive({
							tool: "x",
							version: "1",
							url: "https://h.test/x.tgz",
							format: "tar",
							// @ts-expect-error an empty requires names nothing to look for
							requires: [],
						});
					assert.isFunction(neither);
					assert.isFunction(empty);
					assert.isTrue(Option.isSome(yield* installer.find("bats-support", "0.3.0")));
				}),
		);
	});
});
