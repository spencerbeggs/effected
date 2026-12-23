// The prepared form of `confineByRegion`. That it gives the same answers is
// the property test's to show; this file shows what it asks the filesystem,
// and what it does with regions and starts it cannot use.

import { posix } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Exit, FileSystem, Layer, Path, PlatformError, Result } from "effect";
import type { RegionConfinerOptions } from "../src/ConfineByRegion.js";
import { confineByRegionSync, makeRegionConfiner, makeRegionConfinerSync } from "../src/ConfineByRegion.js";
import type { WalkerSyncOps } from "../src/DescendSync.js";

const link = MemoryFileSystem.symlink;
const REGIONS = [{ name: "docs", real: "/home/me/project/mounts/docs" }];
const volume = (options?: Parameters<typeof MemoryFileSystem.makeSync>[1]) =>
	MemoryFileSystem.makeSync(
		{
			"/home/me/project/okf/a.md": "",
			"/home/me/project/okf/b.md": "",
			"/home/me/project/secret.md": "",
			"/home/me/project/mounts/docs/guide.md": "",
			"/home/me/project/mounts/docs/deep/stay": link("../guide.md"),
			"/home/me/project/mounts/docs/deep/out": link("../../../secret.md"),
			"/short": link("/home/me/project"),
		},
		options,
	);

/** The sync form over `handle`, with every path it asks `lstat` for. */
const recorded = (handle: ReturnType<typeof volume>) => {
	const asked: Array<string> = [];
	const ops: WalkerSyncOps = {
		path: posix,
		fileSystem: {
			...handle.sync,
			lstat: (path: string) => {
				asked.push(path);
				return handle.sync.lstat(path);
			},
		},
	};
	/** What `run` asks for, and its answer. */
	const during = <A>(run: () => A) => {
		asked.length = 0;
		const value = run();
		return { value, asked: [...asked] };
	};
	return { ops, during };
};

const okAt = (real: string, within: ReadonlyArray<string> = []) => Result.succeed({ real, exists: true, within });

describe("makeRegionConfinerSync", () => {
	it("asks only for what lies below a starting directory", () => {
		const { ops, during } = recorded(volume());
		const confine = makeRegionConfinerSync({ regions: [], from: ["/home/me/project"] }, ops);
		const { value, asked } = during(() => confine("/home/me/project/okf"));
		assert.deepStrictEqual(value, okAt("/home/me/project/okf"));
		assert.deepStrictEqual(asked, ["/home/me/project/okf"]);
	});

	it("looks the regions up once, however many paths it is asked", () => {
		const { ops, during } = recorded(volume());
		const made = during(() => makeRegionConfinerSync({ regions: REGIONS }, ops));
		assert.include(made.asked, "/home/me/project/mounts/docs");
		const { asked } = during(() => {
			made.value("/home/me/project/okf/a.md");
			made.value("/home/me/project/okf/b.md");
		});
		assert.isFalse(
			asked.some((path) => path.startsWith("/home/me/project/mounts")),
			asked.join(" "),
		);
	});

	it("starts at the deepest directory that spells the start of the path", () => {
		const { ops, during } = recorded(volume());
		const from = ["/home", "/home/me/project/okf", "/home/me"];
		const confine = makeRegionConfinerSync({ regions: [], from }, ops);
		assert.deepStrictEqual(during(() => confine("/home/me/project/okf/a.md")).asked, ["/home/me/project/okf/a.md"]);
		assert.deepStrictEqual(during(() => confine("/home/me/project")).asked, ["/home/me/project"]);
		assert.deepStrictEqual(during(() => confine("/home/me/project/okf")).asked, []);
	});

	it("does not take a name that only begins like a start for it", () => {
		const handle = MemoryFileSystem.makeSync({ "/a/b/x": "", "/a/bc/x": "" });
		const { ops } = recorded(handle);
		const confine = makeRegionConfinerSync({ regions: [], from: ["/a/b"] }, ops);
		assert.deepStrictEqual(confine("/a/bc/x"), okAt("/a/bc/x"));
	});

	it("knows the regions above and at a starting directory, reached by a link too", () => {
		const { ops, during } = recorded(volume());
		const from = ["/short/mounts/docs/deep"];
		const confine = makeRegionConfinerSync({ regions: REGIONS, from }, ops);
		assert.deepStrictEqual(
			during(() => confine("/short/mounts/docs/deep/stay")).value,
			okAt("/home/me/project/mounts/docs/guide.md", ["docs"]),
		);
		const { value, asked } = during(() => confine("/short/mounts/docs/deep/out"));
		assert.isTrue(Result.isFailure(value));
		if (Result.isFailure(value)) {
			assert.deepStrictEqual(
				[value.failure.reason, value.failure.region, value.failure.link],
				["leaves", "docs", "/home/me/project/mounts/docs/deep/out"],
			);
		}
		assert.notInclude(asked, "/short");
	});

	it("walks from the root for a start that leads nowhere, is a file or is refused", () => {
		const { ops } = recorded(volume());
		const docs = "/home/me/project/mounts/docs";
		const from = ["/gone", "/home/me/project/secret.md", `${docs}/deep/out`, `/nul${String.fromCodePoint(0)}`];
		const confine = makeRegionConfinerSync({ regions: REGIONS, from }, ops);
		for (const target of [...from, "/gone/x", "/home/me/project/secret.md/x", `${docs}/deep/out/x`]) {
			assert.deepStrictEqual(confine(target), confineByRegionSync(target, { regions: REGIONS }, ops), target);
		}
	});

	it.effect("reads what lies below a start on every call", () => {
		const handle = volume();
		const { ops } = recorded(handle);
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const confine = makeRegionConfinerSync({ regions: [], from: ["/home/me/project"] }, ops);
			const target = "/home/me/project/okf/new.md";
			assert.deepStrictEqual(confine(target), Result.succeed({ real: target, exists: false, within: [] }));
			yield* fs.writeFileString(target, "");
			assert.deepStrictEqual(confine(target), okAt(target));
		}).pipe(Effect.provide(handle.layer));
	});

	it.effect("does not remember that a start was missing", () => {
		const handle = volume();
		const { ops } = recorded(handle);
		return Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const later = "/home/me/project/later";
			const confine = makeRegionConfinerSync({ regions: [], from: [later] }, ops);
			yield* fs.makeDirectory(later);
			assert.deepStrictEqual(confine(later), okAt(later));
		}).pipe(Effect.provide(handle.layer));
	});

	it("refuses every path when a region cannot be used, as the single call does", () => {
		const { ops, during } = recorded(volume());
		const regions = [{ name: "linked", real: "/short" }];
		const confine = makeRegionConfinerSync({ regions, from: ["/home/me/project"] }, ops);
		const target = "/home/me/project/okf";
		const { value, asked } = during(() => confine(target));
		assert.deepStrictEqual(value, confineByRegionSync(target, { regions }, ops));
		assert.isTrue(Result.isFailure(value));
		assert.deepStrictEqual(asked, []);
	});

	it("throws on a relative region, start or target, and on a port that cannot read a link", () => {
		const { ops } = recorded(volume());
		const make = (options: RegionConfinerOptions) => () => makeRegionConfinerSync(options, ops);
		assert.throws(make({ regions: [{ name: "r", real: "docs" }] }), /a region's real must be an absolute path/);
		assert.throws(make({ regions: [], from: ["okf"] }), /a start must be an absolute path, received "okf"/);
		assert.throws(() => make({ regions: [] })()("okf"), /target must be an absolute path, received "okf"/);
		const { readLink: _, ...fileSystem } = ops.fileSystem;
		assert.throws(() => makeRegionConfinerSync({ regions: [] }, { ...ops, fileSystem }), /must supply readLink/);
	});
});

describe("makeRegionConfiner", () => {
	const DENIED = "/home/me/project/okf/a.md";
	const denied = volume({
		faults: {
			lstat: (path) =>
				path === DENIED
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
	const platform = Layer.mergeAll(denied.layer, Path.layer);

	it.effect("answers with the file system it was made with, and needs none after", () =>
		Effect.gen(function* () {
			const confine = yield* makeRegionConfiner({ regions: REGIONS, from: ["/short"] }).pipe(Effect.provide(platform));
			assert.deepStrictEqual(yield* confine("/short/okf"), {
				real: "/home/me/project/okf",
				exists: true,
				within: [],
			});
			const left = yield* Effect.flip(confine("/short/mounts/docs/deep/out"));
			assert.deepStrictEqual([left.reason, left.region], ["leaves", "docs"]);
			const unread = yield* Effect.flip(confine("/short/okf/a.md"));
			assert.deepStrictEqual([unread.reason, unread.link], ["unreadable", DENIED]);
			assert.instanceOf(unread.cause, PlatformError.PlatformError);
		}),
	);

	it.effect("dies on a relative start", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				makeRegionConfiner({ regions: [], from: ["okf"] }).pipe(Effect.provide(platform)),
			);
			assert.isTrue(Exit.isFailure(exit));
			if (!Exit.isFailure(exit)) return;
			assert.isTrue(exit.cause.reasons.every((reason) => reason._tag === "Die"));
			assert.match(String(exit.cause.reasons[0]?._tag === "Die" && exit.cause.reasons[0].defect), /a start must be/);
		}),
	);
});
