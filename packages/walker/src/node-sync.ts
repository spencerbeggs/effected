/**
 * The Node.js binding for the synchronous walk — a ready-made
 * `WalkerSyncFileSystem` over `node:fs` and `WalkerSyncPath` over `node:path`,
 * so adopting `descendSync` is one import.
 *
 * Deliberately a **separate subpath** (`@effected/walker/node-sync`), not part
 * of the main entry: the main entry takes its platform through `R` (or, for the
 * sync forms, from the caller) and imports nothing platform-shaped.
 *
 * @example
 * ```ts
 * import { GlobPattern } from "@effected/glob";
 * import { descendSync } from "@effected/walker";
 * import { nodeWalkerSyncOps } from "@effected/walker/node-sync";
 * import { Result } from "effect";
 *
 * const pattern = Result.getOrThrow(GlobPattern.compileResult("src/**"));
 * const files = descendSync(pattern, { cwd: process.cwd(), ...nodeWalkerSyncOps });
 * ```
 *
 * @packageDocumentation
 */

import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import * as path from "node:path";
import type { WalkerSyncFileSystem, WalkerSyncOps, WalkerSyncPath, WalkerSyncStats } from "./DescendSync.js";

// This module is an ENTRY POINT, so re-exporting is allowed (and required):
// the port types appear in this entry's public declarations.
export type { WalkerSyncFileSystem, WalkerSyncOps, WalkerSyncPath, WalkerSyncStats } from "./DescendSync.js";

/**
 * `lstatSync`, with `dev` and `ino` exact. Node rounds a 64-bit inode to a
 * `number`, so two entries can share one (NTFS, an overlay, an APFS volume
 * root); only then is the entry asked for again with `bigint` stats.
 */
const lstatExact = (path: string): WalkerSyncStats => {
	const stats: WalkerSyncStats = lstatSync(path);
	if (Number.isSafeInteger(stats.ino) && Number.isSafeInteger(stats.dev)) return stats;
	const { dev, ino } = lstatSync(path, { bigint: true });
	return Object.assign<WalkerSyncStats, Pick<WalkerSyncStats, "dev" | "ino">>(stats, { dev, ino });
};

/**
 * `WalkerSyncFileSystem` over `node:fs`: `readdirSync`, `statSync`,
 * `lstatSync` (with `dev` and `ino` as `bigint` where a `number` would round
 * them), `realpathSync`, `readFileSync(path, "utf8")` and `readlinkSync`.
 *
 * @public
 */
export const nodeWalkerFileSystem: WalkerSyncFileSystem = {
	readDirectory: (p) => readdirSync(p),
	stat: (p) => statSync(p),
	lstat: lstatExact,
	realPath: (p) => realpathSync(p),
	readFile: (p) => readFileSync(p, "utf8"),
	readLink: (p) => readlinkSync(p),
};

/**
 * `WalkerSyncPath` over `node:path` (the host platform's separator).
 *
 * @public
 */
export const nodeWalkerPath: WalkerSyncPath = {
	sep: path.sep,
	join: path.join,
	dirname: path.dirname,
	resolve: path.resolve,
	isAbsolute: path.isAbsolute,
};

/**
 * Both bindings, to spread into `descendSync` options.
 *
 * @public
 */
export const nodeWalkerSyncOps: WalkerSyncOps = { fileSystem: nodeWalkerFileSystem, path: nodeWalkerPath };
