// Confinement by region. Every case runs through BOTH forms over one memfs
// volume, faults mirrored, and asserts the whole answer or refusal, so parity
// and behaviour are pinned together.

import { posix, win32 } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeedEntry } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Cause, Effect, Exit, FileSystem, Layer, Path, PlatformError, Result } from "effect";
import type { ConfineRegion, RegionPath } from "../src/ConfineByRegion.js";
import { RegionEscapeError, confineByRegion, confineByRegionSync } from "../src/ConfineByRegion.js";
import type { WalkerSyncFileSystem, WalkerSyncOps } from "../src/DescendSync.js";

const link = MemoryFileSystem.symlink;
/** A NUL character, spelled so no editor or tool can collapse it. */
const NUL = String.fromCodePoint(0);

/** `/base/region` is mounted; `/base/region/inner` is mounted inside it. */
const TREE: Readonly<Record<string, MemoryFileSystemSeedEntry>> = {
	"/outside/o.md": "",
	"/base/own/secret.md": "",
	"/base/own/into-region": link("../region/real"),
	"/base/own/dangling": link("nowhere"),
	"/base/own/loop": link("loop"),
	"/base/own/locked/x": "",
	"/base/file.txt": "",
	"/base/region/real/r.md": "",
	"/base/region/leaves.md": link("../own/secret.md"),
	"/base/region/dir": link("../own"),
	"/base/region/abs": link("/outside/o.md"),
	"/base/region/abs-stays": link("/base/region/real"),
	"/base/region/stay": link("real"),
	"/base/region/self": link("."),
	"/base/region/stay2": link("stay"),
	"/base/region/leaves2": link("leaves.md"),
	"/base/region/back": link("../own/../region/real"),
	"/base/region/back-through-own": link("../own/into-region"),
	"/base/region/dang": link("nowhere"),
	"/base/region/dang2": link("dang"),
	"/base/region/dang-outside": link("../own/nowhere"),
	"/base/region/dang-up": link("nowhere/../real"),
	"/base/region/under-file": link("real/r.md/x"),
	"/base/region/dang-through-own": link("../own/dangling"),
	"/base/region/loop1": link("loop2"),
	"/base/region/loop2": link("loop1"),
	"/base/region/loop-through-own": link("../own/loop"),
	"/base/region/cross": link("../cross"),
	"/base/region/up-after-link": link("deep/../../own"),
	"/base/region/deep": link("real/nested/deep"),
	"/base/region/real/nested/deep/d.md": "",
	"/base/region/up-stays": link("deep/../n.md"),
	"/base/region/real/nested/n.md": "",
	"/base/region/to-bc": link("../regional/x.md"),
	"/base/region/to-other": link("../other/x.md"),
	"/base/region/to-locked-own": link("../own/locked/x"),
	"/base/region/locked/x": "",
	"/base/region/unreadable-link": link("real"),
	"/base/region/top": link("../region"),
	"/base/region/into-inner": link("inner/team"),
	"/base/region/via-inner": link("inner/up/real"),
	"/base/region/inner/team/t.md": "",
	"/base/region/inner/up": link(".."),
	"/base/region/inner/stay": link("team"),
	"/base/region/inner/out": link("/outside"),
	"/base/regional/x.md": "",
	"/base/regional/out": link("/outside"),
	"/base/other/x.md": "",
	"/base/other/out": link("/outside"),
	"/base/via.md": link("region/leaves.md"),
	"/base/mine": link("../outside"),
	"/base/alias": link("region"),
	"/base/up": link("region/.."),
	"/base/up-link": link("alias/../own"),
	"/base/cdang": link("nowhere"),
	"/base/cdang2": link("cdang"),
	"/base/cdang-in": link("region/new.md"),
	"/base/l1": link("l2"),
	"/base/l2": link("l1"),
	"/base/cross": link("region/cross"),
	"/base/linked": link("/real-region"),
	"/base/unreadable-link": link("own"),
	"/real-region/kit/k.md": "",
	"/real-region/out": link("../outside"),
};

const REGION = { name: "region", real: "/base/region" };
const INNER = { name: "inner", real: "/base/region/inner" };
const OTHER = { name: "other", real: "/base/other" };
const REAL_REGION = { name: "linked", real: "/real-region" };
const ALL: ReadonlyArray<ConfineRegion> = [INNER, REGION, OTHER, REAL_REGION];

const LSTAT_DENIED = new Set(["/base/own/locked/x", "/base/region/locked/x"]);
const READLINK_DENIED = new Set(["/base/region/unreadable-link", "/base/unreadable-link"]);

const deny = (method: string, paths: ReadonlySet<string>) => (path: string) =>
	paths.has(path)
		? Effect.fail(
				PlatformError.systemError({
					_tag: "PermissionDenied",
					module: "FileSystem",
					method,
					pathOrDescriptor: path,
				}),
			)
		: undefined;
const denySync = (syscall: string, paths: ReadonlySet<string>) => (path: string) => {
	if (paths.has(path)) throw MemoryFileSystem.errno("EACCES", syscall, path);
	return undefined;
};

const handle = MemoryFileSystem.makeSync(TREE, {
	faults: { lstat: deny("lstat", LSTAT_DENIED), readLink: deny("readLink", READLINK_DENIED) },
});
const syncFs: WalkerSyncFileSystem = handle.withFaults({
	sync: { lstat: denySync("lstat", LSTAT_DENIED), readLink: denySync("readlink", READLINK_DENIED) },
}).sync;
const ops: WalkerSyncOps = { fileSystem: syncFs, path: posix };
const platform = Layer.mergeAll(handle.layer, Path.layer);

/** The volume's `FileSystem` with some methods answering another spelling of the path. */
const respelled = (
	base: Layer.Layer<FileSystem.FileSystem>,
	change: (fs: FileSystem.FileSystem) => Partial<FileSystem.FileSystem>,
): Layer.Layer<FileSystem.FileSystem> =>
	Layer.effect(
		FileSystem.FileSystem,
		Effect.map(FileSystem.FileSystem, (fs) => ({ ...fs, ...change(fs) })),
	).pipe(Layer.provide(base));

interface Refusal {
	readonly reason: string;
	readonly region?: string;
	readonly link: string;
}
type Outcome = RegionPath | Refusal | { readonly defect: string };

const refusalOf = (error: RegionEscapeError): Refusal => ({
	reason: error.reason,
	...(error.region === undefined ? {} : { region: error.region }),
	link: error.link,
});
const defectOf = (error: unknown): Outcome => ({
	defect: error instanceof Error ? error.message.replace(/^Walker\.\w+: /, "") : String(error),
});

const viaEffect = (
	target: string,
	regions: ReadonlyArray<ConfineRegion>,
	layer: Layer.Layer<FileSystem.FileSystem | Path.Path> = platform,
) =>
	Effect.map(Effect.exit(confineByRegion(target, { regions }).pipe(Effect.provide(layer))), (exit): Outcome => {
		if (Exit.isSuccess(exit)) return exit.value;
		const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail");
		if (failure?._tag === "Fail" && failure.error instanceof RegionEscapeError) return refusalOf(failure.error);
		return defectOf(Cause.squash(exit.cause));
	});

const viaSync = (target: string, regions: ReadonlyArray<ConfineRegion>, syncOps: WalkerSyncOps = ops): Outcome => {
	try {
		const result = confineByRegionSync(target, { regions }, syncOps);
		return Result.isSuccess(result) ? result.success : refusalOf(result.failure);
	} catch (error) {
		return defectOf(error);
	}
};

/** Asserts both forms give `expected`. */
const both = (target: string, expected: Outcome, regions: ReadonlyArray<ConfineRegion> = ALL) =>
	Effect.gen(function* () {
		assert.deepStrictEqual(yield* viaEffect(target, regions), expected, `confineByRegion(${target})`);
		assert.deepStrictEqual(viaSync(target, regions), expected, `confineByRegionSync(${target})`);
	});

const at = (real: string, ...within: ReadonlyArray<string>): RegionPath => ({ real, exists: true, within });
const absent = (real: string, ...within: ReadonlyArray<string>): RegionPath => ({ real, exists: false, within });
const refused = (reason: string, link: string, region?: string): Refusal => ({
	reason,
	...(region === undefined ? {} : { region }),
	link,
});

const table = (name: string, rows: ReadonlyArray<readonly [string, string, Outcome]>) =>
	describe(name, () => {
		for (const [label, target, expected] of rows) it.effect(label, () => both(target, expected));
	});

table("a link stored in a region", [
	["stays inside", "/base/region/stay/r.md", at("/base/region/real/r.md", "region")],
	["may name its own directory", "/base/region/self/real", at("/base/region/real", "region")],
	["may end at the region itself", "/base/region/top", at("/base/region", "region")],
	["stays through another of its links", "/base/region/stay2", at("/base/region/real", "region")],
	["stays by an absolute text", "/base/region/abs-stays/r.md", at("/base/region/real/r.md", "region")],
	["leaves for the owner's file", "/base/region/leaves.md", refused("leaves", "/base/region/leaves.md", "region")],
	["leaves as a directory on the way", "/base/region/dir/secret.md", refused("leaves", "/base/region/dir", "region")],
	["leaves by an absolute text", "/base/region/abs", refused("leaves", "/base/region/abs", "region")],
	[
		"leaves through another of its links, which is the one named",
		"/base/region/leaves2",
		refused("leaves", "/base/region/leaves.md", "region"),
	],
	["may step out and back in", "/base/region/back/r.md", at("/base/region/real/r.md", "region")],
	[
		"may pass through the owner's link and end inside",
		"/base/region/back-through-own/r.md",
		at("/base/region/real/r.md", "region"),
	],
	[
		"climbs from the target of a link, not from the link",
		"/base/region/up-stays",
		at("/base/region/real/nested/n.md", "region"),
	],
	[
		"does not fold a parent step after a link",
		"/base/region/up-after-link",
		refused("unresolvable", "/base/region/up-after-link", "region"),
	],
	[
		"leaves for a sibling whose name starts with the region's",
		"/base/region/to-bc",
		refused("leaves", "/base/region/to-bc", "region"),
	],
	["leaves for another region", "/base/region/to-other", refused("leaves", "/base/region/to-other", "region")],
	["dangles", "/base/region/dang", refused("unresolvable", "/base/region/dang", "region")],
	["dangles, with a tail", "/base/region/dang/x", refused("unresolvable", "/base/region/dang", "region")],
	["dangles behind another", "/base/region/dang2", refused("unresolvable", "/base/region/dang", "region")],
	["dangles outside", "/base/region/dang-outside", refused("unresolvable", "/base/region/dang-outside", "region")],
	[
		"passes through a missing directory",
		"/base/region/dang-up",
		refused("unresolvable", "/base/region/dang-up", "region"),
	],
	[
		"uses a file as a directory",
		"/base/region/under-file",
		refused("unresolvable", "/base/region/under-file", "region"),
	],
	[
		"dangles through the owner's link",
		"/base/region/dang-through-own",
		refused("unresolvable", "/base/region/dang-through-own", "region"),
	],
	["loops", "/base/region/loop1", refused("unresolvable", "/base/region/loop1", "region")],
	[
		"enters the owner's loop",
		"/base/region/loop-through-own",
		refused("unresolvable", "/base/region/loop-through-own", "region"),
	],
	["loops across the boundary", "/base/region/cross", refused("unresolvable", "/base/region/cross", "region")],
	[
		"cannot be read",
		"/base/region/unreadable-link/r.md",
		refused("unreadable", "/base/region/unreadable-link", "region"),
	],
	[
		"leads to an unreadable path of the owner's",
		"/base/region/to-locked-own",
		refused("unreadable", "/base/region/to-locked-own", "region"),
	],
]);

table("a link stored in no region", [
	["may lead out of the project", "/base/mine/o.md", at("/outside/o.md")],
	["may lead into a region", "/base/alias/real", at("/base/region/real", "region")],
	["does not hide a region's link behind it", "/base/via.md", refused("leaves", "/base/region/leaves.md", "region")],
	[
		"does not hide one reached by an alias",
		"/base/alias/dir/secret.md",
		refused("leaves", "/base/region/dir", "region"),
	],
	["leads to a region outside the project", "/base/linked/kit/k.md", at("/real-region/kit/k.md", "linked")],
	["does not lift that region's rule", "/base/linked/out/o.md", refused("leaves", "/real-region/out", "linked")],
	["climbs from the real directory it reached", "/base/up", at("/base")],
	["climbs from the target of a link", "/base/up-link/secret.md", at("/base/own/secret.md")],
	["dangles: the answer is where it points", "/base/cdang", absent("/base/nowhere")],
	["dangles, with a tail", "/base/cdang/x", absent("/base/nowhere/x")],
	["dangles behind another", "/base/cdang2/x", absent("/base/nowhere/x")],
	["dangles into a region", "/base/cdang-in", absent("/base/region/new.md", "region")],
	["loops", "/base/l1", refused("unresolvable", "/base/l1")],
	[
		"loops across the boundary: the region's link is named",
		"/base/cross",
		refused("unresolvable", "/base/region/cross", "region"),
	],
	["cannot be read", "/base/unreadable-link/x", refused("unreadable", "/base/unreadable-link")],
]);

table("a path", [
	["with no link", "/base/own/secret.md", at("/base/own/secret.md")],
	["is the filesystem root", "/", at("/")],
	["is a region", "/base/region", at("/base/region", "region")],
	["is in a sibling whose name starts with the region's", "/base/regional/out/o.md", at("/outside/o.md")],
	["is spelled with dots and doubled separators", "/base/./own//../own/secret.md/", at("/base/own/secret.md")],
	["climbs after a link", "/base/mine/../base/own", at("/base/own")],
	["does not exist yet", "/base/new/dir/f.md", absent("/base/new/dir/f.md")],
	["does not exist yet in a region", "/base/region/new/f.md", absent("/base/region/new/f.md", "region")],
	["does not exist yet behind a region's link", "/base/region/stay/new", absent("/base/region/real/new", "region")],
	["uses a file as a directory", "/base/file.txt/x/y", absent("/base/file.txt/x/y")],
	["comes back from a missing segment", "/base/new/../own", at("/base/own")],
	["comes back from below a file", "/base/file.txt/x/../y", absent("/base/file.txt/y")],
	[
		"meets a region's link after a missing segment",
		"/base/new/../region/leaves.md",
		refused("leaves", "/base/region/leaves.md", "region"),
	],
	["cannot be read in a region", "/base/region/locked/x", refused("unreadable", "/base/region/locked/x", "region")],
	["cannot be read outside every region", "/base/own/locked/x", refused("unreadable", "/base/own/locked/x")],
]);

table("nested regions", [
	[
		"name both, the outermost first",
		"/base/region/inner/team/t.md",
		at("/base/region/inner/team/t.md", "region", "inner"),
	],
	[
		"let the outer region's link end in the inner one",
		"/base/region/into-inner/t.md",
		at("/base/region/inner/team/t.md", "region", "inner"),
	],
	[
		"hold the inner region's link to the inner one",
		"/base/region/inner/up/real",
		refused("leaves", "/base/region/inner/up", "inner"),
	],
	[
		"accept the inner region's own link",
		"/base/region/inner/stay/t.md",
		at("/base/region/inner/team/t.md", "region", "inner"),
	],
	[
		"refuse the outer region's link that passes through one leaving the inner one",
		"/base/region/via-inner",
		refused("leaves", "/base/region/inner/up", "inner"),
	],
]);

describe("the regions", () => {
	it.effect("may be none: the path is only resolved", () =>
		Effect.gen(function* () {
			yield* both("/base/region/leaves.md", at("/base/own/secret.md"), []);
			yield* both("/base/region/dang", absent("/base/region/nowhere"), []);
			yield* both("/base/region/loop1", refused("unresolvable", "/base/region/loop1"), []);
		}),
	);

	it.effect("may share a directory: both contain it, and the last one is named", () =>
		Effect.gen(function* () {
			const twins = [REGION, { name: "twin", real: "/base/region" }];
			yield* both("/base/region/real", at("/base/region/real", "region", "twin"), twins);
			yield* both("/base/region/dir", refused("leaves", "/base/region/dir", "twin"), twins);
		}),
	);

	it.effect("may touch, and each holds its own links", () =>
		Effect.gen(function* () {
			yield* both("/base/other/out", refused("leaves", "/base/other/out", "other"));
			yield* both("/base/other/x.md", at("/base/other/x.md", "other"));
		}),
	);

	it.effect("may be the filesystem root, or spelled with a trailing separator", () =>
		Effect.gen(function* () {
			yield* both("/base/region/leaves.md", at("/base/own/secret.md", "root"), [{ name: "root", real: "/" }]);
			yield* both("/base/region/dir", refused("leaves", "/base/region/dir", "r"), [
				{ name: "r", real: "/base/region/" },
			]);
		}),
	);
});

describe("the link limit", () => {
	/** `/c/0 -> 1 -> ... -> n`, a plain file at the end. */
	const chain = (count: number) => {
		const seed: Record<string, MemoryFileSystemSeedEntry> = { [`/c/${count}`]: "" };
		for (let index = 0; index < count; index += 1) seed[`/c/${index}`] = link(String(index + 1));
		return MemoryFileSystem.makeSync(seed);
	};
	it.effect("follows 40 links and refuses the 41st, in a region or not", () =>
		Effect.gen(function* () {
			const c = { name: "c", real: "/c" };
			for (const [count, regions, expected] of [
				[40, [], at("/c/40")],
				[41, [], refused("unresolvable", "/c/40")],
				[40, [c], at("/c/40", "c")],
				[41, [c], refused("unresolvable", "/c/40", "c")],
			] as const) {
				const volume = chain(count);
				const layer = Layer.mergeAll(volume.layer, Path.layer);
				assert.deepStrictEqual(yield* viaEffect("/c/0", regions, layer), expected);
				assert.deepStrictEqual(viaSync("/c/0", regions, { fileSystem: volume.sync, path: posix }), expected);
			}
		}),
	);
});

describe("input that names nothing", () => {
	it.effect("refuses a link whose text is empty", () =>
		Effect.gen(function* () {
			const volume = MemoryFileSystem.makeSync({ "/base/empty": link("x") });
			const layer = Layer.mergeAll(
				respelled(volume.layer, () => ({ readLink: () => Effect.succeed("") })),
				Path.layer,
			);
			const fileSystem: WalkerSyncFileSystem = { ...volume.sync, readLink: () => "" };
			const expected = refused("unresolvable", "/base/empty");
			assert.deepStrictEqual(yield* viaEffect("/base/empty", [], layer), expected);
			assert.deepStrictEqual(viaSync("/base/empty", [], { fileSystem, path: posix }), expected);
		}),
	);

	it.effect("refuses a NUL character before any filesystem access", () =>
		Effect.gen(function* () {
			const target = `/base/${NUL}x`;
			const expected = refused("unresolvable", target);
			const dying = Layer.mergeAll(MemoryFileSystem.layerDying, Path.layer);
			assert.deepStrictEqual(yield* viaEffect(target, ALL, dying), expected);
			assert.deepStrictEqual(viaSync(target, ALL), expected);
		}),
	);

	it.effect("dies on a relative target or a relative region", () =>
		Effect.gen(function* () {
			for (const [target, regions] of [
				["base/own", ALL],
				["", ALL],
				["/base/own", [{ name: "r", real: "base" }]],
				["/base/own", [{ name: "r", real: "" }]],
				["/base/own", [{ name: "r", real: `/base${NUL}` }]],
			] as const) {
				const effect = yield* viaEffect(target, regions);
				assert.isTrue("defect" in effect, target);
				assert.deepStrictEqual(viaSync(target, regions), effect);
			}
		}),
	);

	it("dies on a port that cannot read a link", () => {
		const { readLink: _, ...without } = syncFs;
		const outcome = viaSync("/base/own", ALL, { fileSystem: without, path: posix });
		assert.deepStrictEqual(outcome, { defect: "the file system port must supply readLink" });
	});
});

describe("RegionEscapeError", () => {
	it.effect("carries the target, the failure as its cause, and quotes what it names", () =>
		Effect.gen(function* () {
			const locked = yield* Effect.flip(confineByRegion("/base/region/locked/x", { regions: ALL }));
			assert.strictEqual(locked.target, "/base/region/locked/x");
			assert.instanceOf(locked.cause, PlatformError.PlatformError);
			assert.strictEqual(
				locked.message,
				'the path "/base/region/locked/x" cannot be followed: "/base/region/locked/x" of region "region" cannot be read',
			);
			const dangling = yield* Effect.flip(confineByRegion("/base/region/dang", { regions: ALL }));
			assert.instanceOf(dangling.cause, PlatformError.PlatformError);
			const leaves = yield* Effect.flip(confineByRegion("/base/via.md", { regions: ALL }));
			assert.isUndefined(leaves.cause);
			assert.strictEqual(
				leaves.message,
				'the path "/base/via.md" cannot be followed: the link "/base/region/leaves.md" of region "region" leads out of it',
			);
			const own = yield* Effect.flip(confineByRegion("/base/l1", { regions: ALL }));
			assert.strictEqual(own.message, 'the path "/base/l1" cannot be followed: "/base/l1" cannot be resolved');
			const sync = confineByRegionSync("/base/region/locked/x", { regions: ALL }, ops);
			assert.isTrue(Result.isFailure(sync) && (sync.failure.cause as { code?: string }).code === "EACCES");
		}).pipe(Effect.provide(platform)),
	);
});

// A filesystem that ignores case answers `/base/REGION` for `/base/region`, and
// `realPath` need not correct the spelling. The region must still be recognised.
describe("a region reached under another spelling", () => {
	const seed = {
		"/base/region/real/r.md": "",
		"/base/region/out": link("/outside"),
		"/outside/o.md": "",
		"/base/alias": link("REGION/out"),
	};
	const volume = MemoryFileSystem.makeSync(seed);
	const lower = (path: string) => path.toLowerCase();
	const ignoresCase = Layer.mergeAll(
		respelled(volume.layer, (fs) => ({
			lstat: (path) => fs.lstat(lower(path)),
			readLink: (path) => fs.readLink(lower(path)),
		})),
		Path.layer,
	);
	const port = (identified: boolean, fold = lower): WalkerSyncFileSystem => ({
		...volume.sync,
		lstat: (path) => {
			const stats = volume.sync.lstat(fold(path));
			const ino = 1 + Object.keys(seed).findIndex((key) => `${key}/`.startsWith(`${fold(path)}/`));
			return {
				isFile: () => stats.isFile(),
				isDirectory: () => stats.isDirectory(),
				isSymbolicLink: () => stats.isSymbolicLink(),
				mtimeMs: stats.mtimeMs,
				size: stats.size,
				...(identified ? { dev: 1, ino } : {}),
			};
		},
		readLink: (path) => volume.sync.readLink(fold(path)),
	});
	const regions = [REGION];

	it.effect("is recognised by its identity, and answered as the caller spelled it", () =>
		Effect.gen(function* () {
			const rows: ReadonlyArray<readonly [string, Outcome]> = [
				["/base/REGION/real/r.md", at("/base/region/real/r.md", "region")],
				["/BASE/Region/new", absent("/base/region/new", "region")],
				["/base/REGION/out/o.md", refused("leaves", "/base/region/out", "region")],
				["/base/alias", refused("leaves", "/base/region/out", "region")],
			];
			for (const [target, expected] of rows) {
				assert.deepStrictEqual(yield* viaEffect(target, regions, ignoresCase), expected, target);
				assert.deepStrictEqual(viaSync(target, regions, { fileSystem: port(true), path: posix }), expected, target);
			}
		}),
	);

	it("is refused when the port cannot tell the two apart", () => {
		assert.deepStrictEqual(
			viaSync("/base/REGION/out", regions, { fileSystem: port(false), path: posix }),
			refused("unresolvable", "/base/REGION", "region"),
		);
	});

	it.effect("is refused when the region cannot be read, so nothing tells the two apart", () =>
		Effect.gen(function* () {
			const denied = new Set(["/base/region"]);
			const layer = Layer.mergeAll(
				respelled(volume.layer, (fs) => ({
					lstat: (path) => deny("lstat", denied)(path) ?? fs.lstat(lower(path)),
					readLink: (path) => fs.readLink(lower(path)),
				})),
				Path.layer,
			);
			const expected = refused("unreadable", "/base/REGION", "region");
			assert.deepStrictEqual(yield* viaEffect("/base/REGION/out", regions, layer), expected);
			const fileSystem: WalkerSyncFileSystem = {
				...port(true),
				lstat: (path) => denySync("lstat", denied)(path) ?? port(true).lstat(path),
			};
			assert.deepStrictEqual(viaSync("/base/REGION/out", regions, { fileSystem, path: posix }), expected);
		}),
	);

	it.effect("is another directory where case counts", () =>
		Effect.gen(function* () {
			const sensitive = MemoryFileSystem.makeSync({ ...seed, "/base/REGION/out": link("/outside") });
			const layer = Layer.mergeAll(sensitive.layer, Path.layer);
			assert.deepStrictEqual(yield* viaEffect("/base/REGION/out/o.md", regions, layer), at("/outside/o.md"));
			// The region does not exist: nothing to be mistaken for.
			const gone = MemoryFileSystem.makeSync({ "/base/REGION/out": link("/outside"), "/outside/o.md": "" });
			const only = Layer.mergeAll(gone.layer, Path.layer);
			assert.deepStrictEqual(yield* viaEffect("/base/REGION/out/o.md", regions, only), at("/outside/o.md"));
		}),
	);
});

// memfs's win32 port takes and answers win32 spellings, `C:\repo\a.txt`.
describe("win32 paths, through the injected Path", () => {
	const volume = MemoryFileSystem.makeSync({
		"/C:/repo/own/s.txt": "",
		"/C:/repo/shared/kit/k.txt": "",
		"/C:/repo/shared/stay": link("kit"),
		"/C:/repo/shared/back": link("..\\shared\\kit"),
		"/C:/repo/shared/forward": link("../shared/kit"),
		"/C:/repo/shared/out": link("..\\own"),
		"/C:/repo/shared/abs": link("C:\\repo\\own"),
		"/C:/repo/shared/abs-stays": link("C:\\repo\\shared\\kit"),
		"/C:/repo/shared/drive": link("D:\\x"),
		"/C:/repo/shared/drive-relative": link("C:own"),
		"/C:/repo/shared/rooted": link("\\repo\\shared\\kit"),
		"/C:/repo/shared/device": link("nul"),
		"/C:/repo/shared/stream": link("kit::$DATA"),
		"/C:/repo/shared/verbatim": link("\\\\?\\C:\\repo\\shared\\kit"),
		"/C:/repo/mine": link("shared\\out"),
		"/C:/repo/rooted": link("\\repo\\shared\\out"),
		"/C:/repo/gone-drive": link("D:\\x\\y"),
		"/C:/repo/verbatim": link("\\\\?\\C:\\repo\\shared\\out"),
	});
	const win32Fs = MemoryFileSystem.syncFileSystem(volume.volume, { pathStyle: "win32" });
	const win32Ops: WalkerSyncOps = { fileSystem: win32Fs, path: win32 };
	const posixOf = (path: string) => `/${path.replaceAll("\\", "/")}`;
	const win32Path = Layer.effect(
		Path.Path,
		Effect.map(Path.Path, (path) => ({
			...path,
			sep: "\\",
			join: win32.join,
			dirname: win32.dirname,
			resolve: win32.resolve,
			isAbsolute: win32.isAbsolute,
		})),
	).pipe(Layer.provide(Path.layer));
	const win32Layer = Layer.mergeAll(
		respelled(volume.layer, (fs) => ({
			lstat: (path) => fs.lstat(posixOf(path)),
			readLink: (path) => fs.readLink(posixOf(path)),
			realPath: (path) => Effect.map(fs.realPath(posixOf(path)), (real) => win32.resolve(`${real.slice(1)}\\`)),
		})),
		win32Path,
	);
	const regions = [{ name: "shared", real: "C:\\repo\\shared" }];
	const S = "C:\\repo\\shared";
	const rows: ReadonlyArray<readonly [string, Outcome]> = [
		["C:\\repo\\own\\s.txt", at("C:\\repo\\own\\s.txt")],
		["C:/repo/own/s.txt", at("C:\\repo\\own\\s.txt")],
		["C:\\", at("C:\\")],
		[`${S}\\stay\\k.txt`, at(`${S}\\kit\\k.txt`, "shared")],
		[`${S}\\back`, at(`${S}\\kit`, "shared")],
		[`${S}\\forward`, at(`${S}\\kit`, "shared")],
		[`${S}\\abs-stays`, at(`${S}\\kit`, "shared")],
		[`${S}\\out\\s.txt`, refused("leaves", `${S}\\out`, "shared")],
		[`${S}\\abs`, refused("leaves", `${S}\\abs`, "shared")],
		["C:\\repo\\mine", refused("leaves", `${S}\\out`, "shared")],
		[`${S}\\drive`, refused("unresolvable", `${S}\\drive`, "shared")],
		[`${S}\\drive-relative`, refused("unresolvable", `${S}\\drive-relative`, "shared")],
		[`${S}\\rooted`, refused("unresolvable", `${S}\\rooted`, "shared")],
		[`${S}\\device`, refused("unresolvable", `${S}\\device`, "shared")],
		[`${S}\\stream`, refused("unresolvable", `${S}\\stream`, "shared")],
		[`${S}\\verbatim`, refused("unresolvable", `${S}\\verbatim`, "shared")],
		// A device spelling would pass the region unrecognised, so nobody may use one.
		["C:\\repo\\rooted", refused("unresolvable", "C:\\repo\\rooted")],
		["C:\\repo\\verbatim", refused("unresolvable", "C:\\repo\\verbatim")],
		["\\\\?\\C:\\repo\\own", refused("unresolvable", "\\\\?\\C:\\repo\\own")],
		["C:\\repo\\gone-drive\\z", absent("D:\\x\\y\\z")],
		["D:\\", absent("D:\\")],
		["D:\\..", absent("D:\\")],
		["D:\\..\\x", absent("D:\\x")],
		["C:\\repo\\nul", refused("unresolvable", "C:\\repo\\nul")],
		["C:\\repo\\a.txt::$DATA", refused("unresolvable", "C:\\repo\\a.txt::$DATA")],
		["C:\\repo\\.. \\x", refused("unresolvable", "C:\\repo\\.. \\x")],
	];
	for (const [target, expected] of rows) {
		it.effect(target, () =>
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* viaEffect(target, regions, win32Layer), expected, "confineByRegion");
				assert.deepStrictEqual(viaSync(target, regions, win32Ops), expected, "confineByRegionSync");
			}),
		);
	}

	it.effect("recognises a region that is a drive, in either case of its letter", () =>
		Effect.gen(function* () {
			const drive = [{ name: "drive", real: "c:\\" }];
			assert.deepStrictEqual(yield* viaEffect("C:\\", drive, win32Layer), at("c:\\", "drive"));
			assert.deepStrictEqual(viaSync("C:\\", drive, win32Ops), at("c:\\", "drive"));
		}),
	);

	it.effect("refuses a drive whose root cannot be read", () =>
		Effect.gen(function* () {
			const denied = new Set(["C:\\"]);
			const layer = Layer.mergeAll(
				respelled(volume.layer, (fs) => ({ realPath: (path) => deny("realPath", denied)(path) ?? fs.realPath(path) })),
				win32Path,
			);
			const fileSystem: WalkerSyncFileSystem = {
				...win32Fs,
				realPath: (path) => denySync("realpath", denied)(path) ?? win32Fs.realPath(path),
			};
			const expected = refused("unreadable", "C:\\");
			assert.deepStrictEqual(yield* viaEffect("C:\\repo", regions, layer), expected);
			assert.deepStrictEqual(viaSync("C:\\repo", regions, { fileSystem, path: win32 }), expected);
		}),
	);

	it.effect("takes a region spelled with forward slashes", () =>
		Effect.gen(function* () {
			const forward = [{ name: "shared", real: "C:/repo/shared/" }];
			const expected = refused("leaves", `${S}\\out`, "shared");
			assert.deepStrictEqual(yield* viaEffect(`${S}\\out`, forward, win32Layer), expected);
			assert.deepStrictEqual(viaSync(`${S}\\out`, forward, win32Ops), expected);
		}),
	);

	it("dies on a path that names no drive, and on a region spelled as a device path", () => {
		for (const target of ["C:x", "\\repo", "/repo", "repo"]) {
			assert.isTrue("defect" in viaSync(target, regions, win32Ops), target);
			assert.isTrue("defect" in viaSync("C:\\repo", [{ name: "r", real: target }], win32Ops), target);
		}
		assert.isTrue("defect" in viaSync("C:\\repo", [{ name: "r", real: "\\\\?\\C:\\repo" }], win32Ops));
	});
});
