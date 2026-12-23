import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	chmodSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	readlinkSync,
	renameSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { PackageManagerPin } from "@effected/npm";
import { Effect, Fiber, FileSystem, Layer, Logger, Option, PlatformError, Sink, Stream } from "effect";
import { FetchHttpClient } from "effect/http";
import { badArgument } from "effect/PlatformError";
import { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { ActionEnvironment, PackageManagerInstaller, ToolInstaller, ToolInstallerError } from "../src/index.js";
import { settle } from "./results.js";

/** A scratch tool-cache root, removed by the test that made it. */
const scratch = () => mkdtempSync(join(tmpdir(), "effected-toolcache-"));

const alwaysFails: typeof globalThis.fetch = async () => new Response("no", { status: 500 });

/**
 * The real thing: real filesystem, real `tar`, real `unzip`.
 *
 * @remarks
 * A stubbed filesystem cannot test this module's central claim. Stage-then-swap
 * is a statement about what the filesystem contains after a partial failure,
 * and an in-memory double would only assert the double. Extraction has the same
 * problem one level up — a fake spawner proves the arguments were assembled,
 * not that `tar` accepts them.
 */
const live = (root: string, fetch: typeof globalThis.fetch = alwaysFails, env: Record<string, string> = {}) =>
	ToolInstaller.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root, PATH: process.env.PATH ?? "", ...env }),
				NodeServices.layer,
				FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
			),
		),
	);

/**
 * The cache path's arch segment under `ActionEnvironment.layerTest`, which
 * seeds `RUNNER_ARCH: "X64"`: the installer reads the runner's answer, not
 * the host's `process.arch`.
 */
const SEEDED_ARCH = "x64";

const withRoot = <A, E>(
	use: (root: string) => Effect.Effect<A, E, ToolInstaller>,
	options: { fetch?: typeof globalThis.fetch; env?: Record<string, string> } = {},
) => {
	const root = scratch();
	return use(root).pipe(
		Effect.provide(live(root, options.fetch ?? alwaysFails, options.env ?? {})),
		Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
	);
};

/** A real gzipped tarball containing one file. */
const makeTarball = (directory: string, contents: string): string => {
	const staging = join(directory, "payload");
	mkdirSync(staging, { recursive: true });
	writeFileSync(join(staging, "tool.txt"), contents);
	const archive = join(directory, "tool.tar.gz");
	execFileSync("tar", ["czf", archive, "-C", staging, "tool.txt"]);
	return archive;
};

/** A real zip containing one file. */
const makeZip = (directory: string, contents: string): string => {
	const staging = join(directory, "zip-payload");
	mkdirSync(staging, { recursive: true });
	writeFileSync(join(staging, "tool.txt"), contents);
	const archive = join(directory, "tool.zip");
	execFileSync("zip", ["-q", archive, "tool.txt"], { cwd: staging });
	return archive;
};

/**
 * A spawner built through core's own `ChildProcessSpawner.make`, counting
 * every spawn and answering each with one scripted handle.
 *
 * @remarks
 * The COUNT is the point: the convenience members (`string`, `exitCode`) each
 * spawn independently, so an implementation that composes them re-executes the
 * command — the exact defect that failed 5/5 Windows extraction jobs while
 * POSIX stayed green on idempotency. A test asserting only on outputs cannot
 * see the second execution; the counter can.
 */
const countingSpawner = (script: { readonly exitCode: number; readonly output: string }) => {
	let spawns = 0;
	const argvs: Array<ReadonlyArray<string>> = [];
	const service = ChildProcessSpawner.make((command) =>
		Effect.sync(() => {
			spawns += 1;
			if (command._tag === "StandardCommand") argvs.push([command.command, ...command.args.map(String)]);
			const bytes = new TextEncoder().encode(script.output);
			return ChildProcessSpawner.makeHandle({
				pid: ChildProcessSpawner.ProcessId(4321),
				exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(script.exitCode)),
				exitStatus: Effect.map(Effect.succeed(ChildProcessSpawner.ExitCode(script.exitCode)), (code) => ({
					_tag: "Exited" as const,
					code,
				})),
				isRunning: Effect.succeed(false),
				kill: () => Effect.void,
				stdin: Sink.drain,
				stdout: Stream.fromIterable([bytes]),
				stderr: Stream.empty,
				all: Stream.fromIterable([bytes]),
				getInputFd: () => Sink.drain,
				getOutputFd: () => Stream.empty,
				unref: Effect.succeed(Effect.void),
			});
		}),
	);
	return {
		count: () => spawns,
		argvs: () => argvs,
		layer: Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, service),
	};
};

/**
 * The live layer with one or more `FileSystem` members replaced.
 *
 * @remarks
 * Everything else stays the real thing — the point is to observe or fail
 * exactly one member (chmod) while the download, the staging copy and the
 * swap all run against the real filesystem.
 */
const liveWithFileSystem = (
	root: string,
	mutate: (fs: FileSystem.FileSystem) => FileSystem.FileSystem,
	fetch: typeof globalThis.fetch,
	env: Record<string, string> = {},
) =>
	ToolInstaller.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root, ...env }),
				// NodeServices FIRST, the mutated FileSystem after it: the last
				// provider of a duplicated service wins the merge.
				NodeServices.layer,
				Layer.effect(FileSystem.FileSystem, Effect.map(FileSystem.FileSystem, mutate)).pipe(
					Layer.provide(NodeServices.layer),
				),
				FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
			),
		),
	);

/**
 * What the Node platform hands back for a cross-device rename: the errno maps
 * to no named tag, so it is `Unknown` with the `EXDEV` exception as the cause.
 */
const exdev = (from: string, to: string) =>
	PlatformError.systemError({
		_tag: "Unknown",
		module: "FileSystem",
		method: "rename",
		pathOrDescriptor: from,
		syscall: "rename",
		cause: Object.assign(new Error(`EXDEV: cross-device link not permitted, rename '${from}' -> '${to}'`), {
			code: "EXDEV",
			syscall: "rename",
		}),
	});

/** A fetch that counts its calls — the observable for "did it download?". */
const countingFetch = (respond: () => Response) => {
	let count = 0;
	const fetch: typeof globalThis.fetch = async () => {
		count += 1;
		return respond();
	};
	return { fetch, count: () => count };
};

/** The live layer with the spawner replaced by a scripted, counting one. */
const liveWithSpawner = (root: string, spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>) =>
	ToolInstaller.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root }),
				// NodeServices FIRST, the scripted spawner after it: the last
				// provider of a duplicated service wins the merge.
				NodeServices.layer,
				FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(alwaysFails))),
				spawner,
			),
		),
	);

describe("ToolInstaller", () => {
	describe("the cache layout", () => {
		it("is the layout the runner and @actions/tool-cache both use", () => {
			// A contract with the runner, not an internal detail: a tool cached at
			// any other path is invisible to every other step in the workflow.
			assert.strictEqual(
				ToolInstaller.cachePath({ root: "/opt/hostedtoolcache", tool: "node", version: "22.11.0", arch: "x64" }),
				"/opt/hostedtoolcache/node/22.11.0/x64",
			);
		});

		it.live("the service's cachePath is the static layout over the resolved root — pure, no IO", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					// What PackageManagerInstaller writes into its shims BEFORE the
					// swap: the same answer `cacheDir` lands at, from the same closure,
					// so the two can no longer be derived twice and diverge.
					const installer = yield* ToolInstaller;
					assert.strictEqual(
						installer.cachePath("node", "22.11.0"),
						ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH }),
					);
					assert.isFalse(existsSync(installer.cachePath("node", "22.11.0")), "cachePath must not create anything");
				}),
			),
		);

		it.live("the cache path's arch segment is RUNNER_ARCH in Node's spelling", () =>
			Effect.gen(function* () {
				const segments = yield* Effect.forEach(
					[
						["X64", "x64"],
						["ARM64", "arm64"],
						["X86", "ia32"],
						["ARM", "arm"],
					] as const,
					([runner]) =>
						withRoot(
							(root) =>
								Effect.map(ToolInstaller, (installer) =>
									installer.cachePath("node", "1.0.0").slice(`${root}/node/1.0.0/`.length),
								),
							{ env: { RUNNER_ARCH: runner } },
						),
				);
				assert.deepStrictEqual(segments, ["x64", "arm64", "ia32", "arm"]);
			}),
		);

		it.live("cacheDir lands exactly where cachePath said it would", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const source = join(root, "staged");
					mkdirSync(source, { recursive: true });
					writeFileSync(join(source, "tool.txt"), "x");
					assert.strictEqual(yield* installer.cacheDir(source, "node", "1.2.3"), installer.cachePath("node", "1.2.3"));
				}),
			),
		);
	});

	describe("find", () => {
		it.live("reports a cached tool", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const expected = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
					mkdirSync(expected, { recursive: true });
					assert.deepStrictEqual(yield* (yield* ToolInstaller).find("node", "22.11.0"), Option.some(expected));
				}),
			),
		);

		it.live("reports nothing for a tool that is not there", () =>
			withRoot(() =>
				Effect.gen(function* () {
					assert.isTrue(Option.isNone(yield* (yield* ToolInstaller).find("node", "0.0.1")));
				}),
			),
		);

		it.live("reports nothing when the cache path is a file rather than a directory", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					// A stray file where a tool directory belongs is corruption, and
					// answering "found" for it hands the caller a path it cannot use.
					const expected = ToolInstaller.cachePath({ root, tool: "node", version: "1.0.0", arch: SEEDED_ARCH });
					mkdirSync(join(expected, ".."), { recursive: true });
					writeFileSync(expected, "not a directory");
					assert.isTrue(Option.isNone(yield* (yield* ToolInstaller).find("node", "1.0.0")));
				}),
			),
		);
	});

	describe("caching, and the stage-then-swap invariant", () => {
		it.live("installs a directory at the cache path", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const source = join(root, "src");
					mkdirSync(source, { recursive: true });
					writeFileSync(join(source, "bin"), "#!/bin/sh\n");

					const installer = yield* ToolInstaller;
					const cached = yield* installer.cacheDir(source, "node", "22.11.0");
					assert.strictEqual(
						cached,
						ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH }),
					);
					assert.strictEqual(readFileSync(join(cached, "bin"), "utf8"), "#!/bin/sh\n");
					assert.deepStrictEqual(yield* installer.find("node", "22.11.0"), Option.some(cached));
					// The contract: `cacheDir` CONSUMES its source. On one filesystem the
					// tree is renamed into the cache, so nothing is left at the source path.
					assert.isFalse(existsSync(source), "cacheDir must consume its source");
				}),
			),
		);

		it.live("falls back to a copy when the source is on another filesystem, and still consumes it", () => {
			const root = scratch();
			const source = join(root, "src");
			let refused = 0;
			return Effect.gen(function* () {
				mkdirSync(join(source, "nested"), { recursive: true });
				writeFileSync(join(source, "bin"), "#!/bin/sh\n");
				writeFileSync(join(source, "nested", "lib.js"), "module.exports = 1;\n");

				const installer = yield* ToolInstaller;
				const cached = yield* installer.cacheDir(source, "node", "22.11.0");
				assert.strictEqual(refused, 1, "exactly the source rename is refused; the swap into the cache stays real");
				assert.strictEqual(readFileSync(join(cached, "bin"), "utf8"), "#!/bin/sh\n");
				assert.strictEqual(readFileSync(join(cached, "nested", "lib.js"), "utf8"), "module.exports = 1;\n");
				assert.deepStrictEqual(yield* installer.find("node", "22.11.0"), Option.some(cached));
				assert.isFalse(existsSync(source), "the copy path must consume the source too");
			}).pipe(
				Effect.provide(
					liveWithFileSystem(
						root,
						(fs) => ({
							...fs,
							// A cross-device rename: Node reports EXDEV, which the platform
							// maps to an `Unknown` SystemError with the errno as its cause.
							rename: (from, to) =>
								from === source
									? Effect.sync(() => {
											refused += 1;
										}).pipe(Effect.flatMap(() => Effect.fail(exdev(from, to))))
									: fs.rename(from, to),
						}),
						alwaysFails,
					),
				),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("does not fall back to a copy for a rename failure that is not EXDEV", () => {
			const root = scratch();
			const source = join(root, "src");
			return Effect.gen(function* () {
				mkdirSync(source, { recursive: true });
				writeFileSync(join(source, "bin"), "#!/bin/sh\n");

				const installer = yield* ToolInstaller;
				const error = yield* Effect.flip(installer.cacheDir(source, "node", "22.11.0"));
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "cacheFailed");
				// A copy fallback here would mask a real failure (a permission
				// problem, say) as a slow success — and would have consumed the source.
				assert.isTrue(existsSync(join(source, "bin")), "a non-EXDEV failure must leave the source untouched");
				assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")));
			}).pipe(
				Effect.provide(
					liveWithFileSystem(
						root,
						(fs) => ({
							...fs,
							rename: (from, to) =>
								from === source
									? Effect.fail(
											PlatformError.systemError({
												_tag: "PermissionDenied",
												module: "FileSystem",
												method: "rename",
												pathOrDescriptor: from,
												cause: Object.assign(new Error(`EACCES: permission denied, rename '${from}' -> '${to}'`), {
													code: "EACCES",
												}),
											}),
										)
									: fs.rename(from, to),
						}),
						alwaysFails,
					),
				),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("leaves NOTHING at the cache path when the install fails", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					// THE invariant. An implementation that creates the destination and
					// then copies into it leaves an empty directory behind here — and
					// `find` reports an empty directory as a hit, so every later run
					// uses a tool that is not there and never re-downloads it.
					const error = yield* Effect.flip(installer.cacheDir(join(root, "does-not-exist"), "node", "22.11.0"));
					assert.instanceOf(error, ToolInstallerError);
					assert.strictEqual(error.reason, "cacheFailed");

					const destination = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
					assert.isFalse(existsSync(destination), "a failed install must not leave a partial tool behind");
					assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")));
				}),
			),
		);

		it.live("leaves no staging directory behind after a failure", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					yield* Effect.flip(installer.cacheDir(join(root, "does-not-exist"), "node", "22.11.0"));
					const { readdirSync } = yield* Effect.promise(() => import("node:fs"));
					const leftovers = readdirSync(root).filter((entry) => entry.startsWith(".staging-"));
					assert.deepStrictEqual(leftovers, [], "the staging directory must be cleaned up on the failure path");
				}),
			),
		);

		it.live("replaces an existing install rather than merging into it", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const first = join(root, "first");
					mkdirSync(first, { recursive: true });
					writeFileSync(join(first, "stale.txt"), "old");
					yield* installer.cacheDir(first, "node", "22.11.0");

					const second = join(root, "second");
					mkdirSync(second, { recursive: true });
					writeFileSync(join(second, "fresh.txt"), "new");
					const cached = yield* installer.cacheDir(second, "node", "22.11.0");

					// A merge would leave `stale.txt` from the previous version's
					// layout sitting in the new install.
					assert.isTrue(existsSync(join(cached, "fresh.txt")));
					assert.isFalse(existsSync(join(cached, "stale.txt")), "a re-install must replace, not merge");
				}),
			),
		);

		it.live("installs a single file under the name it is given", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const source = join(root, "downloaded-binary");
					writeFileSync(source, "binary");
					const cached = yield* (yield* ToolInstaller).cacheFile(source, "mytool", "mytool", "1.0.0");
					assert.strictEqual(readFileSync(join(cached, "mytool"), "utf8"), "binary");
				}),
			),
		);
	});

	describe("extraction", () => {
		it.live("extracts a real gzipped tarball", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const archive = makeTarball(root, "hello");
					const extracted = yield* (yield* ToolInstaller).extractTar(archive);
					assert.strictEqual(readFileSync(join(extracted, "tool.txt"), "utf8"), "hello");
				}),
			),
		);

		it.live("extracts into a destination it is given, creating it", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const archive = makeTarball(root, "hello");
					const destination = join(root, "nested", "target");
					const extracted = yield* (yield* ToolInstaller).extractTar(archive, { destination });
					assert.strictEqual(extracted, destination);
					assert.strictEqual(readFileSync(join(destination, "tool.txt"), "utf8"), "hello");
				}),
			),
		);

		it.live("fails typed, carrying tar's own complaint, on a corrupt archive", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const archive = join(root, "not-really.tar.gz");
					writeFileSync(archive, "this is not a tarball");
					const error = yield* Effect.flip((yield* ToolInstaller).extractTar(archive));
					assert.strictEqual(error.reason, "extractFailed");
					// The exit code alone says only "it failed"; stderr is the difference
					// between a corrupt archive and tar not being installed.
					assert.isAbove((error.stderr ?? "").length, 0, "tar's stderr must survive");
					// A direct call names the caller's own archive path.
					assert.strictEqual(error.subject, archive);
				}),
			),
		);
	});

	describe("extraction runs exactly once", () => {
		it.live("a successful extraction spawns its command EXACTLY once", () =>
			Effect.gen(function* () {
				// This counter is the mutant that was alive in production: `string`
				// then `exitCode` are two spawns, and the second one is what failed
				// 5/5 on Windows where ExtractToDirectory refuses to overwrite.
				const root = scratch();
				const tarSpawner = countingSpawner({ exitCode: 0, output: "" });
				yield* Effect.flatMap(ToolInstaller, (installer) => installer.extractTar(join(root, "a.tgz"))).pipe(
					Effect.provide(liveWithSpawner(root, tarSpawner.layer)),
				);
				assert.strictEqual(tarSpawner.count(), 1, "extractTar must spawn exactly once");

				const zipSpawner = countingSpawner({ exitCode: 0, output: "" });
				yield* Effect.flatMap(ToolInstaller, (installer) => installer.extractZip(join(root, "a.zip"))).pipe(
					Effect.provide(liveWithSpawner(root, zipSpawner.layer)),
				);
				assert.strictEqual(zipSpawner.count(), 1, "extractZip must spawn exactly once");
				rmSync(root, { recursive: true, force: true });
			}),
		);

		it.live("a failed extraction spawns once and reports THAT run's complaint", () =>
			Effect.gen(function* () {
				const root = scratch();
				const spawner = countingSpawner({ exitCode: 1, output: "the actual complaint" });
				const error = yield* Effect.flip(
					Effect.flatMap(ToolInstaller, (installer) => installer.extractTar(join(root, "a.tgz"))).pipe(
						Effect.provide(liveWithSpawner(root, spawner.layer)),
					),
				);
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "extractFailed");
				assert.strictEqual(error.stderr, "the actual complaint");
				assert.strictEqual(spawner.count(), 1, "the failure must come from the one and only run");
				rmSync(root, { recursive: true, force: true });
			}),
		);

		it.live("extracting the same zip twice into the same destination succeeds", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					// The idempotency claim: extraction into a pre-populated
					// destination must overwrite, not refuse — the POSIX half runs
					// here (`unzip -o`); the Windows half is the three-argument
					// ExtractToDirectory overwrite overload in the same code path.
					const archive = makeZip(root, "zipped");
					const destination = join(root, "dest");
					const installer = yield* ToolInstaller;
					yield* installer.extractZip(archive, { destination });
					yield* installer.extractZip(archive, { destination });
					assert.strictEqual(readFileSync(join(destination, "tool.txt"), "utf8"), "zipped");
				}),
			),
		);
	});

	describe("download", () => {
		it.live("streams the body to a file", () =>
			withRoot(
				() =>
					Effect.gen(function* () {
						const file = yield* (yield* ToolInstaller).download("https://example.test/tool.tar.gz");
						assert.strictEqual(readFileSync(file, "utf8"), "archive-bytes");
					}),
				{ fetch: async () => new Response("archive-bytes", { status: 200 }) },
			),
		);

		it.live("fails typed on a 404 and does NOT retry it", () =>
			withRoot(
				() =>
					Effect.gen(function* () {
						// A 404 will not fix itself; retrying it three times only makes a
						// broken url take longer to fail.
						const error = yield* Effect.flip((yield* ToolInstaller).download("https://example.test/gone"));
						assert.strictEqual(error.reason, "downloadFailed");
						assert.strictEqual(error.status, 404);
						assert.isFalse(error.retryable);
					}),
				{ fetch: async () => new Response("gone", { status: 404 }) },
			),
		);

		it.live("classifies what is worth retrying", () => {
			const of = (status?: number) =>
				new ToolInstallerError({
					reason: "downloadFailed",
					subject: "https://example.test/tool.tgz",
					...(status === undefined ? {} : { status }),
				});
			assert.isTrue(of(500).retryable);
			assert.isTrue(of(503).retryable);
			assert.isTrue(of(408).retryable);
			assert.isTrue(of(429).retryable);
			assert.isTrue(of().retryable, "a transport fault with no status is the most retryable thing there is");
			assert.isFalse(of(404).retryable);
			assert.isFalse(of(401).retryable);
			assert.isFalse(new ToolInstallerError({ reason: "extractFailed", subject: "tool.tgz" }).retryable);
			return Effect.void;
		});

		it.effect("a connection that stops moving times out typed, statusless, and retryable", () =>
			Effect.gen(function* () {
				// A fetch that never settles is the dead connection: without the
				// per-attempt budget this is a silent hang to the job timeout. Under
				// the virtual clock the default five-minute budget (plus the two
				// retries it makes possible) elapses instantly.
				const root = scratch();
				const stalled: typeof globalThis.fetch = () => new Promise<Response>(() => {});
				const exit = yield* settle(
					Effect.flip(
						Effect.flatMap(ToolInstaller, (installer) => installer.download("https://example.test/stall")).pipe(
							Effect.provide(live(root, stalled)),
						),
					),
					TestClock.adjust("6 minutes"),
				);
				rmSync(root, { recursive: true, force: true });
				assert.strictEqual(exit._tag, "Success", "the download must FAIL typed, not hang");
				if (exit._tag === "Success") {
					const error = exit.value;
					assert.instanceOf(error, ToolInstallerError);
					assert.strictEqual(error.reason, "downloadFailed");
					assert.isUndefined(error.status, "a timeout has no status");
					assert.isTrue(error.retryable, "a dead connection is a transport fault, the most retryable thing there is");
				}
			}),
		);
	});

	describe("provisionFile", () => {
		const options = { tool: "biome", version: "2.3.4", url: "https://example.test/biome", binary: "biome" };
		const binaryBody = "#!/bin/sh\necho biome\n";

		it.live("provisions a single binary: downloaded, executable, cached, binDir answered", () =>
			withRoot(
				(root) =>
					Effect.gen(function* () {
						const provisioned = yield* (yield* ToolInstaller).provisionFile(options);
						assert.strictEqual(
							provisioned.directory,
							ToolInstaller.cachePath({ root, tool: "biome", version: "2.3.4", arch: SEEDED_ARCH }),
						);
						// For a single binary the cached directory IS the addPath target.
						assert.strictEqual(provisioned.binDir, provisioned.directory);
						const file = join(provisioned.directory, "biome");
						assert.strictEqual(readFileSync(file, "utf8"), binaryBody);
						// The executable bit is the difference between a cached tool and a
						// cached file, and it must be ON THE CACHED FILE — a chmod after
						// caching would mutate a swapped-in entry, and a skipped chmod
						// ships a binary the runner cannot execute.
						assert.strictEqual(statSync(file).mode & 0o777, 0o755);
					}),
				{ fetch: async () => new Response(binaryBody, { status: 200 }) },
			),
		);

		it.live("short-circuits on a cache hit carrying the binary, and the hit answers binDir too", () => {
			const counting = countingFetch(() => new Response(binaryBody, { status: 200 }));
			return withRoot(
				(root) =>
					Effect.gen(function* () {
						const directory = ToolInstaller.cachePath({ root, tool: "biome", version: "2.3.4", arch: SEEDED_ARCH });
						mkdirSync(directory, { recursive: true });
						writeFileSync(join(directory, "biome"), "already cached");
						const provisioned = yield* (yield* ToolInstaller).provisionFile(options);
						assert.strictEqual(provisioned.directory, directory);
						assert.strictEqual(provisioned.binDir, directory);
						assert.strictEqual(readFileSync(join(directory, "biome"), "utf8"), "already cached");
						assert.strictEqual(counting.count(), 0, "a hit must not download");
					}),
				{ fetch: counting.fetch },
			);
		});

		it.live("reinstalls over a foreign hit that is MISSING the binary", () => {
			// find's own TSDoc warning made real: the tool cache is shared, and a
			// foreign entry guarantees only the location contract. An entry without
			// the named binary cannot run the tool, so it is treated as a miss —
			// answering it as a hit is the shipped-bug shape the warning records.
			const counting = countingFetch(() => new Response(binaryBody, { status: 200 }));
			return withRoot(
				(root) =>
					Effect.gen(function* () {
						const directory = ToolInstaller.cachePath({ root, tool: "biome", version: "2.3.4", arch: SEEDED_ARCH });
						mkdirSync(directory, { recursive: true });
						writeFileSync(join(directory, "other-layout.txt"), "a different writer's idea of biome");
						const provisioned = yield* (yield* ToolInstaller).provisionFile(options);
						assert.strictEqual(counting.count(), 1, "a hit without the binary must reinstall");
						assert.strictEqual(readFileSync(join(provisioned.directory, "biome"), "utf8"), binaryBody);
					}),
				{ fetch: counting.fetch },
			);
		});

		it.live("skips chmod entirely when RUNNER_OS is Windows", () => {
			const root = scratch();
			const chmods: Array<string> = [];
			const spying = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
				...fs,
				chmod: (file, mode) => {
					chmods.push(String(file));
					return fs.chmod(file, mode);
				},
			});
			return Effect.gen(function* () {
				const provisioned = yield* Effect.flatMap(ToolInstaller, (installer) => installer.provisionFile(options));
				assert.deepStrictEqual(chmods, [], "no chmod may be attempted on Windows — the bit does not exist there");
				assert.strictEqual(provisioned.binDir, provisioned.directory);
			}).pipe(
				Effect.provide(
					liveWithFileSystem(root, spying, async () => new Response(binaryBody, { status: 200 }), {
						RUNNER_OS: "Windows",
					}),
				),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live(
			"the control: off Windows the same spy sees the downloaded file chmodded first, then the staged entry",
			() => {
				const root = scratch();
				const chmods: Array<string> = [];
				const spying = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
					...fs,
					chmod: (file, mode) => {
						chmods.push(String(file));
						return fs.chmod(file, mode);
					},
				});
				return Effect.gen(function* () {
					yield* Effect.flatMap(ToolInstaller, (installer) => installer.provisionFile(options));
					assert.lengthOf(chmods, 2, "the Windows test's spy must be able to see a chmod at all");
					assert.isTrue(
						chmods[0]?.endsWith("download"),
						"the first chmod lands on the downloaded file, before caching",
					);
					// The staging directory becomes the entry, and mkdtemp made it 0700.
					assert.include(chmods[1] ?? "", ".staging-", "the second opens up the staged entry before the swap");
				}).pipe(
					Effect.provide(liveWithFileSystem(root, spying, async () => new Response(binaryBody, { status: 200 }))),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			},
		);

		it.live("a chmod failure is cacheFailed naming the tool, not the downloaded file, and nothing is cached", () => {
			const root = scratch();
			const failing = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
				...fs,
				chmod: () => Effect.fail(badArgument({ module: "FileSystem", method: "chmod", description: "refused" })),
			});
			return Effect.gen(function* () {
				const error = yield* Effect.flip(
					Effect.flatMap(ToolInstaller, (installer) => installer.provisionFile(options)),
				);
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "cacheFailed");
				// The downloaded file is a temporary path: the subject names the tool, and the file stays on cause.
				assert.strictEqual(error.subject, "biome");
				assert.strictEqual(ToolInstaller.show(error), 'cacheFailed: "biome"');
				// The failure happened BEFORE caching, so the cache must not contain
				// a non-executable binary for every later run to find.
				const found = yield* Effect.flatMap(ToolInstaller, (installer) => installer.find("biome", "2.3.4"));
				assert.isTrue(Option.isNone(found));
			}).pipe(
				Effect.provide(liveWithFileSystem(root, failing, async () => new Response(binaryBody, { status: 200 }))),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});
	});

	describe("provisionArchive", () => {
		/** Files written into a fresh directory, then archived from it. */
		const tree = (directory: string, files: Record<string, string>): string => {
			const staging = mkdtempSync(join(directory, "tree-"));
			for (const [name, contents] of Object.entries(files)) {
				mkdirSync(join(staging, name, ".."), { recursive: true });
				writeFileSync(join(staging, name), contents);
			}
			return staging;
		};
		const tarOf = (directory: string, files: Record<string, string>): Uint8Array => {
			const staging = tree(directory, files);
			// Every top-level directory recorded 0700, so the entry's 0755 is the installer's doing.
			for (const top of readdirSync(staging)) {
				if (statSync(join(staging, top)).isDirectory()) chmodSync(join(staging, top), 0o700);
			}
			const archive = join(directory, `archive-${Math.random().toString(36).slice(2)}.tar.gz`);
			execFileSync("tar", ["czf", archive, "-C", staging, "."]);
			return new Uint8Array(readFileSync(archive));
		};
		/** A tarball under any compression `tar` writes: `J` xz, `j` bzip2, none for a plain tarball. */
		const tarWith = (compression: "J" | "j" | "", directory: string, files: Record<string, string>): Uint8Array => {
			const staging = tree(directory, files);
			const archive = join(directory, `archive-${Math.random().toString(36).slice(2)}.tar`);
			execFileSync("tar", [`c${compression}f`, archive, "-C", staging, "."]);
			return new Uint8Array(readFileSync(archive));
		};
		const zipOf = (directory: string, files: Record<string, string>): Uint8Array => {
			const staging = tree(directory, files);
			const archive = join(directory, `archive-${Math.random().toString(36).slice(2)}.zip`);
			execFileSync("zip", ["-qr", archive, "."], { cwd: staging });
			return new Uint8Array(readFileSync(archive));
		};
		/** A fetch serving one archive, counting its calls. Built per test, once the scratch root exists. */
		const serving = (bytes: () => Uint8Array) => countingFetch(() => new Response(bytes(), { status: 200 }));
		const stagingLeftovers = (root: string) =>
			(existsSync(root) ? readdirSync(root) : []).filter((entry) => entry.startsWith(".staging-"));

		const NODE = "node-v22.11.0-linux-x64";
		const node = {
			tool: "node",
			version: "22.11.0",
			url: "https://example.test/node.tar.gz",
			format: "tar",
			subdirectory: `${NODE}/bin`,
			binary: "node",
		} as const;
		const nodeFiles = {
			[`${NODE}/bin/node`]: "#!/bin/sh\necho node\n",
			[`${NODE}/lib/node_modules/npm/package.json`]: "{}",
		};

		// The host-independent half: bsdtar (macOS, Windows) ignores `z` when it reads and detects the
		// compression anyway, so only GNU tar fails `xzf` on an xz archive. The argv is what pins it.
		it.live('format "tar" extracts with `tar xf`, leaving the compression to tar', () => {
			const root = scratch();
			const spawner = countingSpawner({ exitCode: 0, output: "" });
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				// The scripted tar unpacks nothing, so the layout check fails: the argv is the point.
				yield* Effect.flip(installer.provisionArchive(node));
				const tars = spawner.argvs().filter((argv) => argv[0] === "tar");
				assert.strictEqual(tars.length, 1);
				assert.strictEqual(tars[0]?.[1], "xf");
			}).pipe(
				Effect.provide(
					ToolInstaller.layer.pipe(
						Layer.provide(
							Layer.mergeAll(
								ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root }),
								NodeServices.layer,
								FetchHttpClient.layer.pipe(
									Layer.provide(
										Layer.succeed(FetchHttpClient.Fetch)(
											async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }),
										),
									),
								),
								spawner.layer,
							),
						),
					),
				),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		// `"tar"` names a tarball, not its compression: `tar` detects it from the archive's own bytes,
		// so the downloaded file needs no suffix. Zig ships `.tar.xz` alone.
		for (const [compression, label] of [
			["J", "an xz-compressed tarball"],
			["j", "a bzip2-compressed tarball"],
			["", "an uncompressed tarball"],
		] as const) {
			it.live(`${label} installs under format "tar"`, () => {
				const root = scratch();
				const counting = serving(() => tarWith(compression, root, nodeFiles));
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const provisioned = yield* installer.provisionArchive(node);
					const directory = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
					assert.strictEqual(provisioned.binDir, join(directory, "bin"));
					assert.strictEqual(readFileSync(join(directory, "bin", "node"), "utf8"), "#!/bin/sh\necho node\n");
					assert.strictEqual(statSync(join(directory, "bin", "node")).mode & 0o777, 0o755);
					assert.deepStrictEqual(stagingLeftovers(root), []);
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});
		}

		it.live(
			"a tarball: the wrapper is stripped, binDir is the subdirectory inside the entry, the binary executable",
			() => {
				const root = scratch();
				const counting = serving(() => tarOf(root, nodeFiles));
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const provisioned = yield* installer.provisionArchive(node);
					const directory = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
					assert.strictEqual(provisioned.directory, directory);
					assert.strictEqual(provisioned.binDir, join(directory, "bin"));
					// The canonical layout: what the runner image's own Node looks like.
					assert.strictEqual(readFileSync(join(directory, "bin", "node"), "utf8"), "#!/bin/sh\necho node\n");
					assert.isTrue(existsSync(join(directory, "lib", "node_modules", "npm", "package.json")));
					assert.isFalse(existsSync(join(directory, NODE)), "the wrapper must not be cached");
					assert.strictEqual(statSync(join(directory, "bin", "node")).mode & 0o777, 0o755);
					assert.strictEqual(
						statSync(directory).mode & 0o777,
						0o755,
						"the entry is 0755 whatever the wrapper recorded",
					);
					assert.deepStrictEqual(stagingLeftovers(root), []);
					// The hit resolves binDir exactly as the install did, without a download.
					assert.deepStrictEqual(yield* installer.provisionArchive(node), { ...provisioned, hit: true });
					assert.strictEqual(counting.count(), 1, "the second call is a hit");
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			},
		);

		it.live("a zip with a wrapper (Bun's shape): binDir is the entry itself", () => {
			const root = scratch();
			const counting = serving(() => zipOf(root, { "bun-linux-x64/bun": "bun" }));
			return Effect.gen(function* () {
				const provisioned = yield* (yield* ToolInstaller).provisionArchive({
					tool: "bun",
					version: "1.2.3",
					url: "https://example.test/bun.zip",
					format: "zip",
					subdirectory: "bun-linux-x64/",
					binary: "bun",
				});
				assert.strictEqual(provisioned.binDir, provisioned.directory);
				assert.strictEqual(readFileSync(join(provisioned.directory, "bun"), "utf8"), "bun");
				assert.isFalse(existsSync(join(provisioned.directory, "bun-linux-x64")));
			}).pipe(
				Effect.provide(live(root, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("a flat zip (Deno's shape): no subdirectory, the whole tree is the entry", () => {
			const root = scratch();
			const counting = serving(() => zipOf(root, { deno: "deno" }));
			return Effect.gen(function* () {
				const provisioned = yield* (yield* ToolInstaller).provisionArchive({
					tool: "deno",
					version: "2.0.0",
					url: "https://example.test/deno.zip",
					format: "zip",
					binary: "deno",
				});
				assert.strictEqual(provisioned.binDir, provisioned.directory);
				assert.strictEqual(readFileSync(join(provisioned.directory, "deno"), "utf8"), "deno");
				assert.deepStrictEqual(stagingLeftovers(root), []);
			}).pipe(
				Effect.provide(live(root, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("a hit holding the binary at binDir is answered without a download", () => {
			const root = scratch();
			const counting = serving(() => tarOf(root, nodeFiles));
			return Effect.gen(function* () {
				// What setup-node, or the runner image, leaves: the canonical layout.
				const directory = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
				mkdirSync(join(directory, "bin"), { recursive: true });
				writeFileSync(join(directory, "bin", "node"), "preinstalled");
				const provisioned = yield* (yield* ToolInstaller).provisionArchive(node);
				assert.deepStrictEqual(provisioned, {
					directory,
					binDir: join(directory, "bin"),
					binary: join(directory, "bin", "node"),
					hit: true,
					verified: false,
					replaced: false,
				});
				assert.strictEqual(counting.count(), 0, "a hit must not download");
				assert.strictEqual(readFileSync(join(directory, "bin", "node"), "utf8"), "preinstalled");
			}).pipe(
				Effect.provide(live(root, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("reinstalls over a foreign hit that lacks the binary at binDir", () => {
			const root = scratch();
			const counting = serving(() => tarOf(root, nodeFiles));
			return Effect.gen(function* () {
				// The binary is in the entry, but at the TOP, not in bin/: the hit
				// check must look where this call's binDir is, not anywhere.
				const directory = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
				mkdirSync(directory, { recursive: true });
				writeFileSync(join(directory, "node"), "a different writer's layout");
				const provisioned = yield* (yield* ToolInstaller).provisionArchive(node);
				assert.strictEqual(counting.count(), 1, "a hit without the binary must reinstall");
				assert.strictEqual(readFileSync(join(provisioned.binDir, "node"), "utf8"), "#!/bin/sh\necho node\n");
				assert.isFalse(existsSync(join(directory, "node")), "the reinstall replaces the foreign entry");
			}).pipe(
				Effect.provide(live(root, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("an archive without the binary where subdirectory says fails layoutUnexpected and caches nothing", () => {
			const root = scratch();
			const counting = serving(() => tarOf(root, { [`${NODE}/node`]: "misplaced" }));
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const error = yield* Effect.flip(installer.provisionArchive(node));
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "layoutUnexpected");
				assert.strictEqual(error.subject, "https://example.test/node.tar.gz");
				// What was looked for, the caller's own values, so the failure says what was missing.
				assert.strictEqual(error.binary, "node");
				assert.strictEqual(error.subdirectory, node.subdirectory);
				assert.strictEqual(
					ToolInstaller.show(error),
					`layoutUnexpected: "https://example.test/node.tar.gz": binary "node" in subdirectory "${node.subdirectory}"`,
				);
				assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")), "nothing may be cached");
				assert.deepStrictEqual(stagingLeftovers(root), []);
			}).pipe(
				Effect.provide(live(root, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("bytes that are no archive fail extractFailed naming the redacted url, not the temporary archive", () => {
			const root = scratch();
			const counting = serving(() => new TextEncoder().encode("this is not a tarball"));
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				for (const format of ["tar", "zip"] as const) {
					const error = yield* Effect.flip(
						installer.provisionArchive({
							...node,
							format,
							url: "https://user:pass@example.test/node.tar.gz?token=s3cr3t",
						}),
					);
					assert.instanceOf(error, ToolInstallerError);
					assert.strictEqual(error.reason, "extractFailed", format);
					assert.strictEqual(
						error.subject,
						"https://REDACTED:REDACTED@example.test/node.tar.gz?token=REDACTED",
						format,
					);
					assert.notInclude(error.subject, "pass", format);
					assert.notInclude(error.subject, "s3cr3t", format);
					assert.isAbove((error.stderr ?? "").length, 0, `${format}: the tool's complaint survives the re-pointing`);
					assert.strictEqual(ToolInstaller.show(error), 'extractFailed: "https://example.test/node.tar.gz"');
					assert.include(error.message, "https://");
				}
				assert.isTrue(Option.isNone(yield* installer.find("node", "22.11.0")), "nothing may be cached");
				assert.deepStrictEqual(stagingLeftovers(root), []);
			}).pipe(
				Effect.provide(live(root, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("an interrupted install leaves no hit and no staging directory", () => {
			const root = scratch();
			const counting = serving(() => tarOf(root, nodeFiles));
			const destination = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
			let reached = 0;
			// The run is interrupted at the last moment it can be: the swap into
			// the cache. Everything before it ran for real into the staging tree.
			const interrupting = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
				...fs,
				rename: (from, to) =>
					to === destination
						? Effect.sync(() => {
								reached += 1;
							}).pipe(Effect.andThen(Effect.interrupt))
						: fs.rename(from, to),
			});
			return Effect.gen(function* () {
				const exit = yield* Effect.exit(Effect.flatMap(ToolInstaller, (installer) => installer.provisionArchive(node)));
				assert.strictEqual(exit._tag, "Failure");
				assert.strictEqual(reached, 1, "the interruption must land on the swap, after the staged tree was complete");
				assert.isFalse(existsSync(destination), "an interrupted install must not read as a hit");
				assert.deepStrictEqual(stagingLeftovers(root), [], "the staging directory is removed on interruption");
			}).pipe(
				Effect.provide(liveWithFileSystem(root, interrupting, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("a subdirectory outside the archive is refused before any download", () => {
			const counting = countingFetch(() => new Response("never", { status: 200 }));
			return withRoot(
				() =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						for (const subdirectory of ["../escape/bin", "/abs/bin", "C:\\tool"]) {
							const error = yield* Effect.flip(installer.provisionArchive({ ...node, subdirectory }));
							assert.strictEqual(error.reason, "layoutUnexpected", subdirectory);
							assert.strictEqual(error.subject, subdirectory);
							assert.strictEqual(error.subdirectory, subdirectory);
							assert.strictEqual(error.binary, node.binary);
						}
						assert.strictEqual(counting.count(), 0);
					}),
				{ fetch: counting.fetch },
			);
		});

		describe("requires", () => {
			const LIB = "bats-support-0.3.0";
			const library = {
				tool: "bats-support",
				version: "0.3.0",
				url: "https://example.test/bats-support.tgz",
				format: "tar",
				subdirectory: LIB,
				requires: ["load.bash", "src/output.bash"],
			} as const;
			/** The library's tree, with `load.bash` recorded 0644: the archive's own mode, which `requires` must keep. */
			const libraryTar = (directory: string, files: Record<string, string>): Uint8Array => {
				const staging = mkdtempSync(join(directory, "lib-"));
				for (const [name, contents] of Object.entries(files)) {
					mkdirSync(join(staging, name, ".."), { recursive: true });
					writeFileSync(join(staging, name), contents);
					chmodSync(join(staging, name), 0o644);
				}
				const archive = join(directory, `lib-${Math.random().toString(36).slice(2)}.tar.gz`);
				execFileSync("tar", ["czf", archive, "-C", staging, "."]);
				return new Uint8Array(readFileSync(archive));
			};
			const libraryFiles = { [`${LIB}/load.bash`]: "source src/output.bash\n", [`${LIB}/src/output.bash`]: "x\n" };

			it.live("an archive with no binary: each required file is checked, none is made executable", () => {
				const root = scratch();
				const counting = serving(() => libraryTar(root, libraryFiles));
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					const provisioned = yield* installer.provisionArchive(library);
					const directory = ToolInstaller.cachePath({
						root,
						tool: "bats-support",
						version: "0.3.0",
						arch: SEEDED_ARCH,
					});
					assert.deepStrictEqual(provisioned, {
						directory,
						binDir: directory,
						binary: undefined,
						hit: false,
						verified: false,
						replaced: false,
					});
					assert.strictEqual(statSync(join(directory, "load.bash")).mode & 0o777, 0o644, "never chmodded");
					assert.strictEqual(statSync(join(directory, "src", "output.bash")).mode & 0o777, 0o644);
					assert.strictEqual(statSync(directory).mode & 0o777, 0o755, "the entry itself is 0755 as ever");
					assert.isTrue((yield* installer.provisionArchive(library)).hit);
					assert.strictEqual(counting.count(), 1, "the second call is a hit");
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});

			it.live("an archive missing a required file fails layoutUnexpected naming it, and caches nothing", () => {
				const root = scratch();
				const counting = serving(() => libraryTar(root, { [`${LIB}/load.bash`]: "x" }));
				return Effect.gen(function* () {
					const error = yield* Effect.flip((yield* ToolInstaller).provisionArchive(library));
					assert.strictEqual(error.reason, "layoutUnexpected");
					assert.strictEqual(error.subject, library.url);
					assert.strictEqual(error.required, "src/output.bash");
					assert.isUndefined(error.binary);
					assert.include(error.message, "src/output.bash");
					assert.strictEqual(
						ToolInstaller.show(error),
						`layoutUnexpected: "${library.url}": required file "src/output.bash"`,
					);
					const directory = ToolInstaller.cachePath({
						root,
						tool: "bats-support",
						version: "0.3.0",
						arch: SEEDED_ARCH,
					});
					assert.isFalse(existsSync(directory));
					assert.deepStrictEqual(stagingLeftovers(root), []);
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});

			it.live("with a binary too, a missing required file is still the failure, after the binary is found", () => {
				const root = scratch();
				const counting = serving(() => tarOf(root, nodeFiles));
				return Effect.gen(function* () {
					const error = yield* Effect.flip(
						(yield* ToolInstaller).provisionArchive({ ...node, requires: ["include/node/node.h"] }),
					);
					assert.strictEqual(error.required, "include/node/node.h");
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});

			it.live("a hit missing a required file is reinstalled over; one holding them all is a hit", () => {
				const root = scratch();
				const counting = serving(() => libraryTar(root, libraryFiles));
				return Effect.gen(function* () {
					const directory = ToolInstaller.cachePath({
						root,
						tool: "bats-support",
						version: "0.3.0",
						arch: SEEDED_ARCH,
					});
					mkdirSync(directory, { recursive: true });
					writeFileSync(join(directory, "load.bash"), "foreign");
					const provisioned = yield* (yield* ToolInstaller).provisionArchive(library);
					assert.isFalse(provisioned.hit);
					assert.strictEqual(counting.count(), 1, "a hit without src/output.bash must reinstall");
					assert.strictEqual(readFileSync(join(directory, "load.bash"), "utf8"), "source src/output.bash\n");
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});

			it.live("a required file that links out of the entry fails layoutUnexpected", () => {
				const root = scratch();
				const outside = join(root, "outside.bash");
				writeFileSync(outside, "not this library's");
				const counting = serving(() => {
					const staging = mkdtempSync(join(root, "lib-"));
					mkdirSync(join(staging, LIB, "src"), { recursive: true });
					writeFileSync(join(staging, LIB, "load.bash"), "x");
					symlinkSync(outside, join(staging, LIB, "src", "output.bash"));
					const archive = join(root, "escaping.tar.gz");
					execFileSync("tar", ["czf", archive, "-C", staging, "."]);
					return new Uint8Array(readFileSync(archive));
				});
				return Effect.gen(function* () {
					const error = yield* Effect.flip((yield* ToolInstaller).provisionArchive(library));
					assert.strictEqual(error.reason, "layoutUnexpected");
					assert.strictEqual(error.required, "src/output.bash");
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});

			it.live("a requires path that is absolute or climbs out fails before anything is downloaded", () => {
				const root = scratch();
				const counting = serving(() => libraryTar(root, libraryFiles));
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					for (const bad of ["../escape.bash", "/etc/passwd"]) {
						const error = yield* Effect.flip(installer.provisionArchive({ ...library, requires: [bad] }));
						assert.strictEqual(error.reason, "layoutUnexpected");
						assert.strictEqual(error.required, bad);
					}
					assert.strictEqual(counting.count(), 0);
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});

			it.live(
				"a call naming neither a binary nor requires (from JavaScript) fails before anything is downloaded",
				() => {
					const root = scratch();
					const counting = serving(() => libraryTar(root, libraryFiles));
					return Effect.gen(function* () {
						const untyped = (yield* ToolInstaller).provisionArchive as (
							options: unknown,
						) => Effect.Effect<unknown, ToolInstallerError>;
						const error = yield* Effect.flip(
							untyped({
								tool: "x",
								version: "1",
								url: "https://u:p@example.test/x.tgz?sig=s",
								format: "tar",
								requires: [],
							}),
						);
						assert.strictEqual(error.reason, "layoutUnexpected");
						assert.strictEqual(error.subject, "https://REDACTED:REDACTED@example.test/x.tgz?sig=REDACTED");
						assert.strictEqual(counting.count(), 0);
					}).pipe(
						Effect.provide(live(root, counting.fetch)),
						Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
					);
				},
			);

			it.live("verify on an archive: a poisoned hit is replaced through the real stage-then-swap", () => {
				const root = scratch();
				const counting = serving(() => tarOf(root, nodeFiles));
				return Effect.gen(function* () {
					const directory = ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: SEEDED_ARCH });
					mkdirSync(join(directory, "bin"), { recursive: true });
					writeFileSync(join(directory, "bin", "node"), "poisoned");
					const provisioned = yield* (yield* ToolInstaller).provisionArchive({
						...node,
						verify: (entry) =>
							readFileSync(entry.binary, "utf8") === "poisoned" ? Effect.fail("bad version" as const) : Effect.void,
					});
					assert.isTrue(provisioned.replaced);
					assert.strictEqual(readFileSync(join(directory, "bin", "node"), "utf8"), "#!/bin/sh\necho node\n");
					assert.strictEqual(counting.count(), 1);
				}).pipe(
					Effect.provide(live(root, counting.fetch)),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				);
			});
		});
	});

	describe("place", () => {
		/** A cached-looking entry on disk: an executable, a plain file and an in-tree relative link. */
		const entryAt = (directory: string) => {
			mkdirSync(join(directory, "lib"), { recursive: true });
			writeFileSync(join(directory, "binstub"), "#!/bin/sh\necho stub\n");
			chmodSync(join(directory, "binstub"), 0o755);
			writeFileSync(join(directory, "lib", "load.bash"), "x");
			chmodSync(join(directory, "lib", "load.bash"), 0o644);
			symlinkSync("lib/load.bash", join(directory, "load.bash"));
		};
		const place = (entry: string, target: string) =>
			Effect.flatMap(ToolInstaller, (installer) => installer.place(entry, target));
		const leftovers = (directory: string) =>
			(existsSync(directory) ? readdirSync(directory) : []).filter((name) => name.startsWith(".place-"));

		it.live("copies the entry with its modes and its links, making the target's parents", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const entry = join(root, "entry");
					entryAt(entry);
					const target = join(root, "home", ".local", "share", "bats-mock");
					yield* place(entry, target);
					assert.strictEqual(statSync(join(target, "binstub")).mode & 0o777, 0o755, "an executable stays executable");
					assert.strictEqual(execFileSync(join(target, "binstub"), { encoding: "utf8" }), "stub\n");
					assert.strictEqual(statSync(join(target, "lib", "load.bash")).mode & 0o777, 0o644);
					assert.isTrue(lstatSync(join(target, "load.bash")).isSymbolicLink(), "an in-tree link is copied as a link");
					assert.strictEqual(readlinkSync(join(target, "load.bash")), "lib/load.bash", "verbatim, still relative");
					assert.deepStrictEqual(leftovers(join(root, "home", ".local", "share")), []);
					assert.isTrue(existsSync(join(entry, "binstub")), "the entry stays where it was");
				}),
			),
		);

		it.live("replaces what is at the target, never merging with it", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const entry = join(root, "entry");
					entryAt(entry);
					const target = join(root, "lib", "bats-mock");
					mkdirSync(target, { recursive: true });
					writeFileSync(join(target, "stale.bash"), "from an older version");
					yield* place(entry, target);
					assert.isFalse(existsSync(join(target, "stale.bash")));
					assert.isTrue(existsSync(join(target, "binstub")));
				}),
			),
		);

		it.live("a link at the target is removed as a link, and what it points at is left alone", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const entry = join(root, "entry");
					entryAt(entry);
					const elsewhere = join(root, "elsewhere");
					mkdirSync(elsewhere, { recursive: true });
					writeFileSync(join(elsewhere, "precious"), "keep me");
					const target = join(root, "lib", "bats-mock");
					mkdirSync(join(root, "lib"), { recursive: true });
					symlinkSync(elsewhere, target);
					yield* place(entry, target);
					assert.isFalse(lstatSync(target).isSymbolicLink(), "the target is a directory now");
					assert.strictEqual(readFileSync(join(elsewhere, "precious"), "utf8"), "keep me");
					assert.isFalse(existsSync(join(elsewhere, "binstub")), "nothing was copied through the link");
				}),
			),
		);

		it.live("a linked entry is resolved first, so the target is a copy and not a link into the tool cache", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const real = join(root, "real-entry");
					entryAt(real);
					const linked = join(root, "linked-entry");
					symlinkSync(real, linked);
					const target = join(root, "lib", "bats-mock");
					yield* place(linked, target);
					assert.isFalse(lstatSync(target).isSymbolicLink());
					assert.isTrue(lstatSync(join(target, "binstub")).isFile());
				}),
			),
		);

		it.live("sweeps this target's stale names, as mkdtemp spells them here, and leaves every other name alone", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const entry = join(root, "entry");
					entryAt(entry);
					const parent = join(root, "lib");
					mkdirSync(parent, { recursive: true });
					const target = join(parent, "bats-mock");
					// Names an earlier place of this target could leave, made by the host's own mkdtemp, one of them a link.
					const stale = mkdtempSync(join(parent, ".place-bats-mock-"));
					writeFileSync(join(stale, "old.bash"), "old");
					const elsewhere = join(root, "elsewhere");
					mkdirSync(elsewhere);
					writeFileSync(join(elsewhere, "precious"), "keep me");
					const staleLink = mkdtempSync(join(parent, ".place-bats-mock-"));
					rmSync(staleLink, { recursive: true });
					symlinkSync(elsewhere, staleLink);
					// Not this target's: a sibling target's, and the unattributed legacy spelling.
					const sibling = mkdtempSync(join(parent, ".place-bats-mock-x-"));
					const legacy = mkdtempSync(join(parent, ".place-"));
					yield* place(entry, target);
					assert.isTrue(existsSync(join(target, "binstub")));
					assert.isFalse(existsSync(stale));
					assert.isFalse(existsSync(staleLink));
					assert.strictEqual(
						readFileSync(join(elsewhere, "precious"), "utf8"),
						"keep me",
						"a link is removed as a link",
					);
					assert.isTrue(existsSync(sibling));
					assert.isTrue(existsSync(legacy));
				}),
			),
		);

		it.live("repairs what a process killed between the two renames left: no target, the old copy aside", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const entry = join(root, "entry");
					entryAt(entry);
					const parent = join(root, "lib");
					const target = join(parent, "bats-mock");
					mkdirSync(target, { recursive: true });
					writeFileSync(join(target, "old.bash"), "old");
					// The state a kill leaves after the old target was renamed aside and before the copy was renamed in:
					// the old target under a fresh `.place-` name, the staged copy under another, and nothing at the target.
					const aside = mkdtempSync(join(parent, ".place-bats-mock-"));
					rmSync(aside, { recursive: true });
					renameSync(target, aside);
					const staged = mkdtempSync(join(parent, ".place-bats-mock-"));
					writeFileSync(join(staged, "binstub"), "half a copy");
					assert.isFalse(existsSync(target));
					yield* place(entry, target);
					assert.isTrue(existsSync(join(target, "binstub")));
					assert.isFalse(existsSync(join(target, "old.bash")));
					assert.deepStrictEqual(leftovers(parent), [], "the old copy and the stale staging are swept");
				}),
			),
		);

		it.live("a failure is placeFailed naming the target; the old target stays and no staging is left", () =>
			withRoot((root) =>
				Effect.gen(function* () {
					const target = join(root, "lib", "bats-mock");
					mkdirSync(target, { recursive: true });
					writeFileSync(join(target, "old.bash"), "old");
					const error = yield* Effect.flip(place(join(root, "no-such-entry"), target));
					assert.instanceOf(error, ToolInstallerError);
					assert.strictEqual(error.reason, "placeFailed");
					assert.strictEqual(error.subject, target);
					assert.strictEqual(ToolInstaller.show(error), `placeFailed: "${target}"`);
					assert.include(error.message, target);
					assert.strictEqual(readFileSync(join(target, "old.bash"), "utf8"), "old");
					assert.deepStrictEqual(leftovers(join(root, "lib")), []);
				}),
			),
		);
	});

	describe("temporary files", () => {
		/** The scratch root with its own RUNNER_TEMP inside it, so a leak is observable and nothing else writes there. */
		const withTemp = <A, E>(
			use: (paths: { readonly root: string; readonly temp: string }) => Effect.Effect<A, E, ToolInstaller>,
			fetch: typeof globalThis.fetch,
			mutate: (fs: FileSystem.FileSystem) => FileSystem.FileSystem = (fs) => fs,
		) => {
			const root = scratch();
			const temp = join(root, "runner-temp");
			return use({ root, temp }).pipe(
				Effect.provide(liveWithFileSystem(root, mutate, fetch, { RUNNER_TEMP: temp })),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		};
		/** A one-file tarball's bytes, built in a scratch directory that is removed at once. */
		const tarBytes = (): Uint8Array => {
			const directory = scratch();
			try {
				return new Uint8Array(readFileSync(makeTarball(directory, "t")));
			} finally {
				rmSync(directory, { recursive: true, force: true });
			}
		};
		/** Serves a tarball for a `.tar.gz` url and a bare binary for anything else. */
		const tarOrBinary: typeof globalThis.fetch = async (input) =>
			String(input instanceof Request ? input.url : input).endsWith(".tar.gz")
				? new Response(tarBytes(), { status: 200 })
				: new Response("bin", { status: 200 });
		const entries = (directory: string) => (existsSync(directory) ? readdirSync(directory) : []);

		/** A body that hands over one chunk, signals, then never ends: a connection cut mid-transfer. */
		const stallingBody = () => {
			let signal: () => void = () => {};
			const started = new Promise<void>((resolve) => {
				signal = resolve;
			});
			const fetch: typeof globalThis.fetch = async () =>
				new Response(
					new ReadableStream<Uint8Array>({
						start: (controller) => controller.enqueue(new Uint8Array(4096).fill(7)),
						pull: () => {
							signal();
							return new Promise<void>(() => {});
						},
					}),
					{ status: 200 },
				);
			return { fetch, started };
		};

		it.live("download and a destination-less extract land under RUNNER_TEMP, not the OS temp directory", () =>
			withTemp(
				({ root, temp }) =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						const file = yield* installer.download("https://example.test/f");
						assert.isTrue(file.startsWith(`${temp}/effected-download-`), file);
						const extracted = yield* installer.extractTar(makeTarball(root, "hello"));
						assert.isTrue(extracted.startsWith(`${temp}/effected-extract-`), extracted);
						assert.strictEqual(readFileSync(join(extracted, "tool.txt"), "utf8"), "hello");
					}),
				async () => new Response("bytes", { status: 200 }),
			),
		);

		it.live("download interrupted mid-body removes its partial file", () => {
			const stalling = stallingBody();
			return withTemp(
				({ temp }) =>
					Effect.gen(function* () {
						const fiber = yield* Effect.forkChild(
							Effect.flatMap(ToolInstaller, (installer) => installer.download("https://example.test/big")),
						);
						yield* Effect.promise(() => stalling.started);
						assert.lengthOf(entries(temp), 1, "the control: the attempt's directory exists mid-body");
						yield* Fiber.interrupt(fiber);
						assert.deepStrictEqual(entries(temp), [], "an interrupted download must not leave its partial file");
					}),
				stalling.fetch,
			);
		});

		it.live("provisionArchive interrupted mid-download leaves nothing in RUNNER_TEMP and no staging directory", () => {
			const stalling = stallingBody();
			return withTemp(
				({ root, temp }) =>
					Effect.gen(function* () {
						const fiber = yield* Effect.forkChild(
							Effect.flatMap(ToolInstaller, (installer) =>
								installer.provisionArchive({
									tool: "node",
									version: "22.11.0",
									url: "https://example.test/node.tar.gz",
									format: "tar",
									binary: "node",
								}),
							),
						);
						yield* Effect.promise(() => stalling.started);
						yield* Fiber.interrupt(fiber);
						assert.deepStrictEqual(entries(temp), []);
						assert.deepStrictEqual(
							entries(root).filter((entry) => entry.startsWith(".staging-")),
							[],
						);
					}),
				stalling.fetch,
			);
		});

		it.live("a body that fails and then succeeds on retry leaves exactly the final attempt's file", () => {
			let calls = 0;
			const fetch: typeof globalThis.fetch = async () => {
				calls += 1;
				if (calls > 1) {
					return new Response("the good bytes", { status: 200 });
				}
				return new Response(
					new ReadableStream<Uint8Array>({
						start: (controller) => controller.enqueue(new TextEncoder().encode("partial")),
						pull: (controller) => controller.error(new Error("connection reset")),
					}),
					{ status: 200 },
				);
			};
			return withTemp(
				({ temp }) =>
					Effect.gen(function* () {
						const file = yield* (yield* ToolInstaller).download("https://example.test/f");
						assert.strictEqual(calls, 2, "the control: the first body failed and was retried");
						assert.strictEqual(readFileSync(file, "utf8"), "the good bytes");
						assert.deepStrictEqual(entries(temp), [file.slice(temp.length + 1, -"/download".length)]);
					}),
				fetch,
			);
		});

		it.live("provisionFile and provisionArchive remove the download once the tool is cached", () =>
			withTemp(
				({ temp }) =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						yield* installer.provisionFile({
							tool: "biome",
							version: "1.0.0",
							url: "https://example.test/biome",
							binary: "biome",
						});
						assert.deepStrictEqual(entries(temp), [], "provisionFile");
						yield* installer.provisionArchive({
							tool: "tool",
							version: "1.0.0",
							url: "https://example.test/tool.tar.gz",
							format: "tar",
							binary: "tool.txt",
						});
						assert.deepStrictEqual(entries(temp), [], "provisionArchive");
					}),
				tarOrBinary,
			),
		);

		it.live(
			"an entry born from the staging directory (a flat archive, a single file) is 0755, not mkdtemp's 0700",
			() =>
				withTemp(
					() =>
						Effect.gen(function* () {
							const installer = yield* ToolInstaller;
							const flat = yield* installer.provisionArchive({
								tool: "deno",
								version: "2.0.0",
								url: "https://example.test/deno.tar.gz",
								format: "tar",
								binary: "tool.txt",
							});
							assert.strictEqual(statSync(flat.directory).mode & 0o777, 0o755, "flat archive entry");
							const single = yield* installer.provisionFile({
								tool: "biome",
								version: "1.0.0",
								url: "https://example.test/biome",
								binary: "biome",
							});
							assert.strictEqual(statSync(single.directory).mode & 0o777, 0o755, "single-file entry");
						}),
					tarOrBinary,
				),
		);
	});

	describe("the sha256 option", () => {
		const body = "the exact bytes";
		const digest = createHash("sha256").update(body).digest("hex");
		const wrong = "0".repeat(64);

		it.live("download: a matching digest, in either case, answers the file", () =>
			withRoot(
				() =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						const file = yield* installer.download("https://example.test/f", { sha256: digest });
						assert.strictEqual(readFileSync(file, "utf8"), body);
						const upper = yield* installer.download("https://example.test/f", { sha256: digest.toUpperCase() });
						assert.strictEqual(readFileSync(upper, "utf8"), body);
					}),
				{ fetch: async () => new Response(body, { status: 200 }) },
			),
		);

		it.live("download: a mismatch fails integrityMismatch with both digests, once, and removes the file", () => {
			const root = scratch();
			const counting = countingFetch(() => new Response(body, { status: 200 }));
			const temps: Array<string> = [];
			const recording = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
				...fs,
				makeTempDirectory: (options) =>
					Effect.tap(fs.makeTempDirectory(options), (directory) => Effect.sync(() => temps.push(directory))),
			});
			return Effect.gen(function* () {
				const error = yield* Effect.flip(
					Effect.flatMap(ToolInstaller, (installer) => installer.download("https://example.test/f", { sha256: wrong })),
				);
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "integrityMismatch");
				assert.strictEqual(error.expected, wrong);
				assert.strictEqual(error.actual, digest);
				assert.isFalse(error.retryable);
				assert.strictEqual(counting.count(), 1, "a mismatch is not retried");
				assert.lengthOf(temps, 1);
				assert.isFalse(existsSync(temps[0] ?? ""), "the mismatched bytes must not be left for anything to pick up");
			}).pipe(
				Effect.provide(liveWithFileSystem(root, recording, counting.fetch)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("download: a malformed digest is integrityUnverifiable, refused before any request", () => {
			const counting = countingFetch(() => new Response(body, { status: 200 }));
			return withRoot(
				() =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(
							(yield* ToolInstaller).download("https://example.test/f", { sha256: "sha256-abc" }),
						);
						assert.strictEqual(error.reason, "integrityUnverifiable");
						assert.strictEqual(error.expected, "sha256-abc");
						assert.isUndefined(error.actual);
						assert.include(error.message, "Could not verify");
						assert.strictEqual(counting.count(), 0);
					}),
				{ fetch: counting.fetch },
			);
		});

		it.live("download: a file that cannot be read back to hash is integrityUnverifiable, and is removed", () => {
			const root = scratch();
			const temps: Array<string> = [];
			// The download lands; streaming it back through the hash fails.
			const unreadable = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
				...fs,
				makeTempDirectory: (options) =>
					Effect.tap(fs.makeTempDirectory(options), (directory) => Effect.sync(() => temps.push(directory))),
				stream: (path, options) =>
					path.endsWith("download")
						? Stream.fail(
								PlatformError.systemError({
									_tag: "PermissionDenied",
									module: "FileSystem",
									method: "stream",
									pathOrDescriptor: path,
								}),
							)
						: fs.stream(path, options),
			});
			return Effect.gen(function* () {
				const error = yield* Effect.flip(
					Effect.flatMap(ToolInstaller, (installer) =>
						installer.download("https://example.test/f", { sha256: digest }),
					),
				);
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "integrityUnverifiable");
				assert.strictEqual(error.expected, digest);
				assert.isUndefined(error.actual);
				assert.isFalse(error.retryable);
				assert.lengthOf(temps, 1);
				assert.isFalse(existsSync(temps[0] ?? ""), "an unhashed download must not be left behind");
			}).pipe(
				Effect.provide(liveWithFileSystem(root, unreadable, async () => new Response(body, { status: 200 }))),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("provisionFile: a mismatch caches nothing; a match caches the binary", () =>
			withRoot(
				() =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						const options = { tool: "biome", version: "2.3.4", url: "https://example.test/biome", binary: "biome" };
						const error = yield* Effect.flip(installer.provisionFile({ ...options, sha256: wrong }));
						assert.strictEqual(error.reason, "integrityMismatch");
						assert.include(error.message, "SHA-256 mismatch");
						assert.isTrue(Option.isNone(yield* installer.find("biome", "2.3.4")), "nothing cached on a mismatch");
						const provisioned = yield* installer.provisionFile({ ...options, sha256: digest });
						assert.strictEqual(readFileSync(join(provisioned.binDir, "biome"), "utf8"), body);
					}),
				{ fetch: async () => new Response(body, { status: 200 }) },
			),
		);

		it.live("provisionArchive: a mismatch caches nothing and extracts nothing", () => {
			const root = scratch();
			const staging = join(root, "payload");
			mkdirSync(join(staging, "w"), { recursive: true });
			writeFileSync(join(staging, "w", "tool"), "tool");
			execFileSync("tar", ["czf", join(root, "a.tgz"), "-C", staging, "w"]);
			const bytes = new Uint8Array(readFileSync(join(root, "a.tgz")));
			const archiveDigest = createHash("sha256").update(bytes).digest("hex");
			const spawner = countingSpawner({ exitCode: 0, output: "" });
			return Effect.gen(function* () {
				const options = {
					tool: "tool",
					version: "1.0.0",
					url: "https://example.test/a.tgz",
					format: "tar",
					subdirectory: "w",
					binary: "tool",
				} as const;
				const installer = yield* ToolInstaller;
				const error = yield* Effect.flip(installer.provisionArchive({ ...options, sha256: wrong }));
				assert.strictEqual(error.reason, "integrityMismatch");
				assert.strictEqual(error.actual, archiveDigest);
				assert.strictEqual(spawner.count(), 0, "a mismatched archive must never reach the extractor");
				assert.isTrue(Option.isNone(yield* installer.find("tool", "1.0.0")));
				assert.deepStrictEqual(
					readdirSync(root).filter((entry) => entry.startsWith(".staging-")),
					[],
				);
			}).pipe(
				Effect.provide(
					ToolInstaller.layer.pipe(
						Layer.provide(
							Layer.mergeAll(
								ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root }),
								NodeServices.layer,
								FetchHttpClient.layer.pipe(
									Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(async () => new Response(bytes, { status: 200 }))),
								),
								spawner.layer,
							),
						),
					),
				),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});

		it.live("provisionArchive: a matching digest installs", () => {
			const root = scratch();
			const staging = join(root, "payload");
			mkdirSync(join(staging, "w"), { recursive: true });
			writeFileSync(join(staging, "w", "tool"), "tool");
			execFileSync("tar", ["czf", join(root, "a.tgz"), "-C", staging, "w"]);
			const bytes = new Uint8Array(readFileSync(join(root, "a.tgz")));
			const archiveDigest = createHash("sha256").update(bytes).digest("hex");
			return Effect.gen(function* () {
				const provisioned = yield* (yield* ToolInstaller).provisionArchive({
					tool: "tool",
					version: "1.0.0",
					url: "https://example.test/a.tgz",
					format: "tar",
					subdirectory: "w",
					binary: "tool",
					sha256: archiveDigest,
				});
				assert.strictEqual(readFileSync(join(provisioned.binDir, "tool"), "utf8"), "tool");
			}).pipe(
				Effect.provide(live(root, async () => new Response(bytes, { status: 200 }))),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});
	});

	describe("symlinks in an archive or an entry", () => {
		/** A tarball of a directory built by `build`, symlinks kept as symlinks. */
		const tarballOf = (directory: string, build: (staging: string) => void): Uint8Array => {
			const staging = mkdtempSync(join(directory, "links-"));
			build(staging);
			const archive = join(directory, `links-${Math.random().toString(36).slice(2)}.tar.gz`);
			execFileSync("tar", ["czf", archive, "-C", staging, "."]);
			return new Uint8Array(readFileSync(archive));
		};
		/** A 0600 file outside the cache root: what an escaping link would chmod and publish. */
		const outsider = () => {
			const directory = mkdtempSync(join(tmpdir(), "effected-outside-"));
			const file = join(directory, "victim");
			writeFileSync(file, "not the tool");
			chmodSync(file, 0o600);
			return { directory, file };
		};
		const tool = (subdirectory: string) =>
			({
				tool: "linked",
				version: "1.0.0",
				url: "https://example.test/linked.tar.gz",
				format: "tar",
				subdirectory,
				binary: "node",
			}) as const;
		const run = <A, E>(
			outside: { readonly directory: string },
			build: (root: string) => Uint8Array,
			use: (root: string, counting: { readonly count: () => number }) => Effect.Effect<A, E, ToolInstaller>,
		) => {
			const root = scratch();
			const counting = countingFetch(() => new Response(build(root), { status: 200 }));
			return use(root, counting).pipe(
				Effect.provide(live(root, counting.fetch)),
				Effect.ensuring(
					Effect.sync(() => {
						rmSync(root, { recursive: true, force: true });
						rmSync(outside.directory, { recursive: true, force: true });
					}),
				),
			);
		};

		it.live("a binary that links out of the archive is refused, and its target is NOT chmodded", () => {
			const outside = outsider();
			return run(
				outside,
				(root) =>
					tarballOf(root, (staging) => {
						mkdirSync(join(staging, "w", "bin"), { recursive: true });
						symlinkSync(outside.file, join(staging, "w", "bin", "node"));
					}),
				() =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						const error = yield* Effect.flip(installer.provisionArchive(tool("w/bin")));
						assert.strictEqual(error.reason, "layoutUnexpected");
						assert.strictEqual(statSync(outside.file).mode & 0o777, 0o600, "the outside file must be untouched");
						assert.isTrue(Option.isNone(yield* installer.find("linked", "1.0.0")));
					}),
			);
		});

		it.live("an in-tree link is fine: a binary linking into the entry's own lib installs, link kept", () => {
			const outside = outsider();
			return run(
				outside,
				(root) =>
					tarballOf(root, (staging) => {
						mkdirSync(join(staging, "w", "bin"), { recursive: true });
						mkdirSync(join(staging, "w", "lib"), { recursive: true });
						writeFileSync(join(staging, "w", "lib", "node-real"), "the tool");
						symlinkSync("../lib/node-real", join(staging, "w", "bin", "node"));
					}),
				() =>
					Effect.gen(function* () {
						const provisioned = yield* (yield* ToolInstaller).provisionArchive(tool("w/bin"));
						assert.isTrue(lstatSync(join(provisioned.binDir, "node")).isSymbolicLink());
						assert.strictEqual(readFileSync(join(provisioned.binDir, "node"), "utf8"), "the tool");
					}),
			);
		});

		it.live("a symlinked wrapper is refused, so the entry can never be a link elsewhere", () => {
			const outside = outsider();
			mkdirSync(join(outside.directory, "bin"));
			writeFileSync(join(outside.directory, "bin", "node"), "elsewhere");
			return run(
				outside,
				(root) =>
					tarballOf(root, (staging) => {
						symlinkSync(outside.directory, join(staging, "w"));
					}),
				() =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						const error = yield* Effect.flip(installer.provisionArchive(tool("w/bin")));
						assert.strictEqual(error.reason, "layoutUnexpected");
						assert.strictEqual(error.binary, "node", "the wrapper's refusal names what was looked for too");
						assert.strictEqual(error.subdirectory, "w/bin");
						assert.isTrue(Option.isNone(yield* installer.find("linked", "1.0.0")));
						assert.isTrue(existsSync(join(outside.directory, "bin", "node")), "the link target is not consumed");
					}),
			);
		});

		it.live("a hit whose binary links out of the entry is foreign and reinstalled; an in-tree link is a hit", () => {
			const outside = outsider();
			return run(
				outside,
				(root) =>
					tarballOf(root, (staging) => {
						mkdirSync(join(staging, "w", "bin"), { recursive: true });
						writeFileSync(join(staging, "w", "bin", "node"), "fresh");
					}),
				(root, counting) =>
					Effect.gen(function* () {
						const installer = yield* ToolInstaller;
						const directory = ToolInstaller.cachePath({ root, tool: "linked", version: "1.0.0", arch: SEEDED_ARCH });
						mkdirSync(join(directory, "bin"), { recursive: true });
						symlinkSync(outside.file, join(directory, "bin", "node"));
						yield* installer.provisionArchive(tool("w/bin"));
						assert.strictEqual(counting.count(), 1, "an escaping hit must be reinstalled");
						assert.strictEqual(readFileSync(join(directory, "bin", "node"), "utf8"), "fresh");
						assert.strictEqual(statSync(outside.file).mode & 0o777, 0o600);

						// The control: an in-tree link is a hit, with no download.
						rmSync(join(directory, "bin", "node"));
						mkdirSync(join(directory, "lib"), { recursive: true });
						writeFileSync(join(directory, "lib", "real"), "in tree");
						symlinkSync("../lib/real", join(directory, "bin", "node"));
						yield* installer.provisionArchive(tool("w/bin"));
						assert.strictEqual(counting.count(), 1, "an in-tree link is a hit");
					}),
			);
		});
	});

	describe("a staging directory whose chmod fails", () => {
		it.live("is removed: cacheFailed, and no .staging-* left under the cache root", () => {
			const root = scratch();
			const failing = (fs: FileSystem.FileSystem): FileSystem.FileSystem => ({
				...fs,
				chmod: (file, mode) =>
					String(file).includes(".staging-")
						? Effect.fail(badArgument({ module: "FileSystem", method: "chmod", description: "refused" }))
						: fs.chmod(file, mode),
			});
			return Effect.gen(function* () {
				const source = join(root, "downloaded");
				writeFileSync(source, "binary");
				const error = yield* Effect.flip(
					Effect.flatMap(ToolInstaller, (installer) => installer.cacheFile(source, "tool", "tool", "1.0.0")),
				);
				assert.strictEqual(error.reason, "cacheFailed");
				assert.strictEqual(error.subject, "tool", "the staging directory is a temporary path: the tool is named");
				assert.deepStrictEqual(
					readdirSync(root).filter((entry) => entry.startsWith(".staging-")),
					[],
				);
			}).pipe(
				Effect.provide(liveWithFileSystem(root, failing, alwaysFails)),
				Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
			);
		});
	});

	describe("PackageManagerInstaller's mapping of a ToolInstallerError", () => {
		/** An npm install whose every download fails with `failure`; the ambient probe is refused. */
		const mapped = (failure: (url: string) => ToolInstallerError) =>
			Effect.gen(function* () {
				const parsed = PackageManagerPin.parseResult("npm@10.9.0");
				assert.strictEqual(parsed._tag, "Success");
				if (parsed._tag !== "Success") return yield* Effect.die("pin did not parse");
				return yield* Effect.flip(
					Effect.flatMap(PackageManagerInstaller, (installer) =>
						installer.install(parsed.success, { allowAmbient: false }),
					),
				);
			}).pipe(
				Effect.provide(
					PackageManagerInstaller.layer.pipe(
						Layer.provideMerge(Logger.layer([])),
						Layer.provide(
							Layer.mergeAll(
								ActionEnvironment.layerTest({}),
								NodeServices.layer,
								ToolInstaller.layerTest({
									find: () => Effect.succeed(Option.none()),
									download: (url) => Effect.fail(failure(url)),
								}),
							),
						),
					),
				),
			);

		it.effect("every ToolInstallerError reason maps to the same PackageManagerInstallerError reason", () =>
			Effect.gen(function* () {
				for (const reason of ToolInstallerError.fields.reason.literals) {
					const error = yield* mapped((url) => new ToolInstallerError({ reason, subject: url }));
					// `placeFailed` is `place`'s alone, which this installer never calls: it maps to the nearest reason it has.
					assert.strictEqual(error.reason, reason === "placeFailed" ? "cacheFailed" : reason);
					// The npm tarball is the manager's own artifact, so an integrity reason names it; no other reason has one.
					assert.strictEqual(
						error.artifact,
						reason === "integrityMismatch" || reason === "integrityUnverifiable" ? "package" : undefined,
					);
				}
			}),
		);

		it.effect("an integrityUnverifiable keeps its reason and carries no digest", () =>
			Effect.gen(function* () {
				const error = yield* mapped(
					(url) => new ToolInstallerError({ reason: "integrityUnverifiable", subject: url, expected: "not-hex" }),
				);
				assert.strictEqual(error.reason, "integrityUnverifiable");
				assert.isUndefined(error.expected);
				assert.isUndefined(error.actual);
				assert.include(error.message, "Could not verify");
			}),
		);

		it.effect("a measured integrityMismatch keeps both digests, so the message names the mismatch", () =>
			Effect.gen(function* () {
				const parsed = PackageManagerPin.parseResult("npm@10.9.0");
				assert.strictEqual(parsed._tag, "Success");
				if (parsed._tag !== "Success") return;
				const error = yield* Effect.flip(
					Effect.flatMap(PackageManagerInstaller, (installer) => installer.install(parsed.success)),
				);
				assert.strictEqual(error.reason, "integrityMismatch");
				assert.strictEqual(error.expected, `sha256.${"a".repeat(64)}`);
				assert.strictEqual(error.actual, `sha256.${"b".repeat(64)}`);
				assert.include(error.message, "expected");
			}).pipe(
				Effect.provide(
					PackageManagerInstaller.layer.pipe(
						Layer.provideMerge(Logger.layer([])),
						Layer.provide(
							Layer.mergeAll(
								ActionEnvironment.layerTest({}),
								NodeServices.layer,
								ToolInstaller.layerTest({
									find: () => Effect.succeed(Option.none()),
									download: (url) =>
										Effect.fail(
											new ToolInstallerError({
												reason: "integrityMismatch",
												subject: url,
												expected: "a".repeat(64),
												actual: "b".repeat(64),
											}),
										),
								}),
							),
						),
					),
				),
			),
		);
	});

	describe("test double", () => {
		it.effect("provisionArchive dies unstubbed, like every other member", () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(
					Effect.flatMap(ToolInstaller, (installer) =>
						installer.provisionArchive({ tool: "node", version: "1", url: "u", format: "tar", binary: "node" }),
					),
				);
				assert.strictEqual(exit._tag, "Failure");
			}).pipe(Effect.provide(ToolInstaller.layerTest())),
		);

		describe("the cache model", () => {
			const node = {
				tool: "node",
				version: "22.11.0",
				url: "https://example.test/node.tar.gz",
				format: "tar",
				subdirectory: "node-v22.11.0-linux-x64/bin",
				binary: "node",
			} as const;
			const recordingDownload = () => {
				const calls: Array<{ url: string; sha256: string | undefined }> = [];
				return {
					calls,
					download: (url: string, options?: { readonly sha256?: string | undefined }) =>
						Effect.sync(() => {
							calls.push({ url, sha256: options?.sha256 });
							return "/tmp/download";
						}),
				};
			};

			it.effect("a seeded entry without its binary is foreign: provisionArchive reinstalls through download", () => {
				const recorder = recordingDownload();
				const installer = ToolInstaller.makeTest(
					{ download: recorder.download },
					{ cached: [{ tool: "node", version: "22.11.0", files: [] }] },
				);
				return Effect.gen(function* () {
					// find still sees the entry: the cache holds the tool...
					assert.isTrue(Option.isSome(yield* installer.find("node", "22.11.0")));
					// ...but not its binary, so the provision reinstalls.
					const provisioned = yield* installer.provisionArchive({ ...node, sha256: "ab".repeat(32) });
					assert.deepStrictEqual(recorder.calls, [{ url: node.url, sha256: "ab".repeat(32) }]);
					const directory = installer.cachePath("node", "22.11.0");
					assert.deepStrictEqual(provisioned, {
						directory,
						binDir: `${directory}/bin`,
						binary: `${directory}/bin/node`,
						hit: false,
						verified: true,
						replaced: false,
					});
				});
			});

			it.effect("a seeded binary at the wrong path is foreign too: the rule checks binDir/binary, not any file", () => {
				const recorder = recordingDownload();
				const installer = ToolInstaller.makeTest(
					{ download: recorder.download },
					{ cached: [{ tool: "node", version: "22.11.0", files: ["node"] }] },
				);
				return Effect.gen(function* () {
					yield* installer.provisionArchive(node);
					assert.lengthOf(recorder.calls, 1);
				});
			});

			it.effect("a seeded entry holding the binary at binDir is a hit, with no download", () => {
				const recorder = recordingDownload();
				const installer = ToolInstaller.makeTest(
					{ download: recorder.download },
					{ cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"] }] },
				);
				return Effect.gen(function* () {
					const provisioned = yield* installer.provisionArchive(node);
					assert.deepStrictEqual(recorder.calls, []);
					assert.strictEqual(provisioned.binDir, `${installer.cachePath("node", "22.11.0")}/bin`);
				});
			});

			it.effect("provisionFile follows the same rule, and an unseeded tool is a miss", () => {
				const recorder = recordingDownload();
				const installer = ToolInstaller.makeTest(
					{ download: recorder.download },
					{ cached: [{ tool: "biome", version: "2.3.4", files: ["biome"] }] },
				);
				return Effect.gen(function* () {
					const options = { tool: "biome", version: "2.3.4", url: "https://example.test/biome", binary: "biome" };
					yield* installer.provisionFile(options);
					assert.deepStrictEqual(recorder.calls, []);
					assert.isTrue(Option.isNone(yield* installer.find("biome", "9.9.9")));
					yield* installer.provisionFile({ ...options, version: "9.9.9" });
					assert.lengthOf(recorder.calls, 1);
				});
			});

			it.effect("the reinstall path dies naming download when download is not stubbed", () =>
				Effect.gen(function* () {
					const installer = ToolInstaller.makeTest({}, { cached: [{ tool: "node", version: "22.11.0" }] });
					const exit = yield* Effect.exit(installer.provisionArchive(node));
					assert.strictEqual(exit._tag, "Failure");
					assert.include(String(exit._tag === "Failure" ? exit.cause : ""), "download");
				}),
			);

			it.effect("a seeded entry is found at the path the arch and root options imply", () => {
				const recorder = recordingDownload();
				const installer = ToolInstaller.makeTest(
					{ download: recorder.download },
					{ cached: [{ tool: "node", version: "22.11.0", files: ["bin/node"] }], arch: "arm64", root: "/rtc" },
				);
				return Effect.gen(function* () {
					assert.strictEqual(installer.cachePath("node", "22.11.0"), "/rtc/node/22.11.0/arm64");
					assert.deepStrictEqual(yield* installer.find("node", "22.11.0"), Option.some("/rtc/node/22.11.0/arm64"));
					const provisioned = yield* installer.provisionArchive(node);
					assert.deepStrictEqual(provisioned, {
						directory: "/rtc/node/22.11.0/arm64",
						binDir: "/rtc/node/22.11.0/arm64/bin",
						binary: "/rtc/node/22.11.0/arm64/bin/node",
						hit: true,
						verified: false,
						replaced: false,
					});
					assert.deepStrictEqual(recorder.calls, []);
				});
			});

			it.effect("an explicit override wins over the model", () =>
				Effect.gen(function* () {
					const answer = { directory: "/d", binDir: "/d/x", binary: "/d/x/node", hit: false, replaced: false };
					const installer = ToolInstaller.makeTest({ provisionArchive: () => Effect.succeed(answer) }, { cached: [] });
					// An override that leaves `verified` out answers `false`: a stub says it checked a digest only by saying so.
					assert.deepStrictEqual(yield* installer.provisionArchive(node), { ...answer, verified: false });
				}),
			);
		});

		it.effect("an unstubbed member dies rather than reporting a tool that is not there", () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(Effect.flatMap(ToolInstaller, (installer) => installer.find("node", "1")));
				assert.strictEqual(exit._tag, "Failure");
			}).pipe(Effect.provide(ToolInstaller.layerTest())),
		);

		it.effect("an override wins", () =>
			Effect.gen(function* () {
				const found = yield* Effect.flatMap(ToolInstaller, (installer) => installer.find("node", "1"));
				assert.deepStrictEqual(found, Option.some("/cached"));
			}).pipe(Effect.provide(ToolInstaller.layerTest({ find: () => Effect.succeed(Option.some("/cached")) }))),
		);

		it("cachePath is the one member with a default: the static layout over RUNNER_TOOL_CACHE or the off-runner root", () => {
			// Pure and total, so dying would only punish every test that reads it
			// through PackageManagerInstaller. The default mirrors `make`'s own
			// resolution (`internal/runner.ts`), read from the ambient environment
			// because a double has no ActionEnvironment to ask.
			const root = process.env.RUNNER_TOOL_CACHE ?? "/tmp/runner-tool-cache";
			assert.strictEqual(
				ToolInstaller.makeTest().cachePath("node", "22.11.0"),
				// The double has no environment to ask, so it keeps the host's arch.
				ToolInstaller.cachePath({ root, tool: "node", version: "22.11.0", arch: process.arch }),
			);
			assert.strictEqual(
				ToolInstaller.makeTest({ cachePath: () => "/elsewhere" }).cachePath("node", "1"),
				"/elsewhere",
			);
		});

		it("cachePath takes the arch and root options, each defaulting on its own", () => {
			const root = process.env.RUNNER_TOOL_CACHE ?? "/tmp/runner-tool-cache";
			assert.strictEqual(ToolInstaller.makeTest({}, { arch: "ia32" }).cachePath("go", "1"), `${root}/go/1/ia32`);
			assert.strictEqual(ToolInstaller.makeTest({}, { root: "/r" }).cachePath("go", "1"), `/r/go/1/${process.arch}`);
		});
	});
});
