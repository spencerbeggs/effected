/**
 * The synchronous port over `node:fs` and `node:path`, ready for every `*Sync` form of this package.
 *
 * @example
 * ```ts
 * import { GlobPattern } from "@effected/glob";
 * import { DescendSync } from "@effected/walker";
 * import { NodeSyncPort } from "@effected/walker/node";
 * import { Result } from "effect";
 *
 * const pattern = Result.getOrThrow(GlobPattern.compileResult("src/**"));
 * const files = DescendSync.descendSync(pattern, { cwd: process.cwd(), ...NodeSyncPort.ops });
 * ```
 *
 * @packageDocumentation
 */

import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import * as nodePath from "node:path";
import type * as SyncPort from "../SyncPort.js";

/**
 * `lstatSync`, with `dev` and `ino` exact. Node rounds a 64-bit inode to a
 * `number`, so two entries can share one (NTFS, an overlay, an APFS volume
 * root); only then is the entry asked for again with `bigint` stats.
 */
const lstatExact = (path: string): SyncPort.Stats => {
	const stats: SyncPort.Stats = lstatSync(path);
	if (Number.isSafeInteger(stats.ino) && Number.isSafeInteger(stats.dev)) return stats;
	const { dev, ino } = lstatSync(path, { bigint: true });
	return Object.assign<SyncPort.Stats, Pick<SyncPort.Stats, "dev" | "ino">>(stats, { dev, ino });
};

/**
 * `SyncPort.FileSystem` over `node:fs`: `readdirSync`, `statSync`,
 * `lstatSync` (with `dev` and `ino` as `bigint` where a `number` would round
 * them), `realpathSync`, `readFileSync(path, "utf8")` and `readlinkSync`.
 *
 * @public
 */
export const fileSystem: SyncPort.FileSystem = {
	readDirectory: (p) => readdirSync(p),
	stat: (p) => statSync(p),
	lstat: lstatExact,
	realPath: (p) => realpathSync(p),
	readFile: (p) => readFileSync(p, "utf8"),
	readLink: (p) => readlinkSync(p),
};

/**
 * `SyncPort.Path` over `node:path` (the host platform's separator).
 *
 * @public
 */
export const path: SyncPort.Path = {
	sep: nodePath.sep,
	join: nodePath.join,
	dirname: nodePath.dirname,
	resolve: nodePath.resolve,
	isAbsolute: nodePath.isAbsolute,
};

/**
 * Both bindings: pass it as the port, or spread it into the options of `DescendSync.descendSync`.
 *
 * @public
 */
export const ops: SyncPort.Ops = { fileSystem, path };
