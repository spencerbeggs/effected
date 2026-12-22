import {
	chmodSync,
	linkSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeedEntry } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { SpanCapture } from "@effected/testing";
import { Effect, FileSystem, Layer, Option, PlatformError } from "effect";
import type { ExecutableSearch } from "../src/ExecutableLookup.js";
import { ExecutableLookup } from "../src/ExecutableLookup.js";

const exe = MemoryFileSystem.file("#!", { mode: 0o755 });
const link = MemoryFileSystem.symlink;

/** The parts of an answer a test compares, as plain values. */
const plain = (search: ExecutableSearch) => ({
	found: Option.getOrUndefined(Option.map(search.found, ({ path }) => path)),
	refused: search.refused.map(({ path, reason }) => [path, reason]),
	skipped: search.skippedEntries,
});

type Faults = NonNullable<Parameters<typeof MemoryFileSystem.layerWithPath>[1]>["faults"];

const find = (
	seed: Readonly<Record<string, MemoryFileSystemSeedEntry>>,
	PATH: string,
	exclude: ReadonlyArray<string> = [],
	faults: Faults = {},
) =>
	ExecutableLookup.find("node", { env: { PATH }, exclude }).pipe(
		Effect.map(plain),
		Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults })),
	);

const denied = (method: string, path: string) =>
	Effect.fail(
		PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor: path }),
	);

describe("ExecutableLookup.find", () => {
	it.effect("answers the first executable in PATH order, with its real path", () =>
		Effect.gen(function* () {
			const search = yield* ExecutableLookup.find("node", { env: { PATH: "/none:/a:/b" } });
			const found = Option.getOrThrow(search.found);
			assert.strictEqual(found.path, "/a/node");
			assert.strictEqual(found.realPath, "/store/node");
			assert.deepStrictEqual(search.refused, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({ "/store/node": exe, "/a/node": link("/store/node"), "/b/node": exe }),
			),
		),
	);

	it.effect("skips entries that are not absolute, unread, and counts them", () =>
		Effect.gen(function* () {
			const answer = yield* find({ "/node": exe, "/bin/node": exe, "/ok/node": exe }, ":.:bin:./x:/ok");
			assert.deepStrictEqual(answer, { found: "/ok/node", refused: [], skipped: 4 });
		}),
	);

	it.effect("finds nothing for an unset or empty PATH, and never reads another casing off Windows", () =>
		Effect.gen(function* () {
			for (const env of [{}, { PATH: undefined }, { PATH: "" }, { Path: "/a" }, Object.create({ PATH: "/a" })]) {
				assert.deepStrictEqual(plain(yield* ExecutableLookup.find("node", { env })), {
					found: undefined,
					refused: [],
					skipped: 0,
				});
			}
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/a/node": exe }))),
	);

	it.effect("refuses a directory and a non-executable file, and goes on", () =>
		Effect.gen(function* () {
			const seed = { "/a/node/x": "", "/b/node": MemoryFileSystem.file("x", { mode: 0o644 }), "/c/node": exe };
			assert.deepStrictEqual(yield* find(seed, "/a:/b:/c:/a"), {
				found: "/c/node",
				refused: [
					["/a/node", "notAFile"],
					["/b/node", "notExecutable"],
				],
				skipped: 0,
			});
		}),
	);

	it.effect("reports an entry named twice once", () =>
		Effect.gen(function* () {
			const seed = { "/b/node": MemoryFileSystem.file("x", { mode: 0o644 }) };
			assert.deepStrictEqual((yield* find(seed, "/b:/b")).refused, [["/b/node", "notExecutable"]]);
		}),
	);

	describe("excluded directories", () => {
		it.effect("judges the path as spelled, the file's real path and the directory's real path", () =>
			Effect.gen(function* () {
				const seed = {
					"/repo/bin/node": exe,
					"/opt/node": exe,
					// Spelled inside, really outside.
					"/repo/out/node": link("/opt/node"),
					// Spelled outside, really inside.
					"/file/node": link("/repo/bin/node"),
					// The directory is really inside, the file is not.
					"/dir": link("/repo/out"),
					// Not inside: only the spelling starts alike.
					"/repo-two/node": exe,
				};
				assert.deepStrictEqual(yield* find(seed, "/repo/bin:/repo/out:/file:/dir:/repo-two", ["/repo"]), {
					found: "/repo-two/node",
					refused: [
						["/repo/bin/node", "excluded"],
						["/repo/out/node", "excluded"],
						["/file/node", "excluded"],
						["/dir/node", "excluded"],
					],
					skipped: 0,
				});
			}),
		);

		it.effect("resolves the excluded directory too, and passes over one that does not exist", () =>
			Effect.gen(function* () {
				const seed = { "/real/bin/node": exe, "/ws": link("/real"), "/ok/node": exe };
				const answer = yield* find(seed, "/real/bin:/ok", ["/ws", "/absent"]);
				assert.deepStrictEqual(answer.refused, [["/real/bin/node", "excluded"]]);
				assert.strictEqual(answer.found, "/ok/node");
			}),
		);

		it.effect("judges by spelling alone where the filesystem reports no file identity", () =>
			Effect.gen(function* () {
				const PATH = "/repo/away:/repo/..x:/opt";
				const search = yield* ExecutableLookup.find("node", { env: { PATH }, exclude: ["/repo"] });
				assert.deepStrictEqual(plain(search), {
					found: "/opt/node",
					refused: [
						["/repo/away/node", "excluded"],
						["/repo/..x/node", "excluded"],
					],
					skipped: 0,
				});
			}).pipe(
				Effect.updateService(FileSystem.FileSystem, (fs) => ({
					...fs,
					stat: (path: string) => Effect.map(fs.stat(path), (info) => ({ ...info, ino: Option.none() })),
				})),
				Effect.provide(
					MemoryFileSystem.layerWithPath({ "/opt/node": exe, "/repo/away": link("/opt"), "/repo/..x/node": exe }),
				),
			),
		);

		it.effect("a failed read is never outside: the match is refused and the search goes on", () =>
			Effect.gen(function* () {
				const seed = { "/a/node": exe, "/b/node": exe, "/repo/x": "" };
				const failing = (method: "stat" | "realPath", at: string): Faults => ({
					[method]: (path: string) => (path === at ? denied(method, path) : undefined),
				});
				for (const faults of [failing("stat", "/a/node"), failing("realPath", "/a/node"), failing("realPath", "/a")]) {
					assert.deepStrictEqual(yield* find(seed, "/a:/b", ["/repo"], faults), {
						found: "/b/node",
						refused: [["/a/node", "unreadable"]],
						skipped: 0,
					});
				}
				for (const faults of [failing("stat", "/repo"), failing("realPath", "/repo")]) {
					assert.deepStrictEqual(yield* find(seed, "/a:/b", ["/repo"], faults), {
						found: undefined,
						refused: [
							["/a/node", "excludeUnreadable"],
							["/b/node", "excludeUnreadable"],
						],
						skipped: 0,
					});
				}
			}),
		);
	});

	it.effect("refuses a name that is not a bare name, and a relative exclude, without quoting either", () =>
		Effect.gen(function* () {
			const cases = [
				["", "emptyName"],
				["-rf", "flagName"],
				["../node", "pathName"],
				["..", "pathName"],
				[`a${String.fromCodePoint(0)}`, "pathName"],
			] as const;
			for (const [name, reason] of cases) {
				const error = yield* Effect.flip(ExecutableLookup.find(name, { env: { PATH: "/a" } }));
				assert.strictEqual(error.reason, reason);
			}
			const error = yield* Effect.flip(ExecutableLookup.find("node", { env: {}, exclude: ["/ok", "secret-dir"] }));
			assert.strictEqual(error.reason, "relativeExclude");
			assert.notInclude(error.message, "secret-dir");
		}).pipe(Effect.provide(MemoryFileSystem.layerDying), Effect.provide(NodePath.layerPosix)),
	);

	it.effect("its span names the executable and no location", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(find({ "/a/node": exe }, "/a", ["/repo"]));
			assert.deepStrictEqual(
				spans.map(({ name, attributes }) => [name, [...attributes]]),
				[["effected.commands.ExecutableLookup.find", [["effected.commands.tool_name", "node"]]]],
			);
		}),
	);
});

describe("ExecutableLookup.find on Windows", () => {
	/** The memory volume under `/C:/…`, read and answered in win32 spellings, as a Windows `FileSystem` is. */
	const win32 = (seed: Readonly<Record<string, MemoryFileSystemSeedEntry>>) => {
		const inner = (path: string) => `/${path.replaceAll("\\", "/")}`;
		const outer = (path: string) => (path === "/C:" ? "C:\\" : path.slice(1).replaceAll("/", "\\"));
		const files = Layer.effect(
			FileSystem.FileSystem,
			Effect.map(FileSystem.FileSystem, (fs) => ({
				...fs,
				stat: (path: string) => fs.stat(inner(path)),
				realPath: (path: string) => Effect.map(fs.realPath(inner(path)), outer),
			})),
		).pipe(Layer.provide(MemoryFileSystem.layerWith(seed)));
		return Layer.merge(files, NodePath.layerWin32);
	};
	const seed = {
		"/C:/tools/node.exe": "", // no execute bit: Windows has none
		"/C:/a;b/node.exe": "",
		"/C:/shim/node.cmd": "",
		"/C:/shim/node": "",
		"/C:/repo/bin/node.exe": "",
		"/C:/tools/more.com": "",
	};
	const run = (env: Record<string, string | undefined>, name = "node", exclude: ReadonlyArray<string> = []) =>
		ExecutableLookup.find(name, { env, exclude }).pipe(Effect.map(plain), Effect.provide(win32(seed)));

	it.effect("reads Path in any casing, the first in sort order when there are two", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* run({ Path: "C:\\tools" })).found, "C:\\tools\\node.exe");
			assert.isUndefined((yield* run({ Path: "C:\\tools", PATH: "C:\\none" })).found);
			assert.strictEqual((yield* run({ Path: "C:\\tools", PATH: undefined })).found, "C:\\tools\\node.exe");
		}),
	);

	it.effect("looks for .exe only: a .cmd shim and an extensionless file are not answered", () =>
		Effect.gen(function* () {
			const env = { Path: "C:\\shim;C:\\tools", PATHEXT: ".CMD;.EXE" };
			assert.deepStrictEqual(yield* run(env), { found: "C:\\tools\\node.exe", refused: [], skipped: 0 });
			assert.strictEqual((yield* run(env, "node.exe")).found, "C:\\tools\\node.exe");
			assert.strictEqual((yield* run(env, "more.com")).found, "C:\\tools\\more.com");
			assert.isUndefined((yield* run(env, "node.cmd")).found);
		}),
	);

	it.effect("unquotes entries, and skips one the current directory or drive completes", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* run({ Path: '\\tools;C:tools;/tools;.;;"C:\\a;b"' }), {
				found: "C:\\a;b\\node.exe",
				refused: [],
				skipped: 5,
			});
		}),
	);

	it.effect("excludes without regard to letter case, and refuses a drive-relative name or exclude", () =>
		Effect.gen(function* () {
			const answer = yield* run({ Path: "C:\\repo\\bin;C:\\tools" }, "node", ["c:\\REPO"]);
			assert.deepStrictEqual(answer.refused, [["C:\\repo\\bin\\node.exe", "excluded"]]);
			assert.strictEqual(answer.found, "C:\\tools\\node.exe");
			for (const name of ["C:node", "a\\node", "a/node"]) {
				assert.strictEqual((yield* Effect.flip(run({}, name))).reason, "pathName");
			}
			assert.strictEqual((yield* Effect.flip(run({}, "node", ["\\repo"]))).reason, "relativeExclude");
		}),
	);
});

describe.skipIf(process.platform === "win32")("ExecutableLookup.find on the real disk", () => {
	const scratch = Effect.acquireRelease(
		Effect.sync(() => realpathSync(mkdtempSync(join(tmpdir(), "exelookup-")))),
		(root) => Effect.sync(() => rmSync(root, { recursive: true, force: true })),
	);
	const write = (path: string, mode: number) => {
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, "#!/bin/sh\n");
		chmodSync(path, mode);
		return dirname(path);
	};

	it.effect("reads links and execute bits as the operating system reports them", () =>
		Effect.gen(function* () {
			const root = yield* scratch;
			const plainFile = write(join(root, "plain/tool"), 0o644);
			const inside = write(join(root, "repo/bin/tool"), 0o755);
			const outside = write(join(root, "opt/tool"), 0o755);
			mkdirSync(join(root, "links"));
			symlinkSync(join(inside, "tool"), join(root, "links/tool"));
			symlinkSync(outside, join(root, "current"));
			const PATH = [plainFile, inside, join(root, "links"), join(root, "current")].join(":");
			const search = yield* ExecutableLookup.find("tool", { env: { PATH }, exclude: [join(root, "repo")] });
			assert.deepStrictEqual(
				search.refused.map(({ reason }) => reason),
				["notExecutable", "excluded", "excluded"],
			);
			const found = Option.getOrThrow(search.found);
			assert.strictEqual(found.path, join(root, "current/tool"));
			assert.strictEqual(found.realPath, join(outside, "tool"));
		}).pipe(Effect.provide(NodeServices.layer)),
	);

	it.effect("knows an excluded directory by another letter case, where the disk ignores case", (context) =>
		Effect.gen(function* () {
			const root = yield* scratch;
			write(join(root, "repo/bin/tool"), 0o755);
			const respelled = join(root, "REPO/bin");
			if (statSync(respelled, { throwIfNoEntry: false }) === undefined) return context.skip();
			const search = yield* ExecutableLookup.find("tool", { env: { PATH: respelled }, exclude: [join(root, "repo")] });
			assert.deepStrictEqual(plain(search).refused, [[join(respelled, "tool"), "excluded"]]);
		}).pipe(Effect.provide(NodeServices.layer)),
	);

	it.effect("a hard link outside is another name for the same file, and is not recognised", () =>
		Effect.gen(function* () {
			const root = yield* scratch;
			write(join(root, "repo/tool"), 0o755);
			mkdirSync(join(root, "opt"));
			linkSync(join(root, "repo/tool"), join(root, "opt/tool"));
			const search = yield* ExecutableLookup.find("tool", {
				env: { PATH: join(root, "opt") },
				exclude: [join(root, "repo")],
			});
			assert.isTrue(Option.isSome(search.found));
		}).pipe(Effect.provide(NodeServices.layer)),
	);
});
