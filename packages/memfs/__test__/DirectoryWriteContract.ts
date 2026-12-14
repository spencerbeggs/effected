// The differential oracle for `MemoryFileSystem.directoryWritePermission`: one
// set of cases, run against a memory volume carrying the fault factory
// (DirectoryWritePermission.test.ts) and against the real filesystem through
// @effect/platform-node (integration/directory-write.int.test.ts), where the
// kernel enforces the rule itself. Each case runs in a fresh temp root holding
// a `ro` directory whose owner write bit is cleared and a writable `rw` one.
//
// Asserted: the `_tag`, the `method` and the errno `code` on `reason.cause`.
// `pathOrDescriptor` is not, for the reason ErrnoParityContract.ts gives: a
// two-path operation names its first argument on node and the path the refusal
// concerns on memfs.

import { assert, describe, layer } from "@effect/vitest";
import type { Layer, Scope } from "effect";
import { Cause, Effect, Exit, Result } from "effect";
import * as FileSystem from "effect/FileSystem";
import type * as PlatformError from "effect/PlatformError";

type Path = (...segments: ReadonlyArray<string>) => string;

type Outcome =
	| "success"
	| { readonly tag: PlatformError.SystemErrorTag; readonly method: string; readonly code: string };

interface Case {
	readonly name: string;
	readonly run: (
		fs: FileSystem.FileSystem,
		p: Path,
	) => Effect.Effect<unknown, PlatformError.PlatformError, Scope.Scope>;
	readonly expect: Outcome;
	/** An assertion on the tree after `run`: a refusal that changed nothing. */
	readonly afterward?: (fs: FileSystem.FileSystem, p: Path) => Effect.Effect<void, PlatformError.PlatformError>;
}

const denied = (method: string): Outcome => ({ tag: "PermissionDenied", method, code: "EACCES" });

const stillThere =
	(...segments: ReadonlyArray<string>) =>
	(fs: FileSystem.FileSystem, p: Path) =>
		Effect.map(fs.exists(p(...segments)), (exists) => assert.isTrue(exists, `${segments.join("/")} is still there`));

const nothingAt =
	(...segments: ReadonlyArray<string>) =>
	(fs: FileSystem.FileSystem, p: Path) =>
		Effect.map(fs.exists(p(...segments)), (exists) => assert.isFalse(exists, `${segments.join("/")} was not created`));

export const cases: ReadonlyArray<Case> = [
	{
		name: "removing a file under a read-only directory is refused",
		run: (fs, p) => fs.remove(p("ro", "f")),
		expect: denied("remove"),
		afterward: stillThere("ro", "f"),
	},
	{
		name: "removing an empty directory under a read-only directory is refused",
		run: (fs, p) => fs.remove(p("ro", "empty")),
		expect: denied("remove"),
		afterward: stillThere("ro", "empty"),
	},
	{
		name: "removing a writable subtree under a read-only directory is refused",
		run: (fs, p) => fs.remove(p("ro", "sub"), { recursive: true }),
		expect: denied("remove"),
		afterward: stillThere("ro", "sub"),
	},
	{
		name: "a recursive removal of a read-only directory that holds entries is refused",
		run: (fs, p) => fs.remove(p("ro"), { recursive: true, force: true }),
		expect: denied("remove"),
		afterward: stillThere("ro", "f"),
	},
	{
		name: "a recursive removal of a tree with a read-only directory deep inside is refused",
		run: (fs, p) => fs.remove(p("rw"), { recursive: true }),
		expect: denied("remove"),
		afterward: stillThere("rw", "deep", "locked", "h"),
	},
	{
		name: "a forced removal of a missing path under a read-only directory succeeds",
		run: (fs, p) => fs.remove(p("ro", "missing"), { force: true }),
		expect: "success",
	},
	{
		name: "creating a file under a read-only directory is refused",
		run: (fs, p) => fs.writeFileString(p("ro", "new"), "x"),
		expect: denied("writeFile"),
		afterward: nothingAt("ro", "new"),
	},
	{
		name: "overwriting a file that is already there needs no write on its directory",
		run: (fs, p) => fs.writeFileString(p("ro", "f"), "rewritten"),
		expect: "success",
	},
	{
		name: "opening a missing file with a create flag under a read-only directory is refused",
		run: (fs, p) => fs.open(p("ro", "new"), { flag: "a" }),
		expect: denied("open"),
		afterward: nothingAt("ro", "new"),
	},
	{
		name: "reading under a read-only directory succeeds",
		run: (fs, p) => fs.readFileString(p("ro", "f")),
		expect: "success",
	},
	{
		name: "making a directory under a read-only directory is refused",
		run: (fs, p) => fs.makeDirectory(p("ro", "made")),
		expect: denied("makeDirectory"),
		afterward: nothingAt("ro", "made"),
	},
	{
		name: "a recursive make through a read-only directory is refused",
		run: (fs, p) => fs.makeDirectory(p("ro", "a", "b"), { recursive: true }),
		expect: denied("makeDirectory"),
		afterward: nothingAt("ro", "a"),
	},
	{
		name: "making a directory that already exists under a read-only directory answers EEXIST first",
		run: (fs, p) => fs.makeDirectory(p("ro", "empty")),
		expect: { tag: "AlreadyExists", method: "makeDirectory", code: "EEXIST" },
	},
	{
		name: "renaming out of a read-only directory is refused",
		run: (fs, p) => fs.rename(p("ro", "f"), p("rw", "moved")),
		expect: denied("rename"),
		afterward: stillThere("ro", "f"),
	},
	{
		name: "renaming into a read-only directory is refused",
		run: (fs, p) => fs.rename(p("rw", "x"), p("ro", "moved")),
		expect: denied("rename"),
		afterward: stillThere("rw", "x"),
	},
	{
		name: "a symbolic link under a read-only directory is refused",
		run: (fs, p) => fs.symlink(p("rw", "x"), p("ro", "link")),
		expect: denied("symlink"),
		afterward: nothingAt("ro", "link"),
	},
	{
		name: "a hard link under a read-only directory is refused",
		run: (fs, p) => fs.link(p("rw", "x"), p("ro", "link")),
		expect: denied("link"),
		afterward: nothingAt("ro", "link"),
	},
	{
		name: "copying a file into a read-only directory is refused",
		run: (fs, p) => fs.copyFile(p("rw", "x"), p("ro", "copy")),
		expect: denied("copyFile"),
		afterward: nothingAt("ro", "copy"),
	},
	{
		name: "a temporary directory under a read-only directory is refused",
		run: (fs, p) => fs.makeTempDirectory({ directory: p("ro") }),
		expect: denied("makeTempDirectory"),
	},
];

/** The tree every case starts from; `ro` and `rw/deep/locked` lose their owner write bit last. */
const seedTree = Effect.fnUntraced(function* (fs: FileSystem.FileSystem, p: Path) {
	yield* fs.makeDirectory(p("ro", "sub"), { recursive: true });
	yield* fs.makeDirectory(p("ro", "empty"));
	yield* fs.writeFileString(p("ro", "f"), "f");
	yield* fs.writeFileString(p("ro", "sub", "g"), "g");
	yield* fs.makeDirectory(p("rw", "deep", "locked"), { recursive: true });
	yield* fs.writeFileString(p("rw", "x"), "x");
	yield* fs.writeFileString(p("rw", "deep", "locked", "h"), "h");
	yield* fs.chmod(p("rw", "deep", "locked"), 0o555);
	yield* fs.chmod(p("ro"), 0o555);
});

/** Owner write back on both, so the scoped temp root can be removed on a real disk. */
const unlock = (fs: FileSystem.FileSystem, p: Path) =>
	Effect.ignore(Effect.andThen(fs.chmod(p("ro"), 0o755), Effect.ignore(fs.chmod(p("rw", "deep", "locked"), 0o755))));

const assertOutcome = (exit: Exit.Exit<unknown, PlatformError.PlatformError>, expected: Outcome): void => {
	if (expected === "success") {
		assert.isTrue(Exit.isSuccess(exit), Exit.isFailure(exit) ? `expected success, got ${String(exit.cause)}` : "");
		return;
	}
	if (Exit.isSuccess(exit)) {
		assert.fail(`expected a ${expected.tag} failure, got success`);
		return;
	}
	const found = Cause.findError(exit.cause);
	if (Result.isFailure(found)) {
		assert.fail(`expected a typed failure, got ${String(exit.cause)}`);
		return;
	}
	const error = found.success;
	assert.strictEqual(error.reason._tag, expected.tag);
	assert.strictEqual(error.reason.method, expected.method);
	assert.strictEqual((error.reason.cause as { readonly code?: unknown } | undefined)?.code, expected.code);
};

export const directoryWriteSuite = (
	implementation: string,
	fsLayer: Layer.Layer<FileSystem.FileSystem, unknown>,
	options?: { readonly skip?: boolean },
) =>
	layer(fsLayer, { timeout: { seconds: 30 } })(`directory write permission (${implementation})`, (it) => {
		describe.skipIf(options?.skip === true)(
			"a directory without its owner write bit takes no new entry and loses none",
			() => {
				for (const testCase of cases) {
					it.effect(testCase.name, () =>
						Effect.scoped(
							Effect.gen(function* () {
								const fs = yield* FileSystem.FileSystem;
								const root = yield* fs.makeTempDirectoryScoped({ prefix: "effected-memfs-dirwrite-" });
								const p: Path = (...segments) => [root, ...segments].join("/");
								// Registered before the seed, so a seed that fails part-way is still unlocked.
								yield* Effect.addFinalizer(() => unlock(fs, p));
								yield* seedTree(fs, p);
								const exit = yield* Effect.exit(Effect.scoped(testCase.run(fs, p)));
								assertOutcome(exit, testCase.expect);
								if (testCase.afterward !== undefined) yield* testCase.afterward(fs, p);
							}),
						),
					);
				}
			},
		);
	});
