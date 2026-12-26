// The file listing the root structural tests share: each lists files with `git ls-files` and then reads every one.
// A new file is judged before it is staged, so a gate cannot pass locally and fail in CI once the file is committed.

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
 * The files under `root` that `pathspecs` name and git tracks or does not ignore, each once, less those no longer on
 * disk. An untracked file counts (#1830): it is what the next commit adds. The set makes one entry of a conflicted
 * path, which the index lists once per stage.
 */
export const workingFiles = (root: string, pathspecs: ReadonlyArray<string>): ReadonlyArray<string> => {
	const listed = execFileSync(
		"git",
		["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...pathspecs],
		{ cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
	);
	return onDisk(root, [...new Set(listed.split("\0"))].filter(Boolean));
};
