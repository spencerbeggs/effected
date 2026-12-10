// The per-manager lockfile filename table.
//
// Which names a manager writes its lockfile under is shared manager
// vocabulary: `@effected/lockfiles` detects a format by it, and a CI action
// hashes the file for a cache key. One table here, read by both, so the two
// cannot drift. Pure data, no IO, and no parser reachable from it.

import type { PackageManagerPinName } from "./PackageManagerPin.js";

// Primary first: a reader that wants one conventional name reads element zero.
// Frozen, because `filenames` hands out these arrays themselves.
const FILENAMES: Readonly<Record<PackageManagerPinName, readonly [string, ...ReadonlyArray<string>]>> = {
	npm: Object.freeze(["package-lock.json", "npm-shrinkwrap.json"] as const),
	pnpm: Object.freeze(["pnpm-lock.yaml"] as const),
	bun: Object.freeze(["bun.lock", "bun.lockb"] as const),
};

/**
 * The lockfile filenames each supported package manager writes, a facts
 * table with no IO.
 *
 * @example
 * ```ts
 * import { PackageManagerLockfile } from "@effected/npm";
 *
 * PackageManagerLockfile.filenames("bun");
 * // => ["bun.lock", "bun.lockb"]
 * ```
 *
 * @public
 */
export class PackageManagerLockfile {
	private constructor() {}

	/**
	 * Every filename a manager's lockfile is written under, the conventional
	 * name first.
	 *
	 * @remarks
	 * - **npm** — `package-lock.json`, then `npm-shrinkwrap.json`. npm reads
	 *   `npm-shrinkwrap.json` too and prefers it when both exist; the order
	 *   here is conventional name first, not npm's precedence.
	 * - **pnpm** — `pnpm-lock.yaml` alone.
	 * - **bun** — `bun.lock`, the text format bun writes, then `bun.lockb`, the
	 *   binary format a repository may still carry.
	 *
	 * Only lockfile spellings appear. Files that change what an install
	 * resolves to without being a lockfile (`pnpm-workspace.yaml`,
	 * `.pnpmfile.cjs`) are a caller's cache-key policy.
	 *
	 * @param manager - the package manager
	 * @returns the filenames, conventional name first
	 */
	static filenames(manager: PackageManagerPinName): readonly [string, ...ReadonlyArray<string>] {
		return FILENAMES[manager];
	}
}
