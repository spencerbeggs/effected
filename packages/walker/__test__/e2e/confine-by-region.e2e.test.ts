// @module-tag e2e
// `confineByRegion` and `confineByRegionSync` over real links in a real
// temporary directory: one table, both forms.

import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { NodeSyncFileSystem } from "@effected/memfs/node-sync";
import { Effect, Result } from "effect";
import type { RegionEscapeError, RegionPath } from "../../src/ConfineByRegion.js";
import { confineByRegion, confineByRegionSync } from "../../src/ConfineByRegion.js";
import { confineRealSync } from "../../src/ConfineReal.js";
import { nodeWalkerSyncOps } from "../../src/node-sync.js";

const SHARP = String.fromCodePoint(0xdf);
const CAPITAL_SHARP = String.fromCodePoint(0x1e9e);

const answerOf = (result: Result.Result<RegionPath, RegionEscapeError>): unknown =>
	Result.isSuccess(result)
		? result.success
		: { reason: result.failure.reason, region: result.failure.region, link: result.failure.link };

/** Where `target` leads, which both forms must agree on; a defect throws. Regions are `name: path`. */
const run = (target: string, regions: Readonly<Record<string, string>>): unknown => {
	const options = { regions: Object.entries(regions).map(([name, real]) => ({ name, real })) };
	const sync = answerOf(confineByRegionSync(target, options, nodeWalkerSyncOps));
	const effect = Effect.runSync(
		Effect.result(confineByRegion(target, options)).pipe(Effect.provide(NodeSyncFileSystem.layerWithPath)),
	);
	assert.deepStrictEqual(answerOf(effect), sync, target);
	return sync;
};

/** A temporary tree: a text for a link, `undefined` for a file. */
const withTree = (entries: Readonly<Record<string, string | undefined>>, f: (root: string) => void): void => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "walker-e2e-")));
	try {
		for (const [path, text] of Object.entries(entries)) {
			mkdirSync(dirname(join(root, path)), { recursive: true });
			if (text === undefined) writeFileSync(join(root, path), "");
			else symlinkSync(text, join(root, path));
		}
		f(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
};

const MOUNTED = {
	"base/own/secret.md": undefined,
	"base/region/real/r.md": undefined,
	"base/region/stay": "real",
	"base/region/leaves.md": "../own/secret.md",
	"base/via.md": "region/leaves.md",
	"base/mine": "../outside",
	"outside/o.md": undefined,
};
const leaves = (link: string, region: string) => ({ reason: "leaves", region, link });
const found = (real: string, ...within: ReadonlyArray<string>) => ({ real, exists: true, within });

describe.skipIf(process.platform === "win32")("confineByRegion over real links", () => {
	it("holds a region's links to the region, and only those", () => {
		withTree(MOUNTED, (root) => {
			const base = join(root, "base");
			const region = join(base, "region");
			assert.deepStrictEqual(run(join(region, "leaves.md"), { region }), leaves(join(region, "leaves.md"), "region"));
			assert.deepStrictEqual(run(join(base, "via.md"), { region }), leaves(join(region, "leaves.md"), "region"));
			assert.deepStrictEqual(run(join(region, "stay", "new.md"), { region }), {
				real: join(region, "real", "new.md"),
				exists: false,
				within: ["region"],
			});
			assert.deepStrictEqual(run(join(base, "mine", "o.md"), { region }), found(join(root, "outside", "o.md")));
			// `confineReal` asks another question: both of its answers differ.
			assert.isTrue(Result.isSuccess(confineRealSync(base, "via.md", nodeWalkerSyncOps)));
			assert.isTrue(Result.isFailure(confineRealSync(base, "mine/o.md", nodeWalkerSyncOps)));
		});
	});

	it("recognises a region given by a path through a link, and refuses a region that is one", () => {
		withTree({ ...MOUNTED, alias: "base", "base/linked": "region" }, (root) => {
			const evil = join(root, "base", "region", "leaves.md");
			assert.deepStrictEqual(run(evil, { r: join(root, "alias", "region") }), leaves(evil, "r"));
			const linked = join(root, "base", "linked");
			assert.deepStrictEqual(run(evil, { r: linked }), { reason: "unresolvable", region: "r", link: linked });
			// The path of this one runs through a file.
			const region = join(root, "base", "region");
			assert.deepStrictEqual(run(evil, { region, r: join(root, "outside", "o.md", "x") }), leaves(evil, "region"));
		});
	});

	it("recognises a region under another case where the filesystem ignores case", (context) => {
		withTree(
			{
				"own/secret": undefined,
				"p/Mounts/evil": "../../own/secret",
				"p/Mounts/inner/x": undefined,
				"a/B/c/f": undefined,
				"a/toC": "b/c/f",
			},
			(root) => {
				if (!existsSync(join(root, "OWN"))) return context.skip();
				const at = (path: string) => join(root, path);
				assert.deepStrictEqual(run(at("p/MOUNTS/evil"), { m: at("p/Mounts") }), leaves(at("p/MOUNTS/evil"), "m"));
				const nested = { m: at("p/Mounts"), i: at("p/mounts/inner") };
				assert.deepStrictEqual(run(at("p/Mounts/inner/../evil"), nested), leaves(at("p/Mounts/evil"), "m"));
				assert.deepStrictEqual(run(at("a/toC"), { a: at("a"), b: at("A/b") }), found(at("a/b/c/f"), "a", "b"));
			},
		);
	});

	it("recognises a region whose name folds to more than one letter", (context) => {
		withTree(
			{
				"own/secret": undefined,
				mine: `o/stra${CAPITAL_SHARP}e/evil`,
				[`o/stra${SHARP}e/evil`]: "../../own/secret",
				[`o/stra${SHARP}e/up`]: "../private.md",
				"o/private.md": undefined,
				"o/in": `stra${CAPITAL_SHARP}e/up`,
			},
			(root) => {
				const walked = join(root, "o", `stra${CAPITAL_SHARP}e`);
				if (!existsSync(walked)) return context.skip();
				const regions = { o: join(root, "o"), s: join(root, "o", `stra${SHARP}e`) };
				assert.deepStrictEqual(run(join(root, "mine"), regions), leaves(join(walked, "evil"), "s"));
				assert.deepStrictEqual(run(join(root, "o", "in"), regions), leaves(join(walked, "up"), "s"));
			},
		);
	});

	// macOS shows the data volume at `/` through firmlinks, which are no links:
	// one directory, two paths, and nothing on the way says so.
	it.skipIf(process.platform !== "darwin")("recognises a region through a firmlink", (context) => {
		withTree(MOUNTED, (root) => {
			const data = join("/System/Volumes/Data", root);
			if (!existsSync(data)) return context.skip();
			const region = join(root, "base", "region");
			const other = join(data, "base", "region");
			assert.deepStrictEqual(run(join(other, "leaves.md"), { region }), leaves(join(other, "leaves.md"), "region"));
			assert.deepStrictEqual(
				run(join(region, "leaves.md"), { region: other }),
				leaves(join(region, "leaves.md"), "region"),
			);
			symlinkSync(join(other, "real"), join(region, "round"));
			assert.deepStrictEqual(run(join(region, "round"), { region }), found(join(other, "real"), "region"));
		});
	});

	it("reports a volume root's inode exactly", (context) => {
		const root = "/System/Volumes/Data";
		if (!existsSync(root)) return context.skip();
		const { ino } = nodeWalkerSyncOps.fileSystem.lstat(root);
		assert.isTrue(typeof ino === "bigint" || Number.isSafeInteger(ino));
	});

	it.skipIf(process.getuid?.() === 0)("refuses an unreadable directory of a region", () => {
		withTree(MOUNTED, (root) => {
			const region = join(root, "base", "region");
			const real = join(region, "real");
			for (const locked of [real, region]) {
				chmodSync(locked, 0);
				try {
					assert.deepStrictEqual(run(join(locked, "x"), { region }), {
						reason: "unreadable",
						region: "region",
						link: join(locked, "x"),
					});
				} finally {
					chmodSync(locked, 0o755);
				}
			}
		});
	});
});
