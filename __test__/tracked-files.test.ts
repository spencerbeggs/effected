import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, describe, it } from "vitest";
import { onDisk, trackedFiles } from "./support/tracked-files.js";

/**
 * The root structural tests list files with `git ls-files` and read each one. The index still names a tracked file
 * that was deleted in the working tree, so the listing they share drops what is no longer on disk (#1539).
 */

describe("the listing the root structural tests share", () => {
	it("drops a listed path that is not on disk and keeps the order of the rest", () => {
		const present = new Set(["/repo/a.ts", "/repo/dir/c.ts"]);
		assert.deepEqual(
			onDisk("/repo", ["a.ts", "gone.ts", "dir/c.ts"], (path) => present.has(path)),
			["a.ts", "dir/c.ts"],
		);
	});

	it("checks the real disk by default", () => {
		const root = mkdtempSync(join(tmpdir(), "tracked-files-"));
		try {
			writeFileSync(join(root, "kept.ts"), "");
			assert.deepEqual(onDisk(root, ["kept.ts", "never-written.ts"]), ["kept.ts"]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("lists a repository's tracked files without one deleted in the working tree, so every listed file reads", () => {
		const root = mkdtempSync(join(tmpdir(), "tracked-files-"));
		try {
			execFileSync("git", ["init", "-q"], { cwd: root });
			mkdirSync(join(root, "src"));
			writeFileSync(join(root, "src/kept.ts"), "export const kept = 1;\n");
			writeFileSync(join(root, "src/deleted.ts"), "export const deleted = 1;\n");
			writeFileSync(join(root, "outside.ts"), "");
			execFileSync("git", ["add", "."], { cwd: root });
			rmSync(join(root, "src/deleted.ts"));

			// The control: git still lists the deleted file, so the skip is what removes it.
			const listed = execFileSync("git", ["ls-files", "--", "src"], { cwd: root, encoding: "utf8" });
			assert.include(listed, "src/deleted.ts");

			const files = trackedFiles(root, ["src"]);
			assert.deepEqual(files, ["src/kept.ts"]);
			assert.deepEqual(
				files.map((file) => readFileSync(join(root, file), "utf8")),
				["export const kept = 1;\n"],
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("passes flags through, so an untracked file is listed when asked for", () => {
		const root = mkdtempSync(join(tmpdir(), "tracked-files-"));
		try {
			execFileSync("git", ["init", "-q"], { cwd: root });
			writeFileSync(join(root, "tracked.ts"), "");
			execFileSync("git", ["add", "."], { cwd: root });
			writeFileSync(join(root, "untracked.ts"), "");
			assert.deepEqual(trackedFiles(root, ["."]), ["tracked.ts"]);
			assert.deepEqual([...trackedFiles(root, ["."], ["--cached", "--others", "--exclude-standard"])].sort(), [
				"tracked.ts",
				"untracked.ts",
			]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});
