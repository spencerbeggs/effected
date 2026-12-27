// @module-tag e2e
// ModuleImport over Node's own loader: a new digest really loads the edited
// file, and each limit its docs state is one the runtime has.

import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { SourceProcess } from "@effected/testing";

const CHILD = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "module-import-child.mjs");

describe("ModuleImport in a real Node process", () => {
	it("loads an edit under a new digest, and behaves as documented where Node keeps a module", {
		timeout: 30_000,
	}, () => {
		const dir = realpathSync(mkdtempSync(join(tmpdir(), "module-import-e2e-")));
		try {
			const child = spawnSync(process.execPath, ["--import", SourceProcess.register, CHILD, dir], {
				encoding: "utf8",
				timeout: 20_000,
			});
			assert.strictEqual(child.status, 0, child.stderr);
			assert.deepStrictEqual(JSON.parse(child.stdout), {
				first: "one",
				sameDigest: "one",
				newDigest: "two",
				overCap: "ModuleImportBudgetError",
				dependencyUnderNewDigest: "old",
				commonJsUnderNewDigest: "old",
				throws: ["loadFailed", "loadFailed", 1],
				missingDependency: ["loadFailed", "late"],
				timeout: ["timedOut", false, true],
			});
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
