/**
 * The Node.js side of `RunOnce`: the file operations, the liveness probe and the synchronous runner its host is made
 * of, the host itself, and the liveness layer of the `Effect` form.
 *
 * @example
 * ```ts
 * import { RunOnce } from "@effected/commands";
 * import { NodeRunOnce } from "@effected/commands/node";
 * import { Result } from "effect";
 *
 * const outcome = RunOnce.runSync({ key: "prebuild", dir: "/tmp/acme-locks" }, NodeRunOnce.host, () =>
 *   Result.succeed("built"),
 * );
 * ```
 *
 * @packageDocumentation
 */

import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
	closeSync,
	fstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	readSync,
	readdirSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import process from "node:process";
import type * as Layer from "effect/Layer";
import { errorCode } from "../internal/errorCode.js";
import * as RunOnce from "../RunOnce.js";
import { makeNodeRunSync } from "./internal/nodeRunSync.js";

/**
 * `RunOnce.ProcessLivenessShape` for the running Node process: `process.pid`,
 * `os.hostname()`, and a signal-0 probe.
 *
 * @remarks
 * `process.kill(pid, 0)` sends nothing; it answers whether `pid` exists. An
 * `EPERM` answer means the process exists but belongs to another user — alive,
 * and never ours to take over. Any other failure (`ESRCH`) means it is gone. A
 * plain synchronous value, not a layer: {@link NodeRunOnce.layerLiveness} is the
 * layer the `Effect` form takes.
 *
 * @public
 */
export const liveness: RunOnce.ProcessLivenessShape = {
	pid: process.pid,
	host: hostname(),
	isAlive: (pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch (error) {
			return (error as NodeJS.ErrnoException).code === "EPERM";
		}
	},
};

/**
 * `RunOnce.ProcessLiveness` for the running Node process, answering from {@link NodeRunOnce.liveness}: what
 * `RunOnce.run` needs beside a platform `FileSystem`.
 *
 * @public
 */
export const layerLiveness: Layer.Layer<RunOnce.ProcessLiveness> = RunOnce.layerLiveness(liveness);

/**
 * `RunOnce.RunOnceFileSystem` over `node:fs`.
 *
 * @remarks
 * `createExclusive` is an `O_EXCL` create (`"wx"`). A write that fails after
 * the create leaves the file in place. Removing it by path could delete a
 * rival's live lock, so the garbled file waits out `staleMs` instead (see
 * `RunOnce`'s remarks).
 *
 * @public
 */
export const fileSystem: RunOnce.RunOnceFileSystem = {
	makeDirectory: (path) => {
		mkdirSync(path, { recursive: true });
	},
	readText: (path) => {
		try {
			return readFileSync(path, "utf8");
		} catch (error) {
			if (errorCode(error) === "ENOENT") return undefined;
			throw error;
		}
	},
	createExclusive: (path, text) => {
		let fd: number;
		try {
			fd = openSync(path, "wx");
		} catch (error) {
			if (errorCode(error) === "EEXIST") return false;
			throw error;
		}
		try {
			// `writeFileSync` on a descriptor loops until every byte is written;
			// a bare `writeSync` may write part of `text` and report it.
			writeFileSync(fd, text);
		} catch (error) {
			// Never removed by path: see the remarks above.
			closeSync(fd);
			throw error;
		}
		closeSync(fd);
		return true;
	},
	writeText: (path, text) => writeFileSync(path, text),
	remove: (path) => rmSync(path, { force: true }),
	mtimeMs: (path) => {
		try {
			return statSync(path).mtimeMs;
		} catch (error) {
			if (errorCode(error) === "ENOENT") return undefined;
			throw error;
		}
	},
	readDirectory: (path) => readdirSync(path),
	rename: (from, to) => {
		try {
			renameSync(from, to);
			return true;
		} catch (error) {
			if (errorCode(error) === "ENOENT") return false;
			throw error;
		}
	},
};

/**
 * `RunOnce.SyncRun` over `node:child_process.spawnSync`.
 *
 * @remarks
 * argv only, never a shell; stdin is the null device. Under `"capture"` each
 * stream goes to a private temporary FILE, not a pipe, so no amount of output
 * can trip `spawnSync`'s buffer limit and kill a successful build; the
 * trailing `maxOutputBytes` of each are read back and the files removed. A
 * signal that ended the child is reported in `signal`. A process that could
 * not start is reported in `error`, a copy of Node's that shows no argument, as
 * {@link NodeToolDiscoverySync.spawnSync}'s does. No timeout is imposed.
 * `windowsVerbatimArguments`, when given, is passed to `spawnSync` as is (Node
 * ignores it off Windows).
 *
 * @public
 */
export const runCommandSync: RunOnce.SyncRun = makeNodeRunSync({
	spawnSync,
	mkdtempSync,
	openSync,
	closeSync,
	rmSync,
	fstatSync,
	readSync,
	tmpdir,
});

/** Blocks the calling thread for `ms` — `Atomics.wait` on a private buffer, which Node permits on the main thread. */
const blockFor = (ms: number): void => {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/**
 * `RunOnce.CommandHost` for the running Node process: {@link NodeRunOnce.fileSystem},
 * {@link NodeRunOnce.liveness}, `Date.now`, an `Atomics.wait` sleep, a 96-bit
 * `crypto.randomBytes` nonce and {@link NodeRunOnce.runCommandSync}. Satisfies `RunOnce.SyncHost` too.
 *
 * @public
 */
export const host: RunOnce.CommandHost = {
	fs: fileSystem,
	liveness,
	now: () => Date.now(),
	sleep: blockFor,
	nonce: () => randomBytes(12).toString("hex"),
	run: runCommandSync,
};
