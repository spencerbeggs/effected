import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import type { MemoryFileSystemDirent } from "../src/index.js";
import { MemoryFileSystem } from "../src/index.js";
import { thrown } from "./helpers.js";

const seeded = MemoryFileSystem.makeHandle({
	"/d/f.txt": MemoryFileSystem.file("abc", { mtime: 1_000 }),
	"/d/link": MemoryFileSystem.symlink("/d/f.txt"),
	"/d/wide": MemoryFileSystem.symlink("/d/é.txt"),
	"/d/empty": MemoryFileSystem.directory(),
});

describe("volume.lstat", () => {
	it.effect("is literal: a link reports symlink, never its target", () =>
		Effect.gen(function* () {
			const { volume } = yield* seeded;
			const { ino, ...rest } = volume.lstat("/d/f.txt") ?? assert.fail("/d/f.txt is seeded");
			assert.isAbove(ino, 0);
			assert.deepStrictEqual(rest, { kind: "file", mtimeMs: 1_000, size: 3, dev: 0 });
			assert.strictEqual(volume.lstat("/d/link")?.kind, "symlink");
			assert.strictEqual(volume.lstat("/d/link")?.size, "/d/f.txt".length);
			assert.strictEqual(volume.lstat("/d/empty")?.kind, "directory");
		}),
	);

	it.effect("a symlink's size is its target's UTF-8 byte length, not its character count", () =>
		Effect.gen(function* () {
			const { volume } = yield* seeded;
			assert.strictEqual("/d/é.txt".length, 8);
			assert.strictEqual(volume.lstat("/d/wide")?.size, 9);
		}),
	);

	it.effect("the root is a directory of size 0", () =>
		Effect.gen(function* () {
			const { volume } = yield* seeded;
			const root = volume.lstat("/");
			assert.strictEqual(root?.kind, "directory");
			assert.strictEqual(root?.size, 0);
		}),
	);

	it.effect("absence is undefined", () =>
		Effect.gen(function* () {
			const { volume } = yield* seeded;
			assert.isUndefined(volume.lstat("/nope"));
		}),
	);
});

describe("MemoryFileSystem.errno", () => {
	it("builds a node-shaped error", () => {
		const e = MemoryFileSystem.errno("EACCES", "open", "/secret.ts");
		assert.instanceOf(e, Error);
		assert.strictEqual(e.code, "EACCES");
		assert.strictEqual(e.syscall, "open");
		assert.strictEqual(e.path, "/secret.ts");
		assert.strictEqual(e.message, "EACCES: permission denied, open '/secret.ts'");
	});

	it("an unmapped code keeps node's format with the description 'error'", () => {
		const e = MemoryFileSystem.errno("EXDEV", "rename", "/a");
		assert.strictEqual(e.message, "EXDEV: error, rename '/a'");
		assert.strictEqual(e.code, "EXDEV");
	});

	it("a descriptor-based syscall carries no path, like node's read EISDIR", () => {
		const e = MemoryFileSystem.errno("EISDIR", "read");
		assert.strictEqual(e.message, "EISDIR: illegal operation on a directory, read");
		assert.isFalse("path" in e);
	});
});

const tree = MemoryFileSystem.makeHandle({
	"/r/file.txt": MemoryFileSystem.file("hello", { mtime: 5_000 }),
	"/r/dir/inner.txt": "x",
	"/r/to-dir": MemoryFileSystem.symlink("/r/dir"),
	"/r/dangling": MemoryFileSystem.symlink("/r/missing"),
	"/r/loop-a": MemoryFileSystem.symlink("/r/loop-b"),
	"/r/loop-b": MemoryFileSystem.symlink("/r/loop-a"),
});

describe("sync port readLink", () => {
	it.effect("answers a link's own target text, dangling or not, through links in its parent", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				"/r/dir/rel": MemoryFileSystem.symlink("../file.txt"),
				"/r/file.txt": "hello",
				"/r/to-dir": MemoryFileSystem.symlink("/r/dir"),
				"/r/dangling": MemoryFileSystem.symlink("/r/missing"),
			});
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(sync.readLink("/r/to-dir"), "/r/dir");
			assert.strictEqual(sync.readLink("/r/dangling"), "/r/missing");
			// The final link is never followed; a link in the parent is.
			assert.strictEqual(sync.readLink("/r/to-dir/rel"), "../file.txt");
		}),
	);

	it.effect("a non-link throws EINVAL and a missing path ENOENT, from readlink, naming the caller's path", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.deepInclude(
				thrown(() => sync.readLink("/r/file.txt")),
				{
					code: "EINVAL",
					syscall: "readlink",
					path: "/r/file.txt",
				},
			);
			assert.deepInclude(
				thrown(() => sync.readLink("/r/dir")),
				{ code: "EINVAL", syscall: "readlink" },
			);
			assert.deepInclude(
				thrown(() => sync.readLink("/r/nope")),
				{
					code: "ENOENT",
					syscall: "readlink",
					path: "/r/nope",
				},
			);
			assert.deepInclude(
				thrown(() => sync.readLink("/r/file.txt/x")),
				{ code: "ENOTDIR", syscall: "readlink" },
			);
		}),
	);
});

describe("sync port stat/lstat", () => {
	it.effect("stat follows links; lstat does not", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.isTrue(sync.stat("/r/to-dir").isDirectory());
			assert.isFalse(sync.stat("/r/to-dir").isSymbolicLink());
			assert.isTrue(sync.lstat("/r/to-dir").isSymbolicLink());
			assert.isFalse(sync.lstat("/r/to-dir").isDirectory());
			assert.strictEqual(sync.stat("/r/file.txt").mtimeMs, 5_000);
			assert.strictEqual(sync.stat("/r/file.txt").size, 5);
		}),
	);

	it.effect("realPath resolves links and throws from the lstat or stat realpathSync failed in", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(sync.realPath("/r/to-dir"), "/r/dir");
			assert.strictEqual(sync.realPath("/r/to-dir/inner.txt"), "/r/dir/inner.txt");
			assert.strictEqual(sync.realPath("/r/file.txt"), "/r/file.txt");
			// A link that does not resolve fails its `stat`; a missing component its
			// `lstat`, naming the prefix examined — links before it resolved (#1328).
			assert.deepInclude(
				thrown(() => sync.realPath("/r/dangling")),
				{ code: "ENOENT", syscall: "stat", path: "/r/dangling" },
			);
			assert.strictEqual(
				(thrown(() => sync.realPath("/r/dangling")) as { message?: string }).message,
				"ENOENT: no such file or directory, stat '/r/dangling'",
			);
			assert.deepInclude(
				thrown(() => sync.realPath("/r/loop-a/x")),
				{ code: "ELOOP", syscall: "stat", path: "/r/loop-a" },
			);
			assert.deepInclude(
				thrown(() => sync.realPath("/r/nope/x")),
				{ code: "ENOENT", syscall: "lstat", path: "/r/nope" },
			);
			assert.deepInclude(
				thrown(() => sync.realPath("/r/to-dir/nope/y")),
				{ code: "ENOENT", syscall: "lstat", path: "/r/dir/nope" },
			);
			assert.deepInclude(
				thrown(() => sync.realPath("/r/file.txt/x")),
				{ code: "ENOTDIR", syscall: "lstat", path: "/r/file.txt/x" },
			);
		}),
	);

	it.effect("absence throws ENOENT with code/syscall/path", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.deepInclude(
				thrown(() => sync.stat("/r/nope")),
				{ code: "ENOENT", syscall: "stat", path: "/r/nope" },
			);
			assert.deepInclude(
				thrown(() => sync.stat("/r/dangling")),
				{ code: "ENOENT", syscall: "stat" },
			);
			assert.strictEqual(sync.lstat("/r/dangling").isSymbolicLink(), true);
		}),
	);

	it.effect("a path through a file is ENOTDIR; a cycle is ELOOP; exists stays false for both", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(thrown(() => sync.stat("/r/file.txt/child")).code, "ENOTDIR");
			assert.strictEqual(thrown(() => sync.stat("/r/loop-a")).code, "ELOOP");
			assert.isFalse(sync.exists("/r/file.txt/child"));
			assert.isFalse(sync.exists("/r/loop-a"));
		}),
	);

	it.effect("a cycle spread across nested link targets still terminates as ELOOP", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				"/c/a": MemoryFileSystem.symlink("/c/b/x"),
				"/c/b": MemoryFileSystem.symlink("/c/a"),
			});
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(thrown(() => sync.stat("/c/a")).code, "ELOOP");
		}),
	);

	it.effect("an empty link target is absent, never the link's parent (macOS stat and realpathSync)", () =>
		Effect.gen(function* () {
			const handle = yield* MemoryFileSystem.makeHandle({ "/e/f": "x" });
			yield* handle.fileSystem.symlink("", "/e/l");
			const sync = MemoryFileSystem.syncFileSystem(handle.volume);
			assert.deepInclude(
				thrown(() => sync.stat("/e/l")),
				{ code: "ENOENT", syscall: "stat" },
			);
			assert.deepInclude(
				thrown(() => sync.realPath("/e/l")),
				{ code: "ENOENT", syscall: "stat", path: "/e/l" },
			);
			assert.deepInclude(
				thrown(() => sync.readDirectory("/e/l")),
				{ code: "ENOENT", syscall: "scandir" },
			);
			assert.isFalse(sync.exists("/e/l"));
			const failure = yield* Effect.flip(handle.fileSystem.realPath("/e/l"));
			assert.strictEqual(failure.reason._tag, "NotFound");
			assert.strictEqual(yield* handle.fileSystem.readLink("/e/l"), "");
		}),
	);

	it.effect("readFile and readDirectory throw node's syscalls (open, read, scandir)", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.deepInclude(
				thrown(() => sync.readFile("/r/nope")),
				{ code: "ENOENT", syscall: "open" },
			);
			assert.deepInclude(
				thrown(() => sync.readFile("/r/dir")),
				{ code: "EISDIR", syscall: "read" },
			);
			assert.deepInclude(
				thrown(() => sync.readDirectory("/r/nope")),
				{ code: "ENOENT", syscall: "scandir" },
			);
			assert.deepInclude(
				thrown(() => sync.readDirectory("/r/file.txt")),
				{ code: "ENOTDIR", syscall: "scandir" },
			);
		}),
	);
});

describe("sync port faults", () => {
	it.effect("a handler throwing errno replaces one path; others delegate", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume, {
				faults: {
					readFile: (path) => {
						if (path.endsWith("file.txt")) throw MemoryFileSystem.errno("EACCES", "open", path);
						return undefined;
					},
				},
			});
			assert.deepInclude(
				thrown(() => sync.readFile("/r/file.txt")),
				{ code: "EACCES", syscall: "open" },
			);
			assert.strictEqual(sync.readFile("/r/dir/inner.txt"), "x");
			assert.isTrue(sync.exists("/r/file.txt"));
		}),
	);

	it.effect("a handler may return a replacement value", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume, { faults: { exists: () => false } });
			assert.isFalse(sync.exists("/r/file.txt"));
		}),
	);
});

describe("unknown fault keys are a wiring bug", () => {
	const typo = { readFileSting: () => undefined } as never;

	it.effect("a port rejects an unknown member name at construction, naming it", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			assert.throws(() => MemoryFileSystem.syncFileSystem(volume, { faults: typo }), RangeError, /readFileSting/);
			assert.throws(() => MemoryFileSystem.promisesFileSystem(volume, { faults: typo }), RangeError, /readFileSting/);
		}),
	);

	it.effect("makeFaulty rejects an unknown method name at construction, naming it", () =>
		Effect.gen(function* () {
			const fs = yield* MemoryFileSystem.make;
			assert.throws(() => MemoryFileSystem.makeFaulty(fs, typo), RangeError, /readFileSting/);
			assert.throws(() => MemoryFileSystem.makeFaulty(fs, () => typo), RangeError, /readFileSting/);
		}),
	);
});

describe("sync port members are unbound-safe", () => {
	it.effect("every member works when detached from the port object", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const { exists, readFile, readDirectory, isDirectory, stat, lstat } = MemoryFileSystem.syncFileSystem(volume);
			assert.isTrue(exists("/r/file.txt"));
			assert.strictEqual(readFile("/r/file.txt"), "hello");
			assert.deepStrictEqual(readDirectory("/r/dir"), ["inner.txt"]);
			assert.isTrue(isDirectory("/r/dir"));
			assert.isTrue(stat("/r/file.txt").isFile());
			assert.isTrue(lstat("/r/to-dir").isSymbolicLink());
		}),
	);
});

describe("promises port", () => {
	it.effect("readdir withFileTypes gives literal dirents", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume);
			const dirents = yield* Effect.promise(() => fsp.readdir("/r", { withFileTypes: true }));
			const link = dirents.find((d) => d.name === "to-dir");
			assert.isDefined(link);
			assert.isTrue(link?.isSymbolicLink());
			assert.isFalse(link?.isDirectory());
			assert.isFalse(link?.isFile());
			assert.isTrue(dirents.find((d) => d.name === "file.txt")?.isFile());
			assert.deepStrictEqual(yield* Effect.promise(() => fsp.readdir("/r/dir")), ["inner.txt"]);
		}),
	);

	it.effect("rejects with node-shaped errors", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume);
			const error = yield* Effect.flip(
				Effect.tryPromise({ try: () => fsp.stat("/r/nope"), catch: (e) => e as { code: string; syscall: string } }),
			);
			assert.strictEqual(error.code, "ENOENT");
			assert.strictEqual(error.syscall, "stat");
			const notDir = yield* Effect.flip(
				Effect.tryPromise({ try: () => fsp.readdir("/r/file.txt"), catch: (e) => e as { code: string } }),
			);
			assert.strictEqual(notDir.code, "ENOTDIR");
		}),
	);

	it.effect("stat follows, lstat does not, readFile reads through links", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume);
			assert.isTrue((yield* Effect.promise(() => fsp.stat("/r/to-dir"))).isDirectory());
			assert.isTrue((yield* Effect.promise(() => fsp.lstat("/r/to-dir"))).isSymbolicLink());
			assert.strictEqual(yield* Effect.promise(() => fsp.readFile("/r/to-dir/inner.txt", "utf8")), "x");
		}),
	);

	it.effect("faults reject through the promise, other paths delegate", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume, {
				faults: {
					stat: (path) =>
						path === "/r/dir" ? Promise.reject(MemoryFileSystem.errno("EACCES", "stat", path)) : undefined,
				},
			});
			const error = yield* Effect.flip(
				Effect.tryPromise({ try: () => fsp.stat("/r/dir"), catch: (e) => e as { code: string } }),
			);
			assert.strictEqual(error.code, "EACCES");
			assert.isTrue((yield* Effect.promise(() => fsp.stat("/r/file.txt"))).isFile());
		}),
	);

	it.effect("a plain readdir fault may replace the result with a names array", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume, {
				faults: {
					readdir: (path, options) =>
						path === "/r/dir" && options === undefined ? Promise.resolve(["fake.txt"]) : undefined,
				},
			});
			assert.deepStrictEqual(yield* Effect.promise(() => fsp.readdir("/r/dir")), ["fake.txt"]);
			const dirents = yield* Effect.promise(() => fsp.readdir("/r/dir", { withFileTypes: true }));
			assert.deepStrictEqual(
				dirents.map((d) => d.name),
				["inner.txt"],
			);
		}),
	);

	it.effect("readFile without an encoding resolves bytes, with one a string — node's overloads", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume);
			const bytes = yield* Effect.promise(() => fsp.readFile("/r/file.txt"));
			assert.instanceOf(bytes, Uint8Array);
			assert.deepStrictEqual([...bytes], [...new TextEncoder().encode("hello")]);
			assert.strictEqual(yield* Effect.promise(() => fsp.readFile("/r/file.txt", "utf8")), "hello");
			assert.strictEqual(yield* Effect.promise(() => fsp.readFile("/r/file.txt", "utf-8")), "hello");
			assert.strictEqual(yield* Effect.promise(() => fsp.readFile("/r/file.txt", { encoding: "utf8" })), "hello");
		}),
	);

	it.effect("readFile picks the string form only for a string encoding or { encoding: string }", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume);
			const loose = fsp.readFile as (path: string, options?: unknown) => Promise<unknown>;
			assert.instanceOf(yield* Effect.promise(() => loose("/r/file.txt", { flag: "r" })), Uint8Array);
			assert.instanceOf(yield* Effect.promise(() => loose("/r/file.txt", null)), Uint8Array);
			assert.strictEqual(yield* Effect.promise(() => loose("/r/file.txt", { encoding: "utf8" })), "hello");
		}),
	);

	it.effect("a trailing slash on a file is ENOTDIR and exists is false; on a directory it lists", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.isFalse(sync.exists("/r/file.txt/"));
			assert.deepInclude(
				thrown(() => sync.stat("/r/file.txt/")),
				{ code: "ENOTDIR", syscall: "stat" },
			);
			// The slash makes even lstat follow the final link, as on node.
			assert.isTrue(sync.lstat("/r/to-dir/").isDirectory());
			assert.isTrue(sync.lstat("/r/to-dir").isSymbolicLink());
			assert.deepStrictEqual([...sync.readDirectory("/r/dir/")], ["inner.txt"]);
		}),
	);

	it.effect("a fault handler that throws synchronously rejects, never throws", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const fsp = MemoryFileSystem.promisesFileSystem(volume, {
				faults: {
					stat: (path) => {
						throw MemoryFileSystem.errno("EACCES", "stat", path);
					},
				},
			});
			let pending: Promise<unknown> | undefined;
			try {
				pending = fsp.stat("/r/dir");
			} catch {
				assert.fail("the call threw synchronously instead of returning a rejected promise");
			}
			const error = yield* Effect.flip(
				Effect.tryPromise({ try: () => pending as Promise<unknown>, catch: (e) => e as { code: string } }),
			);
			assert.strictEqual(error.code, "EACCES");
		}),
	);

	it.effect("members are unbound-safe", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const { readdir, stat, lstat, readFile } = MemoryFileSystem.promisesFileSystem(volume);
			assert.deepStrictEqual(yield* Effect.promise(() => readdir("/r/dir")), ["inner.txt"]);
			assert.isTrue((yield* Effect.promise(() => stat("/r/file.txt"))).isFile());
			assert.isTrue((yield* Effect.promise(() => lstat("/r/to-dir"))).isSymbolicLink());
			assert.strictEqual(yield* Effect.promise(() => readFile("/r/file.txt", "utf8")), "hello");
		}),
	);
});

// The sync filesystem port (effected#396 item 1b): the volume exposed through
// the six-operation `node:fs` sync subset, for code that takes an injected
// port instead of requiring `FileSystem` from the environment. Structural
// satisfaction only — this package imports nothing from the kit.
describe("MemoryFileSystem.syncFileSystem", () => {
	const seed = {
		"/repo/package.json": `{ "name": "root" }`,
		"/repo/pnpm-workspace.yaml": "packages:\n  - packages/*\n",
		"/repo/packages": MemoryFileSystem.directory(),
		"/repo/latest": MemoryFileSystem.symlink("/repo/package.json"),
	} as const;

	const withSync = <A>(use: (sync: ReturnType<typeof MemoryFileSystem.syncFileSystem>) => A) =>
		Effect.map(MemoryFileSystem.makeHandle(seed), ({ volume }) => use(MemoryFileSystem.syncFileSystem(volume)));

	it.effect("reads files and lists directories by name, sorted", () =>
		Effect.gen(function* () {
			yield* withSync((sync) => {
				assert.strictEqual(sync.readFile("/repo/package.json"), `{ "name": "root" }`);
				assert.deepStrictEqual(sync.readDirectory("/repo"), [
					"latest",
					"package.json",
					"packages",
					"pnpm-workspace.yaml",
				]);
				assert.isTrue(sync.exists("/repo/package.json"));
				assert.isTrue(sync.isDirectory("/repo/packages"));
				assert.isFalse(sync.isDirectory("/repo/package.json"));
			});
		}),
	);

	it.effect("an empty directory lists [] — never confused with an absent one", () =>
		Effect.gen(function* () {
			yield* withSync((sync) => {
				assert.deepStrictEqual(sync.readDirectory("/repo/packages"), []);
				assert.throws(() => sync.readDirectory("/repo/absent"), /ENOENT/);
			});
		}),
	);

	it.effect('HONEST ABSENCE: an unseeded path throws rather than answering ""', () =>
		Effect.gen(function* () {
			yield* withSync((sync) => {
				assert.isFalse(sync.exists("/repo/absent"));
				assert.throws(() => sync.readFile("/repo/absent"), /ENOENT/);
				// Reading a directory as a file is EISDIR in readFileSync — verified
				// against real node:fs — not ENOTDIR, and certainly not "".
				assert.throws(() => sync.readFile("/repo/packages"), /EISDIR/);
			});
		}),
	);

	it.effect("a symbolic link is listed by its own name and reads through to its target", () =>
		Effect.gen(function* () {
			yield* withSync((sync) => {
				assert.isTrue(sync.exists("/repo/latest"));
				// The PORT follows links even though the view under it is literal:
				// this one points at a file, so it is not a directory but IS readable.
				assert.isFalse(sync.isDirectory("/repo/latest"));
				assert.strictEqual(sync.readFile("/repo/latest"), `{ "name": "root" }`);
			});
		}),
	);

	// THE REGRESSION THIS PORT SHIPPED WITH (caught in review of #445): the view
	// underneath is deliberately literal, and answering literally here made a
	// symlinked package directory invisible to any consumer enumerating a
	// workspace — the exact failure a naive dirent fast path causes, reached
	// through the test double instead. Verified against real node:fs, which
	// resolves all four operations through links.
	it.effect("FOLLOWS LINKS like stat: a link to a directory is a directory and lists its target", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				"/real/pkg/package.json": `{ "name": "@x/a" }`,
				"/links/pkg": MemoryFileSystem.symlink("/real/pkg"),
			});
			const sync = MemoryFileSystem.syncFileSystem(volume);

			assert.isTrue(sync.isDirectory("/links/pkg"), "a link to a directory must read as a directory");
			assert.deepStrictEqual(sync.readDirectory("/links/pkg"), ["package.json"]);
			assert.strictEqual(sync.readFile("/links/pkg/package.json"), `{ "name": "@x/a" }`);

			// The literal view keeps its own contract underneath, unchanged.
			assert.isFalse(volume.isDirectory("/links/pkg"));
			assert.strictEqual(volume.readLink("/links/pkg"), "/real/pkg");
		}),
	);

	it.effect("a dangling link is ABSENT to the port, though the literal view still sees it", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				"/dangling": MemoryFileSystem.symlink("/nowhere"),
			});
			const sync = MemoryFileSystem.syncFileSystem(volume);

			// existsSync answers false for a dangling link; the port matches it.
			assert.isFalse(sync.exists("/dangling"));
			assert.isFalse(sync.isDirectory("/dangling"));
			assert.throws(() => sync.readFile("/dangling"), /ENOENT/);
			// …while the view, being literal, reports the link itself as present.
			assert.isTrue(volume.has("/dangling"));
		}),
	);

	it.effect("a relative link target resolves against the link's own directory", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				"/a/b/target.txt": "found",
				"/a/b/rel": MemoryFileSystem.symlink("target.txt"),
			});
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(sync.readFile("/a/b/rel"), "found");
		}),
	);

	it.effect("a link cycle is absent to exists and ELOOP to readFile, as on a real filesystem", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				"/loop/a": MemoryFileSystem.symlink("/loop/b"),
				"/loop/b": MemoryFileSystem.symlink("/loop/a"),
			});
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.isFalse(sync.exists("/loop/a"));
			assert.throws(() => sync.readFile("/loop/a"), /ELOOP/);
		}),
	);

	it.effect("the virtual root lists its top-level entries", () =>
		Effect.gen(function* () {
			yield* withSync((sync) => {
				// "/" must not build the prefix "//", which would match nothing.
				assert.include(sync.readDirectory("/"), "repo");
				assert.isTrue(sync.isDirectory("/"));
			});
		}),
	);

	it.effect("thrown absence carries the node:fs errno fields a port consumer may inspect", () =>
		Effect.gen(function* () {
			yield* withSync((sync) => {
				try {
					sync.readFile("/repo/absent");
					assert.fail("readFile should have thrown on an unseeded path");
				} catch (error) {
					assert.strictEqual((error as { code?: string }).code, "ENOENT");
					assert.strictEqual((error as { syscall?: string }).syscall, "open");
					assert.strictEqual((error as { path?: string }).path, "/repo/absent");
				}
			});
		}),
	);
});

describe("sync port readDirectory withFileTypes", () => {
	const kinds = (d: MemoryFileSystemDirent) =>
		`${d.name}:${d.isSymbolicLink() ? "symlink" : d.isDirectory() ? "directory" : d.isFile() ? "file" : "other"}`;

	it.effect("lists literal dirents, as readdirSync(p, { withFileTypes: true }) does", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.deepStrictEqual(sync.readDirectory("/r", { withFileTypes: true }).map(kinds), [
				"dangling:symlink",
				"dir:directory",
				"file.txt:file",
				"loop-a:symlink",
				"loop-b:symlink",
				"to-dir:symlink",
			]);
			// Through a link to a directory: the listing follows the link, its entries stay literal.
			assert.deepStrictEqual(sync.readDirectory("/r/to-dir", { withFileTypes: true }).map(kinds), ["inner.txt:file"]);
			// Without the option, names as before.
			assert.deepStrictEqual(sync.readDirectory("/r"), ["dangling", "dir", "file.txt", "loop-a", "loop-b", "to-dir"]);
		}),
	);

	it.effect("agrees with the promises port's dirents", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			const promises = MemoryFileSystem.promisesFileSystem(volume);
			const async = yield* Effect.promise(() => promises.readdir("/r", { withFileTypes: true }));
			assert.deepStrictEqual(sync.readDirectory("/r", { withFileTypes: true }).map(kinds), async.map(kinds));
		}),
	);

	it.effect("absence throws node's scandir errno, never []", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.deepInclude(
				thrown(() => sync.readDirectory("/r/absent", { withFileTypes: true })),
				{ code: "ENOENT", syscall: "scandir", path: "/r/absent" },
			);
			assert.deepInclude(
				thrown(() => sync.readDirectory("/r/file.txt", { withFileTypes: true })),
				{ code: "ENOTDIR", syscall: "scandir" },
			);
		}),
	);

	it.effect("a readDirectory fault receives the options as given", () =>
		Effect.gen(function* () {
			const { volume } = yield* tree;
			const seen: Array<unknown> = [];
			const sync = MemoryFileSystem.syncFileSystem(volume, {
				faults: {
					readDirectory: (_path, options) => {
						seen.push(options);
						return undefined;
					},
				},
			});
			sync.readDirectory("/r");
			sync.readDirectory("/r", { withFileTypes: true });
			assert.deepStrictEqual(seen, [undefined, { withFileTypes: true }]);
		}),
	);
});

describe('port pathStyle: "win32"', () => {
	const win = MemoryFileSystem.makeHandle({
		"/C:/repo/package.json": `{ "name": "root" }`,
		"/C:/repo/packages/a/package.json": `{ "name": "a" }`,
		"/C:/repo/link": MemoryFileSystem.symlink("/C:/repo/packages"),
	});

	it.effect("maps a drive-letter path onto the volume's /C: directory, backslashes or slashes", () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			assert.strictEqual(sync.readFile("C:\\repo\\package.json"), `{ "name": "root" }`);
			assert.strictEqual(sync.readFile("C:/repo/package.json"), `{ "name": "root" }`);
			assert.isTrue(sync.exists("C:\\repo\\packages\\a"));
			assert.isTrue(sync.isDirectory("C:\\repo\\link"));
			assert.deepStrictEqual(sync.readDirectory("C:\\repo"), ["link", "package.json", "packages"]);
			assert.deepStrictEqual(
				sync.readDirectory("C:\\repo\\link", { withFileTypes: true }).map((d) => d.name),
				["a"],
			);
			assert.isTrue(sync.stat("C:\\").isDirectory());
			assert.isTrue(sync.lstat("C:\\repo\\link").isSymbolicLink());
		}),
	);

	it.effect("errors carry the caller's own spelling, in the path and the message", () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			const error = thrown(() => sync.readFile("C:\\repo\\absent.json")) as { message?: string } & ReturnType<
				typeof thrown
			>;
			assert.deepInclude(error, { code: "ENOENT", syscall: "open", path: "C:\\repo\\absent.json" });
			assert.strictEqual(error.message, "ENOENT: no such file or directory, open 'C:\\repo\\absent.json'");
			assert.isFalse(sync.exists("D:\\repo"));
		}),
	);

	it.effect("faults see the caller's spelling", () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const seen: Array<string> = [];
			const sync = MemoryFileSystem.syncFileSystem(volume, {
				pathStyle: "win32",
				faults: {
					readFile: (path) => {
						seen.push(path);
						return undefined;
					},
				},
			});
			sync.readFile("C:\\repo\\package.json");
			assert.deepStrictEqual(seen, ["C:\\repo\\package.json"]);
		}),
	);

	it.effect("the promises port takes it too, rejecting with the caller's spelling", () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const fsp = MemoryFileSystem.promisesFileSystem(volume, { pathStyle: "win32" });
			assert.strictEqual(
				yield* Effect.promise(() => fsp.readFile("C:\\repo\\package.json", "utf8")),
				`{ "name": "root" }`,
			);
			const dirents = yield* Effect.promise(() => fsp.readdir("C:\\repo", { withFileTypes: true }));
			assert.isTrue(dirents.find((d) => d.name === "link")?.isSymbolicLink());
			const error = yield* Effect.promise(() =>
				fsp.stat("C:\\nope").then(
					() => undefined,
					(e: { code: string; path: string }) => e,
				),
			);
			assert.deepInclude(error, { code: "ENOENT", path: "C:\\nope" });
		}),
	);

	it.effect("realPath answers in win32 spelling, as node's win32 realpath does", () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			assert.strictEqual(sync.realPath("C:\\repo"), "C:\\repo");
			assert.strictEqual(sync.realPath("C:/repo/package.json"), "C:\\repo\\package.json");
			assert.strictEqual(sync.realPath("C:\\repo\\packages\\a\\..\\a"), "C:\\repo\\packages\\a");
			// A link resolves to its target, respelled; the drive root keeps its separator.
			assert.strictEqual(sync.realPath("C:\\repo\\link\\a"), "C:\\repo\\packages\\a");
			assert.strictEqual(sync.realPath("C:\\"), "C:\\");
			// A drive-less absolute path stays drive-less: the port models no current drive.
			assert.strictEqual(sync.realPath("\\"), "\\");
			const error = thrown(() => sync.realPath("C:\\repo\\absent")) as Record<string, unknown>;
			assert.deepInclude(error, { code: "ENOENT", syscall: "lstat", path: "C:\\repo\\absent" });
		}),
	);

	// node's win32 `realpathSync` walks `path.resolve(p)` exactly as on POSIX, so
	// a failing `lstat`/`stat` names the backslashed prefix it built — read from
	// node 26's own `fs.realpathSync` source; no Windows host has run this.
	it.effect("a realPath error names the failing prefix in win32 spelling, not the caller's path", () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			const deeper = thrown(() => sync.realPath("C:/repo/absent/deeper")) as { message?: string } & Record<
				string,
				unknown
			>;
			assert.deepInclude(deeper, { code: "ENOENT", syscall: "lstat", path: "C:\\repo\\absent" });
			assert.strictEqual(deeper.message, "ENOENT: no such file or directory, lstat 'C:\\repo\\absent'");
			// Through a link the prefix is the TARGET's: `link` -> `/C:/repo/packages`.
			const linked = thrown(() => sync.realPath("C:\\repo\\link\\missing\\x")) as Record<string, unknown>;
			assert.deepInclude(linked, { code: "ENOENT", syscall: "lstat", path: "C:\\repo\\packages\\missing" });
			// A missing drive fails node's root `lstat` of the drive root itself.
			const drive = thrown(() => sync.realPath("D:\\repo")) as Record<string, unknown>;
			assert.deepInclude(drive, { code: "ENOENT", syscall: "lstat", path: "D:\\" });
			// Every other member still names the caller's own path.
			assert.deepInclude(thrown(() => sync.stat("C:/repo/absent/deeper")) as Record<string, unknown>, {
				path: "C:/repo/absent/deeper",
			});
		}),
	);

	it.effect("realPath keeps the drive letter as the caller cased it; an absolute link target supplies its own", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(
				{
					"/C:/repo/a.txt": "",
					"/C:/repo/up": MemoryFileSystem.symlink("/C:/out"),
					"/C:/out/s.txt": "",
				},
				{ caseSensitive: false },
			);
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			assert.strictEqual(sync.realPath("c:\\repo\\a.txt"), "c:\\repo\\a.txt");
			assert.strictEqual(sync.realPath("C:\\repo\\a.txt"), "C:\\repo\\a.txt");
			assert.strictEqual(sync.realPath("c:\\"), "c:\\");
			// An absolute target replaces the whole prefix, drive included, as node's
			// `path.resolve(previous, target)` does.
			assert.strictEqual(sync.realPath("c:\\repo\\up\\s.txt"), "C:\\out\\s.txt");
		}),
	);

	it.effect("the other port answers carry no path to respell: names, dirents and stats", () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			const posix = MemoryFileSystem.syncFileSystem(volume);
			assert.deepStrictEqual(sync.readDirectory("C:\\repo"), posix.readDirectory("/C:/repo"));
			assert.deepStrictEqual(
				sync.readDirectory("C:\\repo", { withFileTypes: true }).map((d) => Object.keys(d).sort()),
				[
					[
						"isBlockDevice",
						"isCharacterDevice",
						"isDirectory",
						"isFIFO",
						"isFile",
						"isSocket",
						"isSymbolicLink",
						"name",
					],
					[
						"isBlockDevice",
						"isCharacterDevice",
						"isDirectory",
						"isFIFO",
						"isFile",
						"isSocket",
						"isSymbolicLink",
						"name",
					],
					[
						"isBlockDevice",
						"isCharacterDevice",
						"isDirectory",
						"isFIFO",
						"isFile",
						"isSocket",
						"isSymbolicLink",
						"name",
					],
				],
			);
			assert.deepStrictEqual(Object.keys(sync.stat("C:\\repo")).sort(), [
				"dev",
				"ino",
				"isBlockDevice",
				"isCharacterDevice",
				"isDirectory",
				"isFIFO",
				"isFile",
				"isSocket",
				"isSymbolicLink",
				"mtimeMs",
				"size",
			]);
		}),
	);

	it.effect('"posix" (the default) realPath keeps the volume spelling', () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(sync.realPath("/C:/repo/link/a"), "/C:/repo/packages/a");
			assert.strictEqual(sync.realPath("/C:"), "/C:");
		}),
	);

	// node's POSIX `realpathSync` applies `..` to the prefix resolved so far and
	// appends a relative link target unfolded; its win32 one folds the path and
	// every target with `path.resolve` first (node 26.14.0's `lib/fs.js`). Both
	// files `b` and `deep/b` exist, so each walk's own answer is reachable.
	const dots = MemoryFileSystem.makeHandle({
		"/C:/repo/file.txt": "",
		"/C:/repo/b": "",
		"/C:/repo/deep/b": "",
		"/C:/repo/deep/inner/x": "",
		"/C:/repo/link": MemoryFileSystem.symlink("/C:/repo/deep/inner"),
		"/C:/repo/sub": MemoryFileSystem.symlink("deep/inner"),
		"/C:/repo/a": MemoryFileSystem.symlink("sub/../b"),
	});

	it.effect("posix realPath walks `..` over the resolved path, failing on a missing step", () =>
		Effect.gen(function* () {
			const { volume } = yield* dots;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.strictEqual(sync.realPath("/C:/repo/link/.."), "/C:/repo/deep");
			assert.strictEqual(sync.realPath("/C:/repo/a"), "/C:/repo/deep/b");
			assert.strictEqual(sync.realPath("/C:/repo/file.txt/.."), "/C:/repo");
			assert.strictEqual(sync.realPath("/C:/repo/file.txt/."), "/C:/repo/file.txt");
			assert.deepInclude(
				thrown(() => sync.realPath("/C:/repo/missing/..")),
				{ code: "ENOENT", syscall: "lstat", path: "/C:/repo/missing" },
			);
			assert.deepInclude(
				thrown(() => sync.realPath("/C:/repo/file.txt/x/..")),
				{ code: "ENOTDIR", syscall: "lstat", path: "/C:/repo/file.txt/x" },
			);
		}),
	);

	it.effect("win32 realPath folds `..` lexically, in the path and in a link target", () =>
		Effect.gen(function* () {
			const { volume } = yield* dots;
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			assert.strictEqual(sync.realPath("C:\\repo\\link\\.."), "C:\\repo");
			assert.strictEqual(sync.realPath("C:\\repo\\a"), "C:\\repo\\b");
			assert.strictEqual(sync.realPath("C:\\repo\\file.txt\\.."), "C:\\repo");
			assert.strictEqual(sync.realPath("C:\\repo\\missing\\.."), "C:\\repo");
			assert.strictEqual(sync.realPath("C:\\repo\\file.txt\\x\\.."), "C:\\repo\\file.txt");
		}),
	);

	it.effect("edges: a drive-relative path stays relative, a UNC path lands under the server directory", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({
				"/C:/repo/package.json": "{}",
				"/C:foo/x.txt": "drive-relative",
				"/server/share/y.txt": "unc",
			});
			const sync = MemoryFileSystem.syncFileSystem(volume, { pathStyle: "win32" });
			// `C:foo` has no root to map: it names the volume's own `/C:foo` directory, not `/C:/foo`.
			assert.strictEqual(sync.readFile("C:foo\\x.txt"), "drive-relative");
			assert.isFalse(sync.exists("C:\\foo\\x.txt"));
			// A UNC path becomes `//server/share/...`, a volume path under `/server`.
			assert.strictEqual(sync.readFile("\\\\server\\share\\y.txt"), "unc");
			// A respelled error is rebuilt from code and syscall alone.
			const error = thrown(() => sync.readFile("\\\\server\\share\\absent")) as Record<string, unknown>;
			assert.deepInclude(error, { code: "ENOENT", syscall: "open", path: "\\\\server\\share\\absent" });
			assert.isUndefined(error.dest);
		}),
	);

	it.effect('"posix" (the default) leaves a backslashed path alone', () =>
		Effect.gen(function* () {
			const { volume } = yield* win;
			const sync = MemoryFileSystem.syncFileSystem(volume);
			assert.isFalse(sync.exists("C:\\repo\\package.json"));
			assert.isTrue(sync.exists("/C:/repo/package.json"));
		}),
	);
});
