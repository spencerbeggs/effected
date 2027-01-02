import * as NodePath from "@effect/platform-node/NodePath";
import { assert, describe, it } from "@effect/vitest";
import { ScriptedSpawner } from "@effected/commands/testing";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { FetchHttpClient } from "effect/http";
import type { ActionCacheError, FileBlobTransfer } from "../src/index.js";
import { ActionCache, ActionEnvironment, CacheKey } from "../src/index.js";
import { bridgeVersion, cacheVersion } from "../src/internal/cacheArchive.js";
import { RESULTS_ENV, json, twirpFetch } from "./results.js";

/**
 * What the cache asks the runner and the service for, over a scripted spawner: the probes, the version each request
 * carries, the environment and directory of each archive step, and the second lookup after a miss.
 */

const URL = "https://blob.example/entry";
const PATHS = ["/w/a.txt"];

const LINUX = { RUNNER_OS: "Linux" };
/** Spelled as the runner spells them: names on Windows ignore case. */
const WINDOWS = { RUNNER_OS: "Windows", ProgramFiles: "C:\\Program Files", SystemDrive: "C:" };

/** A transport that moves nothing. */
const idle: FileBlobTransfer = { uploadFile: () => Effect.void, downloadToFile: () => Effect.void };

/** `zstd` present and every step a success. */
const withZstd: ScriptedSpawner.SpawnScript = (command) => (command === "zstd" ? { stdout: "1.5.7\n" } : {});
const noZstd: ScriptedSpawner.SpawnScript = (command) => (command === "zstd" ? ScriptedSpawner.notFound(command) : {});

/** The live cache over `script`, a workspace of one file, and a service that holds `held` versions under `matched`. */
const host = (
	script: ScriptedSpawner.SpawnScript,
	held: ReadonlyArray<string> = [],
	env: Readonly<Record<string, string>> = LINUX,
	files: Readonly<Record<string, string>> = {},
	paths: Layer.Layer<Path.Path> = Path.layer,
) => {
	const spawner = ScriptedSpawner.make(script);
	const { calls, fetch } = twirpFetch({
		GetCacheEntryDownloadURL: (body) =>
			held.includes(String(body.version))
				? json({ ok: true, signedDownloadUrl: URL, matchedKey: body.key })
				: json({ ok: false }),
		CreateCacheEntry: () => json({ ok: true, signedUploadUrl: URL }),
		FinalizeCacheEntryUpload: () => json({ ok: true }),
	});
	const volume = MemoryFileSystem.layerWith({ "/w/a.txt": "a", ...files });
	const layer = ActionCache.layerWith(idle).pipe(
		Layer.provideMerge(volume),
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ ...RESULTS_ENV, GITHUB_WORKSPACE: "/w", ...env }),
				paths,
				spawner.layer,
				FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
			),
		),
	);
	const programs = () => spawner.spawns.map((spawn) => spawn.command);
	const versions = () => calls.map((call) => call.body.version);
	return { layer, spawner, calls, programs, versions };
};

const zstdVersion = cacheVersion(PATHS, { compression: "zstd-without-long", platform: "linux", crossOsArchive: false });
const gzipVersion = bridgeVersion(PATHS);

describe("the probes", () => {
	it.effect("run on first use, once per layer, however many calls share it", () => {
		const { layer, programs } = host(withZstd, [zstdVersion]);
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			assert.deepStrictEqual(programs(), [], "composing the layer spawns nothing");
			yield* Effect.all([cache.restore(PATHS, "a"), cache.restore(PATHS, "b")], { concurrency: 2 });
			yield* cache.save(PATHS, "a");
			assert.deepStrictEqual(programs().filter((program) => program === "zstd").length, 1);
			assert.deepStrictEqual(programs().filter((program) => program === "tar").length, 2);
		}).pipe(Effect.provide(layer));
	});

	it.effect("macOS looks for gtar once, and runs it", () => {
		const { layer, spawner, programs } = host(withZstd, [zstdVersion], { RUNNER_OS: "macOS" });
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			yield* cache.restore(PATHS, "a");
			yield* cache.restore(PATHS, "b");
			assert.deepStrictEqual(programs(), ["zstd", "gtar", "gtar", "gtar"]);
			assert.include(spawner.spawns[2]?.args, "--delay-directory-restore");
		}).pipe(Effect.provide(layer));
	});
});

describe("a backslash-separator Path", () => {
	it.effect("the path resolver turns the backslashes of a HOME into separators", () => {
		const { layer, programs } = host(noZstd, [], { ...LINUX, HOME: "\\w" }, {}, NodePath.layerWin32);
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			// The scripted tar writes no archive, so the save stops after it; reaching it means the path matched.
			yield* Effect.exit(cache.save(["~/a.txt"], "k"));
			assert.include(programs(), "tar");
		}).pipe(Effect.provide(layer));
	});
});

describe("an archive step", () => {
	it.effect("runs in the scratch directory, with MSYS set as upstream sets it", () => {
		const { layer, spawner } = host(noZstd);
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			// The scripted tar writes no archive, so the save stops after it.
			yield* Effect.exit(cache.save(PATHS, "k"));
			const tar = spawner.spawns.find((spawn) => spawn.command === "tar");
			assert.include(tar?.cwd, "effected-cache-");
			assert.strictEqual(tar?.env?.MSYS, "winsymlinks:nativestrict");
			assert.strictEqual(tar?.extendEnv, false);
		}).pipe(Effect.provide(layer));
	});

	it.effect("a Windows runner restores in two processes when its only tar is the system one", () => {
		const version = cacheVersion(PATHS, { compression: "zstd-without-long", platform: "win32", crossOsArchive: false });
		const { layer, spawner, versions } = host(withZstd, [version], WINDOWS, {
			"C:\\Windows\\System32\\tar.exe": "",
		});
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			assert.isTrue(Option.isSome(yield* cache.restore(PATHS, "k")));
			assert.deepStrictEqual(versions(), [version]);
			const steps = spawner.spawns.slice(-2);
			assert.deepStrictEqual(
				steps.map((step) => [step.command, step.args[0]]),
				[
					["zstd", "-d"],
					["C:\\Windows\\System32\\tar.exe", "-xf"],
				],
			);
			assert.strictEqual(steps[0]?.cwd, steps[1]?.cwd);
			// No `-k`, unlike the bridge.
			assert.deepStrictEqual(steps[1]?.args, ["-xf", "cache.tar", "-P", "-C", "/w"]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("a warning exit fails it on Windows too", () => {
		const version = cacheVersion(PATHS, { compression: "gzip", platform: "win32", crossOsArchive: false });
		const { layer } = host(
			(command) => (command === "tar" ? { exit: 1 } : ScriptedSpawner.notFound(command)),
			[version],
			WINDOWS,
		);
		return Effect.gen(function* () {
			const error = yield* Effect.flip(Effect.flatMap(ActionCache, (cache) => cache.restore(PATHS, "k")));
			assert.strictEqual(error.reason, "archiveFailed");
		}).pipe(Effect.provide(layer));
	});
});

describe("the workspace", () => {
	// `tar` follows the link by itself, so both directions name the workspace as the runner does.
	it.effect("reaches tar as the runner spells it, link or not", () => {
		const env = { ...LINUX, GITHUB_WORKSPACE: "/linked" };
		const { layer, spawner } = host(noZstd, [gzipVersion], env);
		return Effect.gen(function* () {
			yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.symlink("/w", "/linked"));
			const cache = yield* ActionCache;
			yield* cache.restore(PATHS, "k");
			yield* Effect.exit(cache.save(["a.txt"], "k"));
			assert.deepStrictEqual(
				spawner.spawns.filter(({ command }) => command === "tar").map(({ args }) => args[args.indexOf("-C") + 1]),
				["/linked", "/linked"],
			);
		}).pipe(Effect.provide(layer));
	});

	it.effect("matches one file whichever of its two paths a pattern uses, and no other", () => {
		const env = { ...LINUX, GITHUB_WORKSPACE: "/linked" };
		return Effect.gen(function* () {
			// Every match is excluded again, so a pair that names one file resolves to nothing.
			for (const [include, exclude] of [
				["a.txt", "/linked/a.txt"],
				["/linked/a.txt", "a.txt"],
				["/w/a.txt", "/linked/a.txt"],
			]) {
				const { layer } = host(noZstd, [], env);
				const error = yield* Effect.gen(function* () {
					yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.symlink("/w", "/linked"));
					return yield* Effect.flip(
						Effect.flatMap(ActionCache, (cache) => cache.save([`${include}`, `!${exclude}`], "k")),
					);
				}).pipe(Effect.provide(layer));
				assert.include(error.detail, "no file or directory matched");
			}
			// `/linked-too` only starts like the workspace.
			const { layer, programs } = host(noZstd, [], env, { "/linked-too/a.txt": "a" });
			yield* Effect.gen(function* () {
				yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.symlink("/w", "/linked"));
				yield* Effect.exit(Effect.flatMap(ActionCache, (cache) => cache.save(["/linked-too/a.txt", "!a.txt"], "k")));
			}).pipe(Effect.provide(layer));
			assert.include(programs(), "tar");
		});
	});
});

describe("crossOsArchive", () => {
	it.effect("drops the Windows marker from the version on both sides", () => {
		const { layer, versions } = host(withZstd, [], WINDOWS);
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			yield* cache.restore(PATHS, "k", { crossOsArchive: true });
			yield* Effect.exit(cache.save(PATHS, "k", { crossOsArchive: true }));
			assert.deepStrictEqual(versions(), [zstdVersion, gzipVersion, zstdVersion]);
		}).pipe(Effect.provide(layer));
	});
});

describe("the second lookup after a miss", () => {
	it.effect("finds a gzip entry, extracts it with gzip and never calls it exact", () => {
		const { layer, spawner, calls, versions } = host(withZstd, [gzipVersion]);
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			const key = CacheKey.of("Linux", "store", "abc");
			const hit = Option.getOrThrow(yield* cache.restore(PATHS, key));
			assert.deepStrictEqual(versions(), [zstdVersion, gzipVersion]);
			assert.deepStrictEqual(calls[1]?.body.restore_keys, [...key.restoreKeys]);
			assert.deepStrictEqual(hit.matchedKey, Option.some(key.key));
			// The caller's `if (!hit.exact) save` is what replaces the entry.
			assert.isFalse(hit.exact);
			const tar = spawner.spawns.at(-1);
			assert.strictEqual(tar?.args[0], "xzPf");
			assert.include(String(tar?.args[1]), "cache.tgz");
		}).pipe(Effect.provide(layer));
	});

	it.effect("is not made after a hit, nor when the version would be the same", () => {
		const hit = host(withZstd, [zstdVersion, gzipVersion]);
		const gzip = host(noZstd);
		const restore = Effect.flatMap(ActionCache, (cache) => cache.restore(PATHS, "k"));
		return Effect.gen(function* () {
			assert.isTrue(Option.getOrThrow(yield* restore.pipe(Effect.provide(hit.layer))).exact);
			assert.deepStrictEqual(hit.versions(), [zstdVersion]);
			assert.isTrue(Option.isNone(yield* restore.pipe(Effect.provide(gzip.layer))));
			assert.deepStrictEqual(gzip.versions(), [gzipVersion]);
		});
	});

	it.effect("skips a file another process holds on Windows, where tar then exits 1", () => {
		const script: ScriptedSpawner.SpawnScript = (command) => (command === "zstd" ? { stdout: "1.5.7" } : { exit: 1 });
		const windows = host(script, [gzipVersion], WINDOWS);
		const linux = host(script, [gzipVersion]);
		const restore = Effect.flatMap(ActionCache, (cache) => cache.restore(PATHS, "k"));
		return Effect.gen(function* () {
			assert.isTrue(Option.isSome(yield* restore.pipe(Effect.provide(windows.layer))));
			assert.strictEqual(windows.spawner.spawns.at(-1)?.args[0], "xzPkf");
			assert.strictEqual((yield* Effect.flip(restore.pipe(Effect.provide(linux.layer)))).reason, "archiveFailed");
		});
	});

	it.effect("leaves the miss a miss when the service refuses it, after one attempt", () => {
		const { calls, fetch } = twirpFetch({
			GetCacheEntryDownloadURL: (_body, index) =>
				index === 0 ? json({ ok: false }) : new Response(null, { status: 503 }),
		});
		const layer = ActionCache.layerWith(idle).pipe(
			Layer.provide(
				Layer.mergeAll(
					ActionEnvironment.layerTest(RESULTS_ENV),
					MemoryFileSystem.layerWith({}),
					Path.layer,
					ScriptedSpawner.make(withZstd).layer,
					FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
				),
			),
		);
		return Effect.gen(function* () {
			assert.isTrue(Option.isNone(yield* Effect.flatMap(ActionCache, (cache) => cache.restore(PATHS, "k"))));
			assert.lengthOf(calls, 2);
		}).pipe(Effect.provide(layer));
	});

	it.effect("belongs to restore: a save asks for the current version alone", () => {
		const { layer, versions } = host(withZstd, [gzipVersion]);
		return Effect.gen(function* () {
			yield* Effect.exit(Effect.flatMap(ActionCache, (cache) => cache.save(PATHS, "k")));
			assert.deepStrictEqual(versions(), [zstdVersion]);
		}).pipe(Effect.provide(layer));
	});
});

describe("the key limits", () => {
	const long = "k".repeat(513);
	const nine = Array.from({ length: 9 }, (_, index) => `r${index}`);

	it.effect("refuses what GitHub refuses on both members, sending and spawning nothing", () => {
		const { layer, calls, programs } = host(withZstd);
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			const members: ReadonlyArray<
				(...args: Parameters<typeof cache.restore>) => Effect.Effect<unknown, ActionCacheError>
			> = [cache.save, cache.restore];
			for (const call of members) {
				const refused = (key: string | CacheKey, restoreKeys?: ReadonlyArray<string>) =>
					Effect.map(Effect.flip(call(PATHS, key, { restoreKeys })), ({ reason, key: at, detail }) => {
						assert.strictEqual(reason, "invalidKey");
						return { at, detail };
					});
				assert.deepStrictEqual(yield* refused(long), {
					at: long,
					detail: "it is 513 characters long, and GitHub accepts at most 512",
				});
				assert.deepStrictEqual(yield* refused("k", ["ok", "a,b"]), { at: "a,b", detail: "it holds a comma" });
				const count = "with its restore keys it makes 11 keys, and GitHub accepts at most 10";
				assert.deepStrictEqual(yield* refused("k", [...nine, "r9"]), { at: "k", detail: count });
				// A CacheKey's own default ladder can pass the count too.
				const deep = CacheKey.of("0", ...Array.from({ length: 10 }, (_, index) => `${index + 1}`));
				assert.deepStrictEqual(yield* refused(deep), { at: deep.key, detail: count });
			}
			assert.lengthOf(calls, 0);
			assert.lengthOf(programs(), 0);
			const error = yield* Effect.flip(cache.restore(PATHS, "a,b"));
			assert.strictEqual(error.message, 'The cache key "a,b" cannot be used: it holds a comma');
		}).pipe(Effect.provide(layer));
	});

	it.effect("accepts ten keys of 512 characters", () => {
		const { layer, calls } = host(noZstd);
		return Effect.gen(function* () {
			const cache = yield* ActionCache;
			assert.isTrue(Option.isNone(yield* cache.restore(PATHS, "k".repeat(512), { restoreKeys: nine })));
			assert.lengthOf(calls, 1);
		}).pipe(Effect.provide(layer));
	});
});
