// @module-tag e2e
// `confineByRegionSync` over real links in a real temporary directory, through
// the Node binding.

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
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { confineByRegionSync } from "../../src/ConfineByRegion.js";
import { confineRealSync } from "../../src/ConfineReal.js";
import { nodeWalkerSyncOps } from "../../src/node-sync.js";

const withTree = (f: (base: string, run: (target: string) => unknown) => void): void => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "walker-e2e-")));
	try {
		const base = join(root, "base");
		const region = join(base, "region");
		mkdirSync(join(region, "real"), { recursive: true });
		mkdirSync(join(base, "own"));
		mkdirSync(join(root, "outside"));
		writeFileSync(join(base, "own", "secret.md"), "");
		writeFileSync(join(root, "outside", "o.md"), "");
		symlinkSync("real", join(region, "stay"));
		symlinkSync(join("..", "own", "secret.md"), join(region, "leaves.md"));
		symlinkSync(join("region", "leaves.md"), join(base, "via.md"));
		symlinkSync(join(root, "outside"), join(base, "mine"));
		f(base, (target) => {
			const result = confineByRegionSync(target, { regions: [{ name: "region", real: region }] }, nodeWalkerSyncOps);
			return Result.isSuccess(result)
				? result.success
				: { reason: result.failure.reason, region: result.failure.region, link: result.failure.link };
		});
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
};

describe.skipIf(process.platform === "win32")("confineByRegionSync over node:fs", () => {
	it("holds a region's links to the region, and only those", () => {
		withTree((base, run) => {
			const region = join(base, "region");
			const leaves = { reason: "leaves", region: "region", link: join(region, "leaves.md") };
			assert.deepStrictEqual(run(join(region, "leaves.md")), leaves);
			assert.deepStrictEqual(run(join(base, "via.md")), leaves);
			assert.deepStrictEqual(run(join(region, "stay", "new.md")), {
				real: join(region, "real", "new.md"),
				exists: false,
				within: ["region"],
			});
			assert.deepStrictEqual(run(join(base, "mine", "o.md")), {
				real: join(base, "..", "outside", "o.md"),
				exists: true,
				within: [],
			});
			// `confineReal` asks another question: both of its answers differ.
			assert.isTrue(Result.isSuccess(confineRealSync(base, "via.md", nodeWalkerSyncOps)));
			assert.isTrue(Result.isFailure(confineRealSync(base, "mine/o.md", nodeWalkerSyncOps)));
		});
	});

	it("recognises a region under another case where the filesystem ignores case", (context) => {
		withTree((base, run) => {
			if (!existsSync(join(base, "REGION"))) return context.skip();
			assert.deepStrictEqual(run(join(base, "REGION", "leaves.md")), {
				reason: "leaves",
				region: "region",
				link: join(base, "region", "leaves.md"),
			});
		});
	});

	it.skipIf(process.getuid?.() === 0)("refuses an unreadable directory of a region", () => {
		withTree((base, run) => {
			const real = join(base, "region", "real");
			chmodSync(real, 0);
			try {
				assert.deepStrictEqual(run(join(real, "x")), {
					reason: "unreadable",
					region: "region",
					link: join(real, "x"),
				});
			} finally {
				chmodSync(real, 0o755);
			}
		});
	});
});
