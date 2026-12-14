// `ToolInstaller.provisionBuild`: the caller's build runs at the entry's final path, the entry is completed as
// `provisionArchive` completes one (binary check, record last), and a failed or interrupted build leaves the cache as
// it was. Also the public integrity-record helpers. The live layer runs over a memory volume with no network and no
// subprocess: nothing here downloads or extracts.

import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Sha256Hex } from "@effected/crypto";
import type { MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Data, Deferred, Effect, Exit, Fiber, FileSystem, Layer, Logger, PlatformError, Schema, Tracer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import { ActionEnvironment, ToolInstaller, ToolInstallerError } from "../src/index.js";

const ROOT = "/cache";
const ENTRY = `${ROOT}/jq/1.7.1/x64`;
const RECORD = `${ENTRY}/.effected-integrity.json`;
const DIGEST = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/** An HTTP client that answers every request, counting them: nothing here should make one. */
const serving = () => {
	let requests = 0;
	const layer = Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			Effect.sync(() => {
				requests += 1;
				return HttpClientResponse.fromWeb(request, new Response("", { status: 200 }));
			}),
		),
	);
	return { layer, requests: () => requests };
};

/** The live installer over a memory volume, and the volume's own `FileSystem` for a build to write with. */
const live = (handle: MemoryFileSystemHandle, http = serving().layer) =>
	Layer.merge(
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
		),
		handle.layer,
	);

/** A build that installs `bin/jq` under its prefix, recording each prefix it was handed. */
const installing =
	(prefixes: Array<string>, contents = "#!/bin/sh\necho jq") =>
	(prefix: string) =>
		Effect.gen(function* () {
			prefixes.push(prefix);
			const fs = yield* FileSystem.FileSystem;
			yield* fs.makeDirectory(`${prefix}/bin`, { recursive: true });
			// The prefix baked into what the build installs: the reason it must run at the final path.
			yield* fs.writeFileString(`${prefix}/bin/jq`, `${contents}\n# prefix=${prefix}`);
		});

/** Everything under the cache root but the entry's own tree: a `.staging-*` leftover would show here. */
const outsideEntry = (handle: MemoryFileSystemHandle) =>
	handle.volume.paths().filter((path) => !path.startsWith(`${ENTRY}/`));

const modeOf = (path: string) =>
	Effect.map(
		Effect.flatMap(FileSystem.FileSystem, (fs) => fs.stat(path)),
		(stat) => stat.mode & 0o777,
	);

class BuildBroke extends Data.TaggedError("BuildBroke")<{ readonly output: string }> {}

const JQ = { tool: "jq", version: "1.7.1", binDir: "bin", binary: "jq" } as const;

/** A build that writes part of a tree at its prefix, then fails with `error`. */
const halfThenFail = (error: BuildBroke) => (prefix: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		yield* fs.writeFileString(`${prefix}/partial.o`, "half");
		return yield* error;
	});

const denied = (method: string, pathOrDescriptor: string) =>
	PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor });

/** Every `.staging-*` directory directly under the cache root: where a rollback that failed leaves an old entry. */
const strandedEntries = (handle: MemoryFileSystemHandle) =>
	(handle.volume.readDirectory(ROOT) ?? [])
		.filter((name) => name.startsWith(".staging-"))
		.map((name) => `${ROOT}/${name}`);

/** The messages logged at warning, captured in place of the default logger. */
const warningLog = () => {
	const lines: Array<string> = [];
	const layer = Logger.layer([
		Logger.make(({ logLevel, message }) => {
			if (logLevel === "Warn") {
				lines.push((Array.isArray(message) ? message : [message]).map(String).join(" "));
			}
		}),
	]);
	return { layer, lines };
};

/**
 * POSIX's rule, which memfs does not enforce on its own: nothing under a directory its owner cannot write can be
 * unlinked, so a recursive `remove` of a tree holding one fails.
 */
const refusingReadOnly = (base: FileSystem.FileSystem) => {
	const writable = (target: string): Effect.Effect<boolean, PlatformError.PlatformError> =>
		Effect.flatMap(base.lstat(target), (info) =>
			info.type !== "Directory"
				? Effect.succeed(true)
				: (info.mode & 0o200) === 0
					? Effect.succeed(false)
					: Effect.flatMap(base.readDirectory(target), (names) =>
							Effect.map(
								Effect.forEach(names, (name) => writable(`${target}/${name}`)),
								(all) => all.every(Boolean),
							),
						),
		);
	return {
		remove: (
			target: string,
			options?: { readonly recursive?: boolean | undefined; readonly force?: boolean | undefined },
		) =>
			Effect.flatMap(
				Effect.orElseSucceed(writable(target), () => true),
				(ok) => (ok ? base.remove(target, options) : Effect.fail(denied("remove", target))),
			),
	};
};

describe("ToolInstaller.provisionBuild (live)", () => {
	it.effect("builds at the entry's final path, checks the binary, records it last, and answers a hit after", () => {
		const handle = MemoryFileSystem.makeSync({});
		const http = serving();
		const prefixes: Array<string> = [];
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const call = { tool: "jq", version: "1.7.1", binDir: "bin", binary: "jq", build: installing(prefixes) };
			const built = yield* installer.provisionBuild(call);
			assert.deepStrictEqual(prefixes, [ENTRY], "the build ran at the cache path, not a staging directory");
			assert.strictEqual(installer.cachePath("jq", "1.7.1"), ENTRY);
			assert.deepStrictEqual(built, {
				directory: ENTRY,
				binDir: `${ENTRY}/bin`,
				binary: `${ENTRY}/bin/jq`,
				hit: false,
				verified: false,
			});
			// The baked prefix still names where the tool is: nothing was renamed after the build.
			assert.include(handle.volume.text(`${ENTRY}/bin/jq`) ?? "", `# prefix=${ENTRY}`);
			assert.deepStrictEqual(JSON.parse(handle.volume.text(RECORD) ?? "null"), {});
			assert.strictEqual(yield* modeOf(RECORD), 0o644);
			assert.strictEqual(yield* modeOf(`${ENTRY}/bin/jq`), 0o755);
			assert.strictEqual(yield* modeOf(ENTRY), 0o755);
			assert.deepStrictEqual(outsideEntry(handle), [], "no staging directory stayed behind");

			const again = yield* installer.provisionBuild(call);
			assert.isTrue(again.hit);
			assert.isFalse(again.verified);
			assert.strictEqual(again.binary, `${ENTRY}/bin/jq`);
			assert.strictEqual(prefixes.length, 1, "a hit runs no build");

			const rebuilt = yield* installer.provisionBuild({ ...call, reinstall: true });
			assert.isFalse(rebuilt.hit);
			assert.strictEqual(prefixes.length, 2, "reinstall builds over a hit");
			assert.strictEqual(http.requests(), 0);
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect(
		"an entry with the binary but no record (a foreign tree, or a build a killed process left) is built over",
		() => {
			const handle = MemoryFileSystem.makeSync({
				[`${ENTRY}/bin/jq`]: "partial",
				[`${ENTRY}/half-written.o`]: "x",
			});
			const prefixes: Array<string> = [];
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const built = yield* installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binDir: "bin",
					binary: "jq",
					build: installing(prefixes),
				});
				assert.isFalse(built.hit);
				assert.deepStrictEqual(prefixes, [ENTRY]);
				assert.isFalse(handle.volume.has(`${ENTRY}/half-written.o`), "the build ran in an empty directory");
				assert.deepStrictEqual(handle.volume.readDirectory(ROOT), ["jq"], "the old tree was deleted, not kept aside");
			}).pipe(Effect.provide(live(handle)));
		},
	);

	it.effect("the build overwrites a record it wrote itself: no build vouches for a digest", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			yield* installer.provisionBuild({
				tool: "jq",
				version: "1.7.1",
				requires: ["share/jq.txt"],
				build: (prefix) =>
					Effect.gen(function* () {
						const fs = yield* FileSystem.FileSystem;
						yield* fs.makeDirectory(`${prefix}/share`, { recursive: true });
						yield* fs.writeFileString(`${prefix}/share/jq.txt`, "doc");
						yield* fs.writeFileString(
							`${prefix}/.effected-integrity.json`,
							ToolInstaller.integrityRecord(Sha256Hex.make(DIGEST)),
						);
					}),
			});
			assert.deepStrictEqual(JSON.parse(handle.volume.text(RECORD) ?? "null"), {});
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a failed build fails with the caller's own error, removes its tree and puts the old entry back", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/bin/jq`]: "old", [`${ENTRY}/lib/x.so`]: "old lib" });
		const broke = new BuildBroke({ output: "cc: error" });
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const error = yield* Effect.flip(
				installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binDir: "bin",
					binary: "jq",
					build: (prefix) =>
						Effect.gen(function* () {
							const fs = yield* FileSystem.FileSystem;
							yield* fs.writeFileString(`${prefix}/partial.o`, "half");
							return yield* broke;
						}),
				}),
			);
			assert.strictEqual(error, broke, "the build's error reaches the caller as it failed");
			assert.strictEqual(handle.volume.text(`${ENTRY}/bin/jq`), "old");
			assert.strictEqual(handle.volume.text(`${ENTRY}/lib/x.so`), "old lib");
			assert.isFalse(handle.volume.has(`${ENTRY}/partial.o`));
			assert.deepStrictEqual(outsideEntry(handle), [], "no staging directory stayed behind");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a failed build with nothing there before leaves no entry at all", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const exit = yield* Effect.exit(
				installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binary: "jq",
					build: (prefix) =>
						Effect.flatMap(FileSystem.FileSystem, (fs) =>
							Effect.andThen(fs.writeFileString(`${prefix}/partial.o`, "half"), Effect.die("compiler crashed")),
						),
				}),
			);
			assert.isTrue(Exit.isFailure(exit), "a defect in the build ends the call");
			assert.isFalse(handle.volume.has(ENTRY));
			assert.deepStrictEqual(handle.volume.paths(), []);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("an interrupted build leaves nothing behind and puts the old entry back", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/bin/jq`]: "old" });
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const started = yield* Deferred.make<void>();
			const fiber = yield* Effect.forkChild(
				installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binDir: "bin",
					binary: "jq",
					build: (prefix) =>
						Effect.gen(function* () {
							const fs = yield* FileSystem.FileSystem;
							yield* fs.makeDirectory(`${prefix}/bin`, { recursive: true });
							yield* fs.writeFileString(`${prefix}/bin/jq`, "new, half-linked");
							yield* Deferred.succeed(started, undefined);
							return yield* Effect.never;
						}),
				}),
			);
			yield* Deferred.await(started);
			assert.strictEqual(handle.volume.text(`${ENTRY}/bin/jq`), "new, half-linked", "the build runs in place");
			const exit = yield* Fiber.interrupt(fiber).pipe(Effect.andThen(Fiber.await(fiber)));
			assert.isTrue(Exit.hasInterrupts(exit));
			assert.strictEqual(handle.volume.text(`${ENTRY}/bin/jq`), "old");
			assert.isFalse(handle.volume.has(RECORD));
			assert.deepStrictEqual(handle.volume.paths(), [`${ENTRY}/bin/jq`], "no staging directory stayed behind");
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect(
		"a partial tree that cannot be removed is logged at warning, strands the old entry, and the build's error stands",
		() => {
			const warnings = warningLog();
			const handle = MemoryFileSystem.makeSync(
				{ [`${ENTRY}/bin/jq`]: "old" },
				{ faults: { remove: (target) => (target === ENTRY ? Effect.fail(denied("remove", target)) : undefined) } },
			);
			const broke = new BuildBroke({ output: "cc: error" });
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const error = yield* Effect.flip(installer.provisionBuild({ ...JQ, build: halfThenFail(broke) }));
				assert.strictEqual(error, broke, "a failed rollback never replaces the build's own error");
				const stranded = strandedEntries(handle);
				assert.strictEqual(stranded.length, 1, "the old entry was moved aside and could not come back");
				assert.strictEqual(handle.volume.text(`${stranded[0]}/bin/jq`), "old");
				assert.isTrue(handle.volume.has(`${ENTRY}/partial.o`), "the partial tree stays at the entry's path");
				assert.isFalse(handle.volume.has(RECORD), "with no integrity record, so the next build builds over it");
				assert.strictEqual(warnings.lines.length, 1);
				assert.include(warnings.lines[0], stranded[0]);
				assert.include(warnings.lines[0], ENTRY);
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		},
	);

	it.effect("an old entry that cannot be renamed back is logged at warning, and the build's error stands", () => {
		const warnings = warningLog();
		const handle = MemoryFileSystem.makeSync(
			{ [`${ENTRY}/bin/jq`]: "old" },
			{
				faults: {
					rename: (from, to) =>
						from.startsWith(`${ROOT}/.staging-`) && to === ENTRY ? Effect.fail(denied("rename", from)) : undefined,
				},
			},
		);
		const broke = new BuildBroke({ output: "cc: error" });
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const error = yield* Effect.flip(installer.provisionBuild({ ...JQ, build: halfThenFail(broke) }));
			assert.strictEqual(error, broke, "a failed rollback never replaces the build's own error");
			assert.isFalse(handle.volume.has(ENTRY), "the partial tree was removed");
			const stranded = strandedEntries(handle);
			assert.strictEqual(stranded.length, 1);
			assert.strictEqual(handle.volume.text(`${stranded[0]}/bin/jq`), "old");
			assert.strictEqual(warnings.lines.length, 1);
			assert.include(warnings.lines[0], stranded[0]);
			assert.include(warnings.lines[0], ENTRY);
		}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
	});

	it.effect("with nothing there before, a partial tree that cannot be removed is logged naming the entry", () => {
		const warnings = warningLog();
		const handle = MemoryFileSystem.makeSync(
			{},
			{ faults: { remove: (target) => (target === ENTRY ? Effect.fail(denied("remove", target)) : undefined) } },
		);
		const broke = new BuildBroke({ output: "cc: error" });
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const error = yield* Effect.flip(installer.provisionBuild({ ...JQ, build: halfThenFail(broke) }));
			assert.strictEqual(error, broke);
			assert.deepStrictEqual(strandedEntries(handle), []);
			assert.strictEqual(warnings.lines.length, 1);
			assert.include(warnings.lines[0], ENTRY);
		}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
	});

	it.effect("a failed build that left read-only directories is still removed, and the old entry comes back", () => {
		const warnings = warningLog();
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/bin/jq`]: "old" }, { faults: refusingReadOnly });
		const broke = new BuildBroke({ output: "go: error" });
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const error = yield* Effect.flip(
				installer.provisionBuild({
					...JQ,
					build: (prefix) =>
						Effect.gen(function* () {
							const fs = yield* FileSystem.FileSystem;
							// Go's module cache: every directory 0555, so nothing in it can be unlinked as it stands.
							yield* fs.makeDirectory(`${prefix}/pkg/mod/golang.org/x`, { recursive: true });
							yield* fs.writeFileString(`${prefix}/pkg/mod/golang.org/x/go.mod`, "module x");
							for (const directory of ["pkg/mod/golang.org/x", "pkg/mod/golang.org", "pkg/mod"]) {
								yield* fs.chmod(`${prefix}/${directory}`, 0o555);
							}
							return yield* broke;
						}),
				}),
			);
			assert.strictEqual(error, broke);
			assert.strictEqual(handle.volume.text(`${ENTRY}/bin/jq`), "old");
			assert.isFalse(handle.volume.has(`${ENTRY}/pkg`));
			assert.deepStrictEqual(outsideEntry(handle), [], "no staging directory stayed behind");
			assert.deepStrictEqual(warnings.lines, []);
		}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
	});

	it.effect("an old entry with read-only directories is deleted once a build replaces it", () => {
		const warnings = warningLog();
		const handle = MemoryFileSystem.makeSync(
			{
				[`${ENTRY}/bin/jq`]: "old",
				[`${ENTRY}/pkg/mod/go.mod`]: "module x",
				[`${ENTRY}/pkg/mod`]: MemoryFileSystem.directory({ mode: 0o555 }),
			},
			{ faults: refusingReadOnly },
		);
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const built = yield* installer.provisionBuild({ ...JQ, build: installing([]) });
			assert.isFalse(built.hit);
			assert.deepStrictEqual(outsideEntry(handle), [], "the old entry was deleted, not stranded");
			assert.deepStrictEqual(warnings.lines, []);
		}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
	});

	it.effect("an old entry that cannot be deleted after a build replaced it is logged at warning", () => {
		const warnings = warningLog();
		const handle = MemoryFileSystem.makeSync(
			{ [`${ENTRY}/bin/jq`]: "old" },
			{
				faults: {
					remove: (target) =>
						target.startsWith(`${ROOT}/.staging-`) && handle.volume.has(`${target}/bin/jq`)
							? Effect.fail(denied("remove", target))
							: undefined,
				},
			},
		);
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const built = yield* installer.provisionBuild({ ...JQ, build: installing([]) });
			assert.isFalse(built.hit, "the build still succeeds");
			const stranded = strandedEntries(handle);
			assert.strictEqual(stranded.length, 1);
			assert.strictEqual(warnings.lines.length, 1);
			assert.include(warnings.lines[0], stranded[0]);
		}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
	});

	it.effect("a build that leaves no binary fails layoutUnexpected naming the tool, and caches nothing", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const error = yield* Effect.flip(
				installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binDir: "bin",
					binary: "jq",
					build: (prefix) =>
						Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${prefix}/jq`, "wrong place")),
				}),
			);
			assert.instanceOf(error, ToolInstallerError);
			assert.strictEqual(error.reason, "layoutUnexpected");
			assert.strictEqual(error.subject, "jq");
			assert.strictEqual(error.binary, "jq");
			assert.strictEqual(error.subdirectory, "bin");
			assert.deepStrictEqual(handle.volume.paths(), []);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a binary linking out of the entry is refused, and its target is never chmodded", () => {
		const handle = MemoryFileSystem.makeSync({ "/elsewhere/jq": "foreign" });
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const fs = yield* FileSystem.FileSystem;
			yield* fs.chmod("/elsewhere/jq", 0o600);
			const error = yield* Effect.flip(
				installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binary: "jq",
					build: (prefix) => fs.symlink("/elsewhere/jq", `${prefix}/jq`),
				}),
			);
			assert.instanceOf(error, ToolInstallerError);
			assert.strictEqual(error.reason, "layoutUnexpected");
			assert.strictEqual(yield* modeOf("/elsewhere/jq"), 0o600);
			assert.isFalse(handle.volume.has(ENTRY));
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect(
		"a missing required file fails layoutUnexpected naming it, and the requires-only call answers no binary",
		() => {
			const handle = MemoryFileSystem.makeSync({});
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const write = (prefix: string) =>
					Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${prefix}/load.bash`, "# lib"));
				const error = yield* Effect.flip(
					installer.provisionBuild({
						tool: "jq",
						version: "1.7.1",
						requires: ["load.bash", "./other.bash"],
						build: write,
					}),
				);
				assert.instanceOf(error, ToolInstallerError);
				assert.strictEqual(error.reason, "layoutUnexpected");
				assert.strictEqual(error.required, "./other.bash");
				assert.isFalse(handle.volume.has(ENTRY));

				const built = yield* installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					requires: ["load.bash"],
					build: write,
				});
				assert.isUndefined(built.binary);
				assert.strictEqual(built.binDir, ENTRY);
			}).pipe(Effect.provide(live(handle)));
		},
	);

	it.effect("a path outside the entry, or a call naming nothing to check, fails before any build", () => {
		const handle = MemoryFileSystem.makeSync({});
		const prefixes: Array<string> = [];
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			// A build that cannot fail, so every failure here is the installer's own.
			const build = (prefix: string) => Effect.sync(() => void prefixes.push(prefix));
			const outside = yield* Effect.flip(
				installer.provisionBuild({ tool: "jq", version: "1.7.1", binDir: "../bin", binary: "jq", build }),
			);
			assert.strictEqual(outside.reason, "layoutUnexpected");
			assert.strictEqual(outside.subdirectory, "../bin");
			const record = yield* Effect.flip(
				installer.provisionBuild({ tool: "jq", version: "1.7.1", binary: ".effected-integrity.json", build }),
			);
			assert.strictEqual(record.reason, "layoutUnexpected");
			const required = yield* Effect.flip(
				installer.provisionBuild({ tool: "jq", version: "1.7.1", requires: ["/etc/passwd"], build }),
			);
			assert.strictEqual(required.required, "/etc/passwd");
			// From JavaScript only: the overloads refuse a call naming neither.
			const untyped: (options: object) => Effect.Effect<unknown, ToolInstallerError> =
				installer.provisionBuild as never;
			const nothing = yield* Effect.flip(untyped({ tool: "jq", version: "1.7.1", build }));
			assert.strictEqual(nothing.reason, "layoutUnexpected");
			assert.deepStrictEqual(prefixes, []);
			assert.deepStrictEqual(handle.volume.paths(), []);
		}).pipe(Effect.provide(live(handle)));
	});

	it.effect("a digest-carrying provisionFile never counts a built entry, whose record holds no digest", () => {
		const handle = MemoryFileSystem.makeSync({});
		const http = serving();
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			yield* installer.provisionBuild({
				tool: "jq",
				version: "1.7.1",
				binary: "jq",
				build: (prefix) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${prefix}/jq`, "built")),
			});
			const exit = yield* Effect.exit(
				installer.provisionFile({
					tool: "jq",
					version: "1.7.1",
					url: "https://d.test/jq",
					binary: "jq",
					sha256: "a".repeat(64),
				}),
			);
			// Not a hit: it downloaded (and the empty body then fails its digest).
			assert.isTrue(Exit.isFailure(exit));
			assert.strictEqual(http.requests(), 1);
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("the span ends with a stand-in for the build's error, and the caller still gets the real one", () => {
		const handle = MemoryFileSystem.makeSync({});
		const spans: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				spans.push(span);
				return span;
			},
		});
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const error = yield* Effect.flip(
				installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binary: "jq",
					build: () => Effect.fail(new BuildBroke({ output: "SECRET-COMPILER-OUTPUT" })),
				}),
			);
			assert.strictEqual(error._tag, "BuildBroke");
			const span = spans.find((candidate) => candidate.name === "effected.github_actions.ToolInstaller.provisionBuild");
			assert.isDefined(span);
			assert.strictEqual(span?.status._tag, "Ended");
			if (span?.status._tag === "Ended") {
				assert.isTrue(Exit.isFailure(span.status.exit), "the span still ends failed");
				assert.notInclude(inspect(span.status.exit, { depth: null, showHidden: true }), "SECRET-COMPILER-OUTPUT");
			}
		}).pipe(Effect.withTracer(tracer), Effect.provide(live(handle)));
	});
});

describe("ToolInstaller.provisionBuild (doubles)", () => {
	it.effect("dies unstubbed, like every other member", () =>
		Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const exit = yield* Effect.exit(
				installer.provisionBuild({ tool: "jq", version: "1", binary: "jq", build: () => Effect.void }),
			);
			assert.isTrue(Exit.isFailure(exit) && !Exit.hasInterrupts(exit));
		}).pipe(Effect.provide(ToolInstaller.layerTest())),
	);

	it.effect("the cache model: a built or digest-recorded entry is a hit, one with no record is built over", () => {
		const prefixes: Array<string> = [];
		const build = (prefix: string) => Effect.sync(() => void prefixes.push(prefix));
		return Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const built = yield* installer.provisionBuild({ tool: "built", version: "1", binary: "b", build });
			assert.isTrue(built.hit);
			const recorded = yield* installer.provisionBuild({ tool: "verified", version: "1", binary: "v", build });
			assert.isTrue(recorded.hit, "an archive install's record counts too");
			assert.deepStrictEqual(prefixes, []);

			const bare = yield* installer.provisionBuild({ tool: "bare", version: "1", binDir: "bin", binary: "x", build });
			assert.isFalse(bare.hit);
			assert.isFalse(bare.verified);
			assert.deepStrictEqual(prefixes, ["/cache/bare/1/x64"]);
			assert.strictEqual(bare.binary, "/cache/bare/1/x64/bin/x");
			assert.isTrue(
				(yield* installer.provisionBuild({ tool: "bare", version: "1", binDir: "bin", binary: "x", build })).hit,
			);
			assert.strictEqual(prefixes.length, 1);
		}).pipe(
			Effect.provide(
				ToolInstaller.layerTest(
					{},
					{
						root: "/cache",
						arch: "x64",
						cached: [
							{ tool: "built", version: "1", files: ["b"], built: true },
							{ tool: "verified", version: "1", files: ["v"], sha256: DIGEST },
							{ tool: "bare", version: "1", files: ["bin/x"] },
						],
					},
				),
			),
		);
	});

	it.effect(
		"the cache model: a declared install that lacks the binary fails layoutUnexpected and keeps the old entry",
		() =>
			Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const call = { tool: "jq", version: "1", binary: "jq", build: () => Effect.void };
				const error = yield* Effect.flip(installer.provisionBuild(call));
				assert.strictEqual(error.reason, "layoutUnexpected");
				assert.strictEqual(error.subject, "jq");
				// The model still holds the seeded entry, which still is no hit.
				assert.isTrue((yield* installer.find("jq", "1"))._tag === "Some");
			}).pipe(
				Effect.provide(
					ToolInstaller.layerTest(
						{},
						{
							cached: [{ tool: "jq", version: "1", files: ["jq"] }],
							installs: [{ tool: "jq", version: "1", files: ["other"] }],
						},
					),
				),
			),
	);

	it.effect(
		"layerTestOnDisk keeps what the build wrote, adds the record, and a failed build puts the old entry back",
		() => {
			const handle = MemoryFileSystem.makeSync({});
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const fs = yield* FileSystem.FileSystem;
				const failed = yield* Effect.flip(
					installer.provisionBuild({
						tool: "jq",
						version: "1.7.1",
						binary: "jq",
						reinstall: true,
						build: (prefix) => Effect.andThen(fs.writeFileString(`${prefix}/partial`, "x"), Effect.fail("broke")),
					}),
				);
				assert.strictEqual(failed, "broke");
				assert.strictEqual(handle.volume.text(`${ENTRY}/jq`), "seeded");
				assert.isFalse(handle.volume.has(`${ENTRY}/partial`));

				yield* installer.provisionBuild({
					tool: "jq",
					version: "1.7.1",
					binary: "jq",
					reinstall: true,
					build: (prefix) => fs.writeFileString(`${prefix}/jq`, "built"),
				});
				assert.strictEqual(handle.volume.text(`${ENTRY}/jq`), "built", "the double keeps the build's own file");
				assert.deepStrictEqual(JSON.parse(handle.volume.text(RECORD) ?? "null"), {});
			}).pipe(
				Effect.provide(
					Layer.merge(
						ToolInstaller.layerTestOnDisk(
							{},
							{ root: ROOT, arch: "x64", cached: [{ tool: "jq", version: "1.7.1", files: { jq: "seeded" } }] },
						),
						handle.layer,
					).pipe(Layer.provide(handle.layer)),
				),
			);
		},
	);
});

describe("ToolInstaller's integrity record helpers", () => {
	it("integrityRecord is the installer's own text for a digest", () => {
		const text = ToolInstaller.integrityRecord(Schema.decodeUnknownSync(Sha256Hex)(DIGEST.toUpperCase()));
		assert.deepStrictEqual(JSON.parse(text), { package: `sha256.${DIGEST}` });
	});

	it.effect("writeIntegrityRecord seeds a record a digest-carrying provisionFile counts as a hit, at mode 0644", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/jq`]: "seeded" });
		const http = serving();
		return Effect.gen(function* () {
			yield* ToolInstaller.writeIntegrityRecord(ENTRY, DIGEST.toUpperCase());
			assert.strictEqual(handle.volume.text(RECORD), ToolInstaller.integrityRecord(Sha256Hex.make(DIGEST)));
			assert.strictEqual(yield* modeOf(RECORD), 0o644);
			const installer = yield* ToolInstaller;
			const hit = yield* installer.provisionFile({
				tool: "jq",
				version: "1.7.1",
				url: "https://d.test/jq",
				binary: "jq",
				sha256: DIGEST,
			});
			assert.isTrue(hit.hit);
			assert.isTrue(hit.verified);
			assert.strictEqual(http.requests(), 0);
		}).pipe(Effect.provide(live(handle, http.layer)));
	});

	it.effect("writeIntegrityRecord refuses a malformed digest, writing nothing, and names an unwritable record", () => {
		const handle = MemoryFileSystem.makeSync({ [`${ENTRY}/jq`]: "seeded" });
		return Effect.gen(function* () {
			const malformed = yield* Effect.flip(ToolInstaller.writeIntegrityRecord(ENTRY, "sha256:abc"));
			assert.strictEqual(malformed.reason, "integrityUnverifiable");
			assert.strictEqual(malformed.expected, "sha256:abc");
			assert.isFalse(handle.volume.has(RECORD));
			const missing = yield* Effect.flip(ToolInstaller.writeIntegrityRecord("/nowhere", DIGEST));
			assert.strictEqual(missing.reason, "cacheFailed");
			assert.strictEqual(missing.subject, "/nowhere/.effected-integrity.json");
		}).pipe(Effect.provide(handle.layer));
	});
});
