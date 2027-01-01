// runCommandSync's cleanup, observed: every descriptor it opens is closed and its
// temporary directory removed on EVERY path — success, a failing open, a
// throwing spawn — and a spawn that throws is reported, not thrown. The real
// node operations run underneath spies, against a private temporary root.

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, fstatSync, mkdtempSync, openSync, readSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, assert, beforeEach, describe, it } from "@effect/vitest";
import type { NodeRunOps } from "../src/node/internal/nodeRunSync.js";
import { makeNodeRunSync } from "../src/node/internal/nodeRunSync.js";
import { NodeRunOnce } from "../src/node.js";

let root: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "node-run-sync-test-"));
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

interface Spy {
	readonly ops: NodeRunOps;
	readonly opened: Array<number>;
	readonly closed: Array<number>;
	readonly removed: Array<string>;
}

/** The real node operations under spies, rooted at the test's private directory, with optional faults. */
const spy = (faults: { readonly failOpen?: number; readonly spawnThrows?: boolean } = {}): Spy => {
	const opened: Array<number> = [];
	const closed: Array<number> = [];
	const removed: Array<string> = [];
	let opens = 0;
	const ops: NodeRunOps = {
		spawnSync: (command, args, options) => {
			if (faults.spawnThrows === true)
				throw new TypeError("The argument 'args[0]' must be a string without null bytes");
			return spawnSync(command, args, options as Parameters<typeof spawnSync>[2]);
		},
		mkdtempSync: (prefix) => mkdtempSync(prefix),
		openSync: (path, flags) => {
			opens++;
			if (faults.failOpen === opens) throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
			const fd = openSync(path, flags);
			opened.push(fd);
			return fd;
		},
		closeSync: (fd) => {
			closed.push(fd);
			closeSync(fd);
		},
		rmSync: (path, options) => {
			removed.push(path);
			rmSync(path, options);
		},
		fstatSync: (fd) => fstatSync(fd),
		readSync: (fd, buffer, offset, length, position) => readSync(fd, buffer, offset, length, position),
		tmpdir: () => root,
	};
	return { ops, opened, closed, removed };
};

const leftovers = (): ReadonlyArray<string> => readdirSync(root);

const capture = { stdio: "capture", maxOutputBytes: 1024 } as const;

describe("runCommandSync cleanup", () => {
	it("success: both descriptors closed, the temporary directory removed", () => {
		const s = spy();
		const result = makeNodeRunSync(s.ops)(
			process.execPath,
			["-e", "console.log('out'); console.error('err')"],
			capture,
		);
		assert.strictEqual(result.status, 0);
		assert.strictEqual(result.stdout.trim(), "out");
		assert.strictEqual(result.stderr.trim(), "err");
		assert.strictEqual(s.opened.length, 2);
		assert.sameMembers(s.closed, s.opened);
		assert.strictEqual(s.removed.length, 1);
		assert.deepStrictEqual(leftovers(), []);
	});

	it("the stderr open failing: the stdout descriptor is still closed and the directory removed", () => {
		const s = spy({ failOpen: 2 });
		const result = makeNodeRunSync(s.ops)(process.execPath, ["-e", ""], capture);
		assert.isDefined(result.error);
		assert.strictEqual(result.status, null);
		assert.strictEqual(s.opened.length, 1);
		assert.sameMembers(s.closed, s.opened);
		assert.deepStrictEqual(leftovers(), []);
	});

	it("a throwing spawn is reported as could-not-start, and still cleans up", () => {
		const s = spy({ spawnThrows: true });
		const result = makeNodeRunSync(s.ops)(process.execPath, ["a\u0000b"], capture);
		assert.include(result.error, { name: "TypeError" });
		assert.strictEqual(result.status, null);
		assert.sameMembers(s.closed, s.opened);
		assert.strictEqual(s.opened.length, 2);
		assert.deepStrictEqual(leftovers(), []);
	});

	it("inherit mode: a throwing spawn is reported too", () => {
		const s = spy({ spawnThrows: true });
		const result = makeNodeRunSync(s.ops)(process.execPath, ["x"], { stdio: "inherit", maxOutputBytes: 1 });
		assert.include(result.error, { name: "TypeError" });
		assert.deepStrictEqual(s.opened, []);
	});

	it("the real binding reports a NUL byte in argv as could-not-start", () => {
		const result = NodeRunOnce.runCommandSync(process.execPath, ["-e", "nul\u0000here"], capture);
		assert.isDefined(result.error);
		assert.strictEqual(result.status, null);
		assert.isFalse(existsSync(join(root, "stdout")));
	});
});

describe("runCommandSync signal", () => {
	const killsItself = [
		process.execPath,
		["-e", "console.log('before'); process.kill(process.pid, 'SIGKILL')"],
	] as const;

	// Output goes to files, which Node writes synchronously, so what the child wrote lands before the signal.
	it.skipIf(process.platform === "win32")(
		"a child that kills itself reports the signal and no status, in both stdio modes",
		() => {
			const captured = NodeRunOnce.runCommandSync(killsItself[0], killsItself[1], capture);
			assert.isUndefined(captured.error);
			assert.strictEqual(captured.status, null);
			assert.strictEqual(captured.signal, "SIGKILL");
			assert.strictEqual(captured.stdout.trim(), "before");
			const inherited = NodeRunOnce.runCommandSync(process.execPath, ["-e", "process.kill(process.pid, 'SIGKILL')"], {
				stdio: "inherit",
				maxOutputBytes: 1,
			});
			assert.strictEqual(inherited.status, null);
			assert.strictEqual(inherited.signal, "SIGKILL");
			assert.deepStrictEqual(leftovers(), []);
		},
	);

	it("a child that exits reports no signal key at all", () => {
		const result = NodeRunOnce.runCommandSync(process.execPath, ["-e", "process.exit(3)"], capture);
		assert.strictEqual(result.status, 3);
		assert.isFalse(Object.hasOwn(result, "signal"));
	});
});

describe("runCommandSync options", () => {
	it("passes windowsVerbatimArguments to spawnSync in both stdio modes, and omits it when unset", () => {
		const s = spy();
		const seen: Array<Parameters<NodeRunOps["spawnSync"]>[2]> = [];
		const run = makeNodeRunSync({
			...s.ops,
			spawnSync: (command, args, options) => {
				seen.push({ ...options });
				return s.ops.spawnSync(command, args, options);
			},
		});
		for (const stdio of ["capture", "inherit"] as const) {
			for (const verbatim of [true, false]) {
				seen.length = 0;
				const result = run(process.execPath, ["-e", ""], {
					stdio,
					maxOutputBytes: 64,
					windowsVerbatimArguments: verbatim,
				});
				assert.strictEqual(result.status, 0);
				assert.strictEqual(seen[0]?.windowsVerbatimArguments, verbatim, `${stdio} ${verbatim}`);
			}
			seen.length = 0;
			run(process.execPath, ["-e", ""], { stdio, maxOutputBytes: 64 });
			assert.isFalse(Object.hasOwn(seen[0] ?? {}, "windowsVerbatimArguments"), stdio);
		}
		assert.deepStrictEqual(leftovers(), []);
	});
});
