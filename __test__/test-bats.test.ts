import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, assert, describe, it } from "vitest";

/**
 * `pnpm test:bats` ends with a summary and exits with bats' own status (#1487).
 *
 * @remarks
 * Bats' TAP output has no summary, so a failure early in a long run scrolled off the tail a task view kept, which
 * showed only `ok` lines and pnpm's ELIFECYCLE line. The wrapper is run here over a stand-in `bats` that prints a
 * fixed TAP stream and exits with a fixed status.
 */
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "scripts", "test-bats.sh");
const scratch = mkdtempSync(join(tmpdir(), "effected-test-bats-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

let count = 0;
/** Runs the wrapper over a stand-in bats that prints `tap` and exits `exit`. */
const run = (tap: string, exit: number): { readonly status: number | null; readonly lines: ReadonlyArray<string> } => {
	const fake = join(scratch, `bats-${count++}`);
	writeFileSync(fake, `#!/usr/bin/env bash\ncat <<'TAP'\n${tap}\nTAP\nexit ${exit}\n`);
	chmodSync(fake, 0o755);
	const result = spawnSync("bash", [SCRIPT], { encoding: "utf8", env: { ...process.env, BATS: fake } });
	return { status: result.status, lines: result.stdout.trimEnd().split("\n") };
};

describe("the bats wrapper", () => {
	it("repeats every failing line after the run and keeps bats' failing exit", () => {
		const { status, lines } = run("1..3\nnot ok 1 early failure\nok 2 fine\nok 3 also fine", 1);
		assert.strictEqual(status, 1);
		assert.deepStrictEqual(lines.slice(-3), [
			"bats: 3 tests, 2 passed, 1 failed (exit 1)",
			"failed:",
			"  not ok 1 early failure",
		]);
	});

	it("passes a clean run through with its counts and exit 0", () => {
		const { status, lines } = run("1..2\nok 1 a\nok 2 b", 0);
		assert.strictEqual(status, 0);
		assert.strictEqual(lines.at(-1), "bats: 2 tests, 2 passed, 0 failed (exit 0)");
	});

	it("says so when bats fails with no failing test line", () => {
		const { status, lines } = run("1..2\nok 1 a", 1);
		assert.strictEqual(status, 1);
		assert.match(lines.at(-1) ?? "", /^bats exited 1 with no failing test line/);
	});

	it("never exits 0 over a failing line", () => {
		const { status } = run("1..1\nnot ok 1 a", 0);
		assert.strictEqual(status, 1);
	});
});
