// Physical containment. Every case runs through BOTH forms over one memfs
// volume — `confineReal` through `handle.layer`, `confineRealSync` through the
// handle's node-shaped sync port, faults mirrored — and asserts the same
// answer, so the parity claim and the behaviour are pinned together.

import { posix, win32 } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeedEntry } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Cause, Effect, Exit, FileSystem, Layer, Path, PlatformError, Result } from "effect";
import type { ConfineOptions } from "../src/Confine.js";
import { PathEscapeError } from "../src/Confine.js";
import { confineReal, confineRealSync } from "../src/ConfineReal.js";
import type { WalkerSyncFileSystem, WalkerSyncOps } from "../src/DescendSync.js";

const TREE: Readonly<Record<string, MemoryFileSystemSeedEntry>> = {
	"/srv/site/index.html": "",
	"/srv/site/og/card.png": "",
	"/srv/site/file.txt": "",
	"/srv/site-evil/x": "",
	"/etc/passwd": "",
	"/etc/sub/y": "",
	// A link inside the base pointing out of it, one pointing within it, and a loop.
	"/srv/site/out": MemoryFileSystem.symlink("/etc/sub"),
	"/srv/site/alias": MemoryFileSystem.symlink("/srv/site/og"),
	"/srv/site/loop": MemoryFileSystem.symlink("/srv/site/loop"),
	// A base reached through a link.
	"/link": MemoryFileSystem.symlink("/srv"),
	"/srv/site/locked/secret": "",
	// Dangling links: a write through one creates its target, wherever that is.
	"/srv/site/dangling": MemoryFileSystem.symlink("/etc/pwned.txt"),
	"/srv/site/dangdir": MemoryFileSystem.symlink("/etc/newdir"),
	"/srv/site/inner-dangling": MemoryFileSystem.symlink("/srv/site/later"),
	"/srv/site/chain": MemoryFileSystem.symlink("/srv/site/dangling"),
	"/dangling-base": MemoryFileSystem.symlink("/nowhere"),
};

const LOCKED = "/srv/site/locked/secret";
/** Absent, but its presence probe is denied: absence that cannot be proved. */
const GHOST = "/srv/site/ghost";
/** A NUL character, spelled so no editor or tool can collapse it. */
const NUL = String.fromCodePoint(0);

const handle = MemoryFileSystem.makeSync(TREE, {
	faults: {
		realPath: (path: string) =>
			path === LOCKED
				? Effect.fail(
						PlatformError.systemError({
							_tag: "PermissionDenied",
							module: "FileSystem",
							method: "realPath",
							pathOrDescriptor: path,
						}),
					)
				: undefined,
		lstat: (path: string) =>
			path === GHOST
				? Effect.fail(
						PlatformError.systemError({
							_tag: "PermissionDenied",
							module: "FileSystem",
							method: "lstat",
							pathOrDescriptor: path,
						}),
					)
				: undefined,
	},
});
const syncFs: WalkerSyncFileSystem = handle.withFaults({
	sync: {
		realPath: (path: string) => {
			if (path === LOCKED) throw MemoryFileSystem.errno("EACCES", "realpath", path);
			return undefined;
		},
		lstat: (path: string) => {
			if (path === GHOST) throw MemoryFileSystem.errno("EACCES", "lstat", path);
			return undefined;
		},
	},
}).sync;
const ops: WalkerSyncOps = { fileSystem: syncFs, path: posix };
const platform = Layer.mergeAll(handle.layer, Path.layer);

type Outcome = { readonly ok: string } | { readonly refused: string } | { readonly defect: string };

const viaEffect = (base: string, candidate: string, options?: ConfineOptions) =>
	Effect.map(Effect.exit(confineReal(base, candidate, options).pipe(Effect.provide(platform))), (exit): Outcome => {
		if (Exit.isSuccess(exit)) return { ok: exit.value };
		const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail");
		if (failure?._tag === "Fail" && failure.error instanceof PathEscapeError) return { refused: failure.error.reason };
		const squashed = Cause.squash(exit.cause);
		return { defect: squashed instanceof Error ? squashed.message.replace(/^Walker\.\w+: /, "") : String(squashed) };
	});

const viaSync = (base: string, candidate: string, syncOps: WalkerSyncOps = ops, options?: ConfineOptions): Outcome => {
	try {
		const result = confineRealSync(base, candidate, syncOps, options);
		return Result.isSuccess(result) ? { ok: result.success } : { refused: result.failure.reason };
	} catch (error) {
		return { defect: error instanceof Error ? error.message.replace(/^Walker\.\w+: /, "") : String(error) };
	}
};

/** Asserts both forms give `expected`. */
const both = (base: string, candidate: string, expected: Outcome, options?: ConfineOptions) =>
	Effect.gen(function* () {
		const label = `(${base}, ${candidate}, ${JSON.stringify(options)})`;
		assert.deepStrictEqual(yield* viaEffect(base, candidate, options), expected, `confineReal${label}`);
		assert.deepStrictEqual(viaSync(base, candidate, ops, options), expected, `confineRealSync${label}`);
	});

describe("confineReal / confineRealSync", () => {
	it.effect("accepts a relative path inside the base, answering its real path", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "og/card.png", { ok: "/srv/site/og/card.png" });
			yield* both("/srv/site", "alias/card.png", { ok: "/srv/site/og/card.png" });
		}),
	);

	it.effect("accepts an absolute path already inside the base", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "/srv/site/index.html", { ok: "/srv/site/index.html" });
		}),
	);

	// The whole point: `confineRelative` accepts `out/y` (lexically inside), but the
	// link carries it to `/etc/sub/y`.
	it.effect("refuses a path a symlink carries outside the base", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "out/y", { refused: "outside" });
			yield* both("/srv/site", "out", { refused: "outside" });
			yield* both("/srv/site", "/srv/site/out/y", { refused: "outside" });
		}),
	);

	// `..` after a link climbs out of the link's TARGET, as the OS resolves it.
	// A lexical-first resolution (`path.resolve`, node's JS `fs.realpath`) collapses
	// `out/..` to the base and would accept `out/../passwd` as `/srv/site/passwd`;
	// the OS opens `/etc/passwd`.
	it.effect("resolves a parent segment after a link physically, not lexically", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "out/../passwd", { refused: "outside" });
			yield* both("/srv/site", "/srv/site/out/../../passwd", { refused: "outside" });
			yield* both("/srv/site", "alias/../index.html", { ok: "/srv/site/index.html" });
		}),
	);

	it.effect("refuses a plain absolute or traversing path outside the base", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "/etc/passwd", { refused: "outside" });
			yield* both("/srv/site", "../site-evil/x", { refused: "outside" });
			// A sibling sharing the base as a string prefix is not inside it.
			yield* both("/srv/site", "/srv/site-evil/x", { refused: "outside" });
		}),
	);

	it.effect("checks a path that does not exist yet from its real existing ancestor", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "new/dir/file.txt", { ok: "/srv/site/new/dir/file.txt" });
			yield* both("/srv/site", "out/new.txt", { refused: "outside" });
			yield* both("/srv/site", "new/../../etc/x", { refused: "outside" });
		}),
	);

	it.effect("refuses the base itself, however it is spelled", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "", { refused: "empty" });
			yield* both("/srv/site", ".", { refused: "empty" });
			yield* both("/srv/site", "/srv/site/", { refused: "empty" });
			yield* both("/srv/site", "og/..", { refused: "empty" });
			yield* both("/srv/site", "", { refused: "empty" }, { allowBase: false });
		}),
	);

	// The opt-in a read boundary needs: the root itself is a legitimate answer.
	it.effect("accepts the base itself under allowBase, answering its real path", () =>
		Effect.gen(function* () {
			const allowBase = { allowBase: true };
			for (const candidate of ["", ".", "./", "/srv/site", "/srv/site/", "og/..", "alias/.."]) {
				yield* both("/srv/site", candidate, { ok: "/srv/site" }, allowBase);
			}
			// The answer is the base's REAL path, even when the base is reached through a link.
			yield* both("/link/site", ".", { ok: "/srv/site" }, allowBase);
			yield* both("/", "/", { ok: "/" }, allowBase);
			// It admits the base, nothing wider: every other refusal still holds.
			yield* both("/srv/site", "..", { refused: "outside" }, allowBase);
			yield* both("/srv/site", "out", { refused: "outside" }, allowBase);
			yield* both("/srv/site", "dangling", { refused: "unresolvable" }, allowBase);
			yield* both("/srv/site", "og/card.png", { ok: "/srv/site/og/card.png" }, allowBase);
		}),
	);

	it.effect("refuses a NUL character before any filesystem access", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", `og${NUL}/x`, { refused: "nulByte" });
		}),
	);

	// Containment that cannot be verified is refused, never assumed.
	it.effect("refuses a path whose resolution fails for a reason other than absence", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "locked/secret", { refused: "unresolvable" });
			yield* both("/srv/site", "loop/x", { refused: "unresolvable" });
			yield* both("/srv/site", "file.txt/x", { refused: "unresolvable" });
		}),
	);

	// Only the presence of an entry counts here, so a port that answers no usable stats still serves.
	it.effect("reads nothing off the stats of a missing path's entry", () =>
		Effect.gen(function* () {
			const bare = Layer.effect(
				FileSystem.FileSystem,
				Effect.map(FileSystem.FileSystem, (fs) => ({
					...fs,
					lstat: (path: string) => Effect.map(fs.lstat(path), () => ({}) as FileSystem.File.Info),
				})),
			).pipe(Layer.provide(handle.layer));
			const error = yield* Effect.flip(confineReal("/srv/site", "dangling")).pipe(
				Effect.provide(Layer.mergeAll(bare, Path.layer)),
			);
			assert.strictEqual(error.reason, "unresolvable");
			const fileSystem = { ...syncFs, lstat: (path: string) => void syncFs.lstat(path) as never };
			assert.deepStrictEqual(viaSync("/srv/site", "dangling", { fileSystem, path: posix }), {
				refused: "unresolvable",
			});
		}),
	);

	it.effect("carries the resolution failure as the cause", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(confineReal("/srv/site", "locked/secret"));
			assert.strictEqual(error.reason, "unresolvable");
			assert.instanceOf(error.cause, PlatformError.PlatformError);
			const sync = confineRealSync("/srv/site", "locked/secret", ops);
			assert.isTrue(Result.isFailure(sync) && (sync.failure.cause as { code?: string }).code === "EACCES");
		}).pipe(Effect.provide(platform)),
	);

	// A dangling link does not resolve, yet it is not absent: writing through it
	// creates its target. Absence is only absence when nothing — not even a link —
	// lives at the path, so every dangling link is refused, its target unverified.
	it.effect("refuses a path through a dangling link, wherever its target points", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "dangling", { refused: "unresolvable" });
			yield* both("/srv/site", "/srv/site/dangling", { refused: "unresolvable" });
			yield* both("/srv/site", "dangdir/x", { refused: "unresolvable" });
			yield* both("/srv/site", "dangling/../../etc/z", { refused: "unresolvable" });
			yield* both("/srv/site", "chain", { refused: "unresolvable" });
			// Fail closed: a target inside the base is not proved by a link that does not resolve.
			yield* both("/srv/site", "inner-dangling", { refused: "unresolvable" });
		}),
	);

	// Absence must be proved: a `NotFound` real path whose presence probe fails
	// is not taken as "nothing here".
	it.effect("refuses an absent segment whose presence cannot be checked", () =>
		Effect.gen(function* () {
			yield* both("/srv/site", "ghost", { refused: "unresolvable" });
			yield* both("/srv/site", "ghost/x", { refused: "unresolvable" });
		}),
	);

	// A broken trusted base is the caller's problem, not the candidate's: the two
	// failures carry different reasons, so a caller can tell them apart.
	it.effect("refuses a base that cannot be resolved as baseUnresolvable, not unresolvable", () =>
		Effect.gen(function* () {
			yield* both("/dangling-base", "a", { refused: "baseUnresolvable" });
			yield* both(LOCKED, "a", { refused: "baseUnresolvable" });
			yield* both(GHOST, "a", { refused: "baseUnresolvable" });
			yield* both("/srv/site/loop", "a", { refused: "baseUnresolvable" });
			yield* both("/dangling-base", ".", { refused: "baseUnresolvable" }, { allowBase: true });
			// The control: the same broken path as the CANDIDATE, under a sound base.
			yield* both("/srv/site", "dangling", { refused: "unresolvable" });
			yield* both("/srv/site", "locked/secret", { refused: "unresolvable" });
			// A candidate refused before any IO is refused for its own reason first.
			yield* both("/dangling-base", `a${NUL}`, { refused: "nulByte" });
		}),
	);

	it.effect("carries the base's resolution failure as the cause", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(confineReal(LOCKED, "a"));
			assert.strictEqual(error.reason, "baseUnresolvable");
			assert.strictEqual(error.candidate, "a");
			assert.instanceOf(error.cause, PlatformError.PlatformError);
			assert.strictEqual(error.message, 'the path "a" cannot be confined: the base directory could not be resolved');
			const sync = confineRealSync(LOCKED, "a", ops);
			assert.isTrue(Result.isFailure(sync) && (sync.failure.cause as { code?: string }).code === "EACCES");
		}).pipe(Effect.provide(platform)),
	);

	it.effect("carries the dangling link's resolution failure as the cause", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(confineReal("/srv/site", "dangling"));
			assert.strictEqual(error.reason, "unresolvable");
			assert.instanceOf(error.cause, PlatformError.PlatformError);
			const sync = confineRealSync("/srv/site", "dangling", ops);
			assert.isTrue(Result.isFailure(sync) && (sync.failure.cause as { code?: string }).code === "ENOENT");
		}).pipe(Effect.provide(platform)),
	);

	it.effect("resolves a base reached through a link", () =>
		Effect.gen(function* () {
			yield* both("/link/site", "og/card.png", { ok: "/srv/site/og/card.png" });
			yield* both("/link/site", "/srv/site/index.html", { ok: "/srv/site/index.html" });
			yield* both("/link/site", "/link/site-evil/x", { refused: "outside" });
		}),
	);

	it.effect("accepts paths under a base that does not exist yet, lexically", () =>
		Effect.gen(function* () {
			yield* both("/srv/new", "a/b", { ok: "/srv/new/a/b" });
			yield* both("/srv/new", "../site/x", { refused: "outside" });
		}),
	);

	it.effect("treats the filesystem root as a base like any other", () =>
		Effect.gen(function* () {
			yield* both("/", "etc/passwd", { ok: "/etc/passwd" });
			yield* both("/", "/", { refused: "empty" });
		}),
	);

	// The empty-base class: a relative base would resolve against the process
	// working directory. It is wiring, so it dies (throws), never a typed refusal a
	// caller could absorb into "allowed".
	it.effect("dies on a relative base, the empty string included", () =>
		Effect.gen(function* () {
			for (const base of ["", "srv/site", ".", `srv${NUL}`]) {
				const effect = yield* viaEffect(base, "x");
				assert.isTrue("defect" in effect, `confineReal(${JSON.stringify(base)})`);
				assert.deepStrictEqual(viaSync(base, "x"), effect);
			}
		}),
	);
});

// memfs's win32 port takes and answers win32 spellings, `realPath` included
// (`C:\repo\a.txt`, as node's win32 `realpath` does), so it serves as the port as is.
const win32Fs = MemoryFileSystem.syncFileSystem(
	MemoryFileSystem.makeSync({
		"/C:/repo/a.txt": "",
		"/C:/out/s.txt": "",
		"/C:/repo/link": MemoryFileSystem.symlink("/C:/out"),
	}).volume,
	{ pathStyle: "win32" },
);
const win32Ops: WalkerSyncOps = { fileSystem: win32Fs, path: win32 };

describe("confineRealSync on win32 path shapes", () => {
	const cases: ReadonlyArray<readonly [string, Outcome]> = [
		["a.txt", { ok: "C:\\repo\\a.txt" }],
		["sub/../a.txt", { ok: "C:\\repo\\a.txt" }],
		["new\\file", { ok: "C:\\repo\\new\\file" }],
		["link\\s.txt", { refused: "outside" }],
		["link\\..\\out\\s.txt", { refused: "outside" }],
		["D:\\x", { refused: "outside" }],
		["\\\\server\\share\\x", { refused: "outside" }],
		// Driveless rooted: absolute to win32, but on whichever drive the process is on.
		["\\out\\s.txt", { refused: "absolute" }],
		["\\repo\\a.txt", { refused: "absolute" }],
		["/repo/a.txt", { refused: "absolute" }],
		// Drive-relative: not absolute to win32, not relative to the base either.
		["C:x", { refused: "absolute" }],
		["C:", { refused: "absolute" }],
		["C:\\repo", { refused: "empty" }],
		["nul", { refused: "reservedName" }],
		["CON.txt", { refused: "reservedName" }],
		["a.txt::$DATA", { refused: "reservedName" }],
		// win32 trims trailing dots and spaces: `..  ` would be a `..`.
		["..  \\x", { refused: "reservedName" }],
	];
	for (const [candidate, expected] of cases) {
		it(`${JSON.stringify(candidate)}`, () => {
			assert.deepStrictEqual(viaSync("C:\\repo", candidate, win32Ops), expected);
		});
	}

	// `C:` alone is drive-relative, the empty base names no drive at all, and a
	// driveless `\\repo` names the current drive's root.
	it("dies on a drive-relative or empty base", () => {
		for (const base of ["C:", "C:repo", "", "\\repo", "/repo", "\\"]) {
			assert.isTrue("defect" in viaSync(base, "a.txt", win32Ops), base);
		}
		// The control: a UNC base names its root, so it is not a defect.
		assert.isFalse("defect" in viaSync("\\\\server\\share", "a.txt", win32Ops));
	});
});
