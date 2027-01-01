// Confinement by region. Every case runs through BOTH forms over one memfs
// volume, faults mirrored, and asserts the whole answer or refusal, so parity
// and behaviour are pinned together.

import { posix, win32 } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import type { FileSystem } from "effect";
import { Cause, Effect, Exit, Layer, Path, PlatformError, Result } from "effect";
import * as ConfineByRegion from "../src/ConfineByRegion.js";
import type * as SyncPort from "../src/SyncPort.js";
import type { Identify } from "./regionPorts.js";
import { distinct, portsOver, respelled } from "./regionPorts.js";

const link = MemoryFileSystem.symlink;
/** A NUL character, spelled so no editor or tool can collapse it. */
const NUL = String.fromCodePoint(0);

/** `/base/region` is mounted; `/base/region/inner` is mounted inside it. */
const TREE: Readonly<Record<string, MemoryFileSystem.SeedEntry>> = {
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
	"/base/region/file-up": link("real/r.md/.."),
	"/base/region/file-dot": link("real/r.md/."),
	"/base/region/file-slash": link("real/r.md/"),
	"/base/region/to-file": link("real/r.md"),
	"/base/region/link-slash": link("to-file/"),
	"/base/region/dir-slash": link("real/"),
	"/base/region/dir-dot": link("real/./."),
	"/base/own/file-up": link("../file.txt/.."),
	"/base/own/file-slash": link("../file.txt/"),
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
const ALL: ReadonlyArray<ConfineByRegion.Region> = [INNER, REGION, OTHER, REAL_REGION];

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
const syncFs: SyncPort.FileSystem = handle.withFaults({
	sync: { lstat: denySync("lstat", LSTAT_DENIED), readLink: denySync("readlink", READLINK_DENIED) },
}).sync;
const ops: SyncPort.Ops = { fileSystem: syncFs, path: posix };
const platform = Layer.mergeAll(handle.layer, Path.layer);

interface Refusal {
	readonly reason: string;
	readonly region?: string;
	readonly link: string;
}
type Outcome = ConfineByRegion.RegionPath | Refusal | { readonly defect: string };

const refusalOf = (error: ConfineByRegion.RegionEscapeError): Refusal => ({
	reason: error.reason,
	...(error.region === undefined ? {} : { region: error.region }),
	link: error.link,
});
const defectOf = (error: unknown): Outcome => ({
	defect: error instanceof Error ? error.message.replace(/^Walker\.\w+: /, "") : String(error),
});

const viaEffect = (
	target: string,
	regions: ReadonlyArray<ConfineByRegion.Region>,
	layer: Layer.Layer<FileSystem.FileSystem | Path.Path> = platform,
) =>
	Effect.map(
		Effect.exit(ConfineByRegion.confineByRegion(target, { regions }).pipe(Effect.provide(layer))),
		(exit): Outcome => {
			if (Exit.isSuccess(exit)) return exit.value;
			const failure = exit.cause.reasons.find((reason) => reason._tag === "Fail");
			if (failure?._tag === "Fail" && failure.error instanceof ConfineByRegion.RegionEscapeError)
				return refusalOf(failure.error);
			return defectOf(Cause.squash(exit.cause));
		},
	);

const viaSync = (
	target: string,
	regions: ReadonlyArray<ConfineByRegion.Region>,
	syncOps: SyncPort.Ops = ops,
): Outcome => {
	try {
		const result = ConfineByRegion.confineByRegionSync(target, { regions }, syncOps);
		return Result.isSuccess(result) ? result.success : refusalOf(result.failure);
	} catch (error) {
		return defectOf(error);
	}
};

/** Asserts both forms give `expected`. */
const both = (target: string, expected: Outcome, regions: ReadonlyArray<ConfineByRegion.Region> = ALL) =>
	Effect.gen(function* () {
		assert.deepStrictEqual(yield* viaEffect(target, regions), expected, `confineByRegion(${target})`);
		assert.deepStrictEqual(viaSync(target, regions), expected, `confineByRegionSync(${target})`);
	});

const at = (real: string, ...within: ReadonlyArray<string>): ConfineByRegion.RegionPath => ({
	real,
	exists: true,
	within,
});
const absent = (real: string, ...within: ReadonlyArray<string>): ConfineByRegion.RegionPath => ({
	real,
	exists: false,
	within,
});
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
	["climbs out of a file", "/base/region/file-up/r.md", refused("unresolvable", "/base/region/file-up", "region")],
	[
		"stays at a file as a directory",
		"/base/region/file-dot",
		refused("unresolvable", "/base/region/file-dot", "region"),
	],
	[
		"ends a file with a separator",
		"/base/region/file-slash",
		refused("unresolvable", "/base/region/file-slash", "region"),
	],
	[
		"ends a link to a file with a separator",
		"/base/region/link-slash",
		refused("unresolvable", "/base/region/link-slash", "region"),
	],
	["may end a directory with a separator", "/base/region/dir-slash", at("/base/region/real", "region")],
	["may stay at a directory", "/base/region/dir-dot", at("/base/region/real", "region")],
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
	["climbs out of a file, as a path may", "/base/own/file-up/own", at("/base/own")],
	["ends a file with a separator, as a path may", "/base/own/file-slash", at("/base/file.txt")],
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
	// The path itself is the caller's: a `..` in it is no link, whatever led there.
	["climbs out of a region", "/base/region/self/../own/secret.md", at("/base/own/secret.md")],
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
		const seed: Record<string, MemoryFileSystem.SeedEntry> = { [`/c/${count}`]: "" };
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
			const fileSystem: SyncPort.FileSystem = { ...volume.sync, readLink: () => "" };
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

	it.effect("takes a file used as a directory for absence without asking the port", () =>
		Effect.gen(function* () {
			// A port need not say why it failed, so nothing under the file may be asked for.
			const under = new Set(["/base/file.txt/x", "/base/file.txt/x/y"]);
			const layer = Layer.mergeAll(
				respelled(handle.layer, (fs) => ({ lstat: (path) => deny("lstat", under)(path) ?? fs.lstat(path) })),
				Path.layer,
			);
			const fileSystem: SyncPort.FileSystem = {
				...syncFs,
				lstat: (path) => denySync("lstat", under)(path) ?? syncFs.lstat(path),
			};
			const expected = absent("/base/file.txt/x/y");
			assert.deepStrictEqual(yield* viaEffect("/base/file.txt/x/y", ALL, layer), expected);
			assert.deepStrictEqual(viaSync("/base/file.txt/x/y", ALL, { fileSystem, path: posix }), expected);
		}),
	);

	it.effect("dies on a relative target or a relative region", () =>
		Effect.gen(function* () {
			for (const [target, regions] of [
				["base/own", ALL],
				["", ALL],
				["/base/own", [{ name: "r", real: "base" }]],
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
			const locked = yield* Effect.flip(ConfineByRegion.confineByRegion("/base/region/locked/x", { regions: ALL }));
			assert.strictEqual(locked.target, "/base/region/locked/x");
			assert.instanceOf(locked.cause, PlatformError.PlatformError);
			assert.strictEqual(
				locked.message,
				'the path "/base/region/locked/x" cannot be followed: "/base/region/locked/x" of region "region" cannot be read',
			);
			const dangling = yield* Effect.flip(ConfineByRegion.confineByRegion("/base/region/dang", { regions: ALL }));
			assert.instanceOf(dangling.cause, PlatformError.PlatformError);
			const leaves = yield* Effect.flip(ConfineByRegion.confineByRegion("/base/via.md", { regions: ALL }));
			assert.isUndefined(leaves.cause);
			assert.strictEqual(
				leaves.message,
				'the path "/base/via.md" cannot be followed: the link "/base/region/leaves.md" of region "region" leads out of it',
			);
			const own = yield* Effect.flip(ConfineByRegion.confineByRegion("/base/l1", { regions: ALL }));
			assert.strictEqual(own.message, 'the path "/base/l1" cannot be followed: "/base/l1" cannot be resolved');
			const sync = ConfineByRegion.confineByRegionSync("/base/region/locked/x", { regions: ALL }, ops);
			assert.isTrue(Result.isFailure(sync) && (sync.failure.cause as { code?: string }).code === "EACCES");
		}).pipe(Effect.provide(platform)),
	);
});

/** Lower, upper, lower: `\u1e9e`, `\u00df` and `ss` are one name, as on APFS. */
const foldCase = (path: string) => path.toLowerCase().toUpperCase().toLowerCase();
const SHARP = String.fromCodePoint(0xdf);
const CAPITAL_SHARP = String.fromCodePoint(0x1e9e);

// What a filesystem says of a directory reached under two spellings, and what a
// port says that has no such answer or a wrong one.
const IDENTITIES: Readonly<Record<string, () => Identify>> = {
	"an identity each": distinct,
	"no identity": () => () => undefined,
	"inode 0": () => () => ({ dev: 1, ino: 0 }),
	"one number for everything": () => () => ({ dev: 1, ino: 7 }),
	"one number for all but the root": () => (entry) => (entry === "/" ? { dev: 1, ino: 2 } : { dev: 2, ino: 1 }),
};

interface Layout {
	readonly seed: Readonly<Record<string, MemoryFileSystem.SeedEntry>>;
	readonly regions: ReadonlyArray<ConfineByRegion.Region>;
	/** Each target and its answer under true identities. */
	readonly rows: ReadonlyArray<readonly [string, Outcome]>;
}

const LAYOUTS: Readonly<Record<string, Layout>> = {
	"a case fold that is not one to one": {
		seed: {
			"/own/secret": "",
			[`/o/stra${SHARP}e/evil`]: link("../../own/secret"),
			"/mine": link(`o/stra${CAPITAL_SHARP}e/evil`),
			"/o/in": link(`stra${CAPITAL_SHARP}e/up`),
			[`/o/stra${SHARP}e/up`]: link("../private.md"),
			"/o/private.md": "",
		},
		regions: [
			{ name: "o", real: "/o" },
			{ name: "s", real: `/o/stra${SHARP}e` },
		],
		rows: [
			["/mine", refused("leaves", `/o/stra${CAPITAL_SHARP}e/evil`, "s")],
			["/o/in", refused("leaves", `/o/stra${CAPITAL_SHARP}e/up`, "s")],
		],
	},
	"regions whose spellings disagree": {
		seed: {
			"/own/secret": "",
			"/p/mounts/evil": link("../../own/secret"),
			"/p/mounts/inner/x": "",
			"/p/mounts/inner/evil": link("../y"),
			"/p/mounts/inner/again": link("../../MOUNTS/Inner/x"),
			"/p/mounts/y": "",
			"/p/mounts/c": link("inner/x"),
		},
		regions: [
			{ name: "mounts", real: "/p/Mounts" },
			{ name: "inner", real: "/p/mounts/inner" },
		],
		rows: [
			["/p/Mounts/inner/../evil", refused("leaves", "/p/Mounts/evil", "mounts")],
			["/p/mounts/inner/../evil", refused("leaves", "/p/mounts/evil", "mounts")],
			["/p/Mounts/INNER/evil", refused("leaves", "/p/Mounts/INNER/evil", "inner")],
			["/p/Mounts/c", at("/p/Mounts/inner/x", "mounts", "inner")],
			["/p/mounts/c", at("/p/mounts/inner/x", "mounts", "inner")],
			// Back into the region under a third spelling.
			["/p/mounts/inner/again", at("/p/MOUNTS/Inner/x", "mounts", "inner")],
			["/P/mounts/new", absent("/P/mounts/new", "mounts")],
		],
	},
	"a region reached through a link of its own path": {
		seed: {
			"/own/secret": "",
			"/private/t/r/evil": link("../../../own/secret"),
			"/private/t/r/x": "",
			"/private/t/r/stay": link("/t/r/x"),
			"/t": link("private/t"),
		},
		regions: [{ name: "r", real: "/t/r" }],
		rows: [
			["/t/r/evil", refused("leaves", "/private/t/r/evil", "r")],
			["/private/t/r/evil", refused("leaves", "/private/t/r/evil", "r")],
			["/t/r/x", at("/private/t/r/x", "r")],
			["/private/t/r/stay", at("/private/t/r/x", "r")],
		],
	},
	"two regions spelled apart that are one directory": {
		seed: { "/own/secret": "", "/p/r/x": "", "/p/r/evil": link("../../own/secret") },
		regions: [
			{ name: "one", real: "/p/R" },
			{ name: "two", real: "/P/r" },
		],
		rows: [
			["/p/r/x", at("/p/r/x", "one", "two")],
			["/p/r/evil", refused("leaves", "/p/r/evil", "two")],
		],
	},
};

describe("a region is told by its directory, not by its spelling", () => {
	for (const [name, layout] of Object.entries(LAYOUTS)) {
		for (const [kind, identify] of Object.entries(IDENTITIES)) {
			it.effect(`${name}, ${kind}`, () =>
				Effect.gen(function* () {
					const seed = Object.fromEntries(Object.entries(layout.seed).map(([path, entry]) => [foldCase(path), entry]));
					const ports = portsOver(MemoryFileSystem.makeSync(seed), foldCase, identify());
					for (const [target, expected] of layout.rows) {
						const effect = yield* viaEffect(target, layout.regions, ports.layer);
						assert.deepStrictEqual(viaSync(target, layout.regions, ports.ops), effect, target);
						// With nothing to tell the two spellings apart, a refusal is an answer; anything wider is not.
						if (kind === "an identity each" || !("reason" in effect)) assert.deepStrictEqual(effect, expected, target);
					}
				}),
			);
		}
	}

	it.effect("answers a region spelled as walked where the port has no identity", () =>
		Effect.gen(function* () {
			const { seed, regions, rows } = LAYOUTS["a region reached through a link of its own path"] as Layout;
			for (const identify of Object.values(IDENTITIES)) {
				const ports = portsOver(MemoryFileSystem.makeSync(seed), (path) => path, identify());
				for (const [target, expected] of rows.slice(0, 3)) {
					assert.deepStrictEqual(yield* viaEffect(target, regions, ports.layer), expected, target);
				}
			}
		}),
	);

	it("takes a rounded inode for none, and an exact one for what it is", () => {
		const volume = MemoryFileSystem.makeSync({ "/p/r/out": link("/own"), "/own/x": "" });
		const regions = [{ name: "r", real: "/p/r" }];
		// 2^60 and its neighbours: one `number`, two `bigint`s.
		const large = (entry: string) => 2n ** 60n + BigInt(distinctOf(entry));
		const distinctOf = (entry: string) => ["/", "/p", "/p/r", "/own"].indexOf(entry) + 1;
		const through = (identify: Identify) =>
			viaSync("/p/R/out/x", regions, portsOver(volume, (path) => path.toLowerCase(), identify).ops);
		assert.deepStrictEqual(
			through((entry) => ({ dev: 1, ino: Number(large(entry)) })),
			refused("unresolvable", "/p/R", "r"),
		);
		assert.deepStrictEqual(
			through((entry) => ({ dev: 1n, ino: large(entry) })),
			refused("leaves", "/p/R/out", "r"),
		);
	});

	it("takes inode 0 and a rounded inode for none, so a directory that shares one is no region", () => {
		const volume = MemoryFileSystem.makeSync({ "/p/r/x": "", "/own/far": link("/else"), "/else/x": "" });
		const regions = [{ name: "r", real: "/p/r" }];
		for (const shared of [0, 2 ** 60]) {
			const number = distinct();
			const { ops: numbers } = portsOver(
				volume,
				(path) => path,
				(entry) => (entry === "/p/r" || entry === "/own" ? { dev: 1, ino: shared } : number(entry)),
			);
			assert.deepStrictEqual(viaSync("/own/far/x", regions, numbers), at("/else/x"), String(shared));
			assert.deepStrictEqual(viaSync("/p/r/x", regions, numbers), at("/p/r/x", "r"), String(shared));
		}
	});

	it.effect("never takes a directory for the region because their numbers collide", () =>
		Effect.gen(function* () {
			const volume = MemoryFileSystem.makeSync({
				"/p/r/out": link("../own"),
				"/p/r/x": "",
				"/p/own/secret": "",
				"/q/r/secret": "",
				"/p/r/twin": link("../../q/r"),
			});
			const regions = [{ name: "r", real: "/p/r" }];
			for (const twin of ["/p/own", "/q/r"]) {
				const number = distinct();
				const ports = portsOver(
					volume,
					(path) => path,
					(entry) => number(entry === twin ? "/p/r" : entry),
				);
				for (const target of ["/p/r/out/secret", "/p/r/twin/secret"]) {
					const expected = refused("leaves", target.replace("/secret", ""), "r");
					assert.deepStrictEqual(yield* viaEffect(target, regions, ports.layer), expected, `${twin} ${target}`);
					assert.deepStrictEqual(viaSync(target, regions, ports.ops), expected);
				}
				assert.deepStrictEqual(viaSync("/p/r/x", regions, ports.ops), at("/p/r/x", "r"));
			}
		}),
	);

	it.effect("tells apart two directories where case counts", () =>
		Effect.gen(function* () {
			const volume = MemoryFileSystem.makeSync({ "/p/r/x": "", "/p/R/out": link("/own"), "/own/x": "" });
			const regions = [{ name: "r", real: "/p/r" }];
			const ports = portsOver(volume, (path) => path, distinct());
			assert.deepStrictEqual(yield* viaEffect("/p/R/out/x", regions, ports.layer), at("/own/x"));
			assert.deepStrictEqual(viaSync("/p/R/out/x", regions, ports.ops), at("/own/x"));
		}),
	);
});

describe("a region's own path", () => {
	const volume = MemoryFileSystem.makeSync({
		"/p/r/x": "",
		"/p/link": link("r"),
		"/p/dangling": link("nowhere"),
		"/p/file": "",
		"/p/out": link("/own"),
		"/own/x": "",
	});
	const platformOf = Layer.mergeAll(volume.layer, Path.layer);
	const syncOf: SyncPort.Ops = { fileSystem: volume.sync, path: posix };

	// A mounted tree can commit a link where a tree is mounted inside it, so this is data, never the caller's mistake.
	it.effect("refuses every call when it is a link, whatever the link leads to", () =>
		Effect.gen(function* () {
			for (const real of ["/p/link", "/p/link/", "/p/dangling"]) {
				const regions = [
					{ name: "outer", real: "/p" },
					{ name: "r", real },
				];
				const expected = refused("unresolvable", real.replace(/\/$/, ""), "r");
				for (const target of ["/p/r/x", "/own/x"]) {
					assert.deepStrictEqual(yield* viaEffect(target, regions, platformOf), expected, real);
					assert.deepStrictEqual(viaSync(target, regions, syncOf), expected, real);
				}
			}
		}),
	);

	it.effect("is a defect that says why when the caller alone can have caused it", () =>
		Effect.gen(function* () {
			for (const [real, why] of [
				["p/r", "must be an absolute path"],
				["", "must be an absolute path"],
				["/p/r/../r", 'must not hold a ".." segment'],
				[`/p/r${NUL}`, "must not hold a NUL character"],
			] as const) {
				const expected = { defect: `a region's real ${why}, received ${JSON.stringify(real)}` };
				const regions = [{ name: "r", real }];
				assert.deepStrictEqual(yield* viaEffect("/p/r/x", regions, platformOf), expected);
				assert.deepStrictEqual(viaSync("/p/r/x", regions, syncOf), expected);
			}
		}),
	);

	it.effect("holds nothing when no directory is there: missing, a file, or a path through one", () =>
		Effect.gen(function* () {
			for (const real of ["/p/gone", "/p/file", "/p/file/x", "/p/file/x/y"]) {
				const regions = [{ name: "gone", real }];
				for (const [target, expected] of [
					["/p/out/x", at("/own/x")],
					["/p/gone/x", absent("/p/gone/x")],
					["/p/file", at("/p/file")],
				] as const) {
					assert.deepStrictEqual(yield* viaEffect(target, regions, platformOf), expected, real);
					assert.deepStrictEqual(viaSync(target, regions, syncOf), expected, real);
				}
			}
		}),
	);

	// `/p/R` is a file and `/p/r` a directory: only a volume that minds case can hold both.
	it("is not a like-named directory when it is a file", () => {
		const both = MemoryFileSystem.makeSync({ "/p/r/x": "", "/p/R": "" });
		const outcome = viaSync("/p/r/x", [{ name: "r", real: "/p/R" }], { fileSystem: both.sync, path: posix });
		assert.deepStrictEqual(outcome, at("/p/r/x"));
	});

	it.effect("fails the call when it cannot be read, wherever the target lies", () =>
		Effect.gen(function* () {
			const denied = new Set(["/p/r"]);
			const regions = [{ name: "r", real: "/p/r" }];
			const expected = refused("unreadable", "/p/r", "r");
			const layer = Layer.mergeAll(
				respelled(volume.layer, (fs) => ({ lstat: (path) => deny("lstat", denied)(path) ?? fs.lstat(path) })),
				Path.layer,
			);
			assert.deepStrictEqual(yield* viaEffect("/own/x", regions, layer), expected);
			const fileSystem: SyncPort.FileSystem = {
				...volume.sync,
				lstat: (path) => denySync("lstat", denied)(path) ?? volume.sync.lstat(path),
			};
			assert.deepStrictEqual(viaSync("/own/x", regions, { fileSystem, path: posix }), expected);
			// A port with no identity, so the region's real path is asked for too.
			const unresolved: SyncPort.FileSystem = {
				...volume.sync,
				lstat: (path) => {
					const { dev: _dev, ino: _ino, ...stats } = volume.sync.lstat(path);
					return stats;
				},
				realPath: (path) => denySync("realpath", denied)(path) ?? volume.sync.realPath(path),
			};
			assert.deepStrictEqual(viaSync("/own/x", regions, { fileSystem: unresolved, path: posix }), expected);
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
	const win32Ops: SyncPort.Ops = { fileSystem: win32Fs, path: win32 };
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

	it.effect("walks a substituted drive as the directory it stands for", () =>
		Effect.gen(function* () {
			const substituted = (path: string) => (path === "S:\\" ? S : undefined);
			const layer = Layer.mergeAll(
				respelled(win32Layer, (fs) => ({
					realPath: (path) => {
						const real = substituted(path);
						return real === undefined ? fs.realPath(path) : Effect.succeed(real);
					},
				})),
				win32Path,
			);
			const fileSystem: SyncPort.FileSystem = {
				...win32Fs,
				realPath: (path) => substituted(path) ?? win32Fs.realPath(path),
			};
			for (const [target, expected] of [
				["S:\\stay\\k.txt", at(`${S}\\kit\\k.txt`, "shared")],
				["S:\\out\\s.txt", refused("leaves", `${S}\\out`, "shared")],
			] as const) {
				assert.deepStrictEqual(yield* viaEffect(target, regions, layer), expected);
				assert.deepStrictEqual(viaSync(target, regions, { fileSystem, path: win32 }), expected);
			}
		}),
	);

	it.effect("refuses a drive whose root cannot be read", () =>
		Effect.gen(function* () {
			const denied = new Set(["C:\\"]);
			const layer = Layer.mergeAll(
				respelled(volume.layer, (fs) => ({ realPath: (path) => deny("realPath", denied)(path) ?? fs.realPath(path) })),
				win32Path,
			);
			const fileSystem: SyncPort.FileSystem = {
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
		const device = "\\\\?\\C:\\repo";
		assert.deepStrictEqual(viaSync("C:\\repo", [{ name: "r", real: device }], win32Ops), {
			defect: `a region's real must not be a device path, received ${JSON.stringify(device)}`,
		});
	});
});
