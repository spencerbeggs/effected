// The file listing the root structural tests share: each lists files with `git ls-files` and then reads every one.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * The paths of `files` that exist under `root`.
 *
 * `git ls-files` lists the index, so a tracked file deleted in the working tree and not yet committed is still
 * listed, and reading it throws `ENOENT` (#1539). A file that is gone holds nothing for a rule to judge.
 */
export const onDisk = (
	root: string,
	files: ReadonlyArray<string>,
	exists: (path: string) => boolean = existsSync,
): ReadonlyArray<string> => files.filter((file) => exists(join(root, file)));

/**
 * The files `git ls-files` lists under `root` for `pathspecs`, less those no longer on disk. `flags` go before the
 * pathspecs (`--others`, `--exclude-standard`).
 */
export const trackedFiles = (
	root: string,
	pathspecs: ReadonlyArray<string>,
	flags: ReadonlyArray<string> = [],
): ReadonlyArray<string> =>
	onDisk(
		root,
		execFileSync("git", ["ls-files", "-z", ...flags, "--", ...pathspecs], {
			cwd: root,
			encoding: "utf8",
			maxBuffer: 64 * 1024 * 1024,
		})
			.split("\0")
			.filter(Boolean),
	);
