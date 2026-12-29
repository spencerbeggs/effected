// The descriptor and directory reads behind `NodeDirectorySeed.read`, each
// checking that the entry is still the one the walk saw.

import * as NFS from "node:fs";

/** A node-shaped error: a message, a `code`, and the path it is about. */
export const seedError = (code: string, path: string, message: string): Error =>
	Object.assign(new Error(`${code}: ${message}, '${path}'`), { code, path, syscall: "seed" });

/**
 * Reads the regular file at `path` that `expected` (its `lstat`) described,
 * through one descriptor, so the checks apply to the bytes actually read.
 *
 * @remarks
 * The entry can change between the walk's `lstat` and the read. Opened with
 * `O_NOFOLLOW` where the host has it (a link swapped in fails `ELOOP`) and
 * `O_NONBLOCK` where it has that (a FIFO swapped in cannot block the open),
 * the descriptor's own `fstat` must still be a regular file with the
 * `lstat`'s device and inode, or the read throws `ERR_SEED_CHANGED`; its size
 * is checked against `maxFileBytes`, and the read is bounded by that size. A
 * file that shrinks mid-read also throws `ERR_SEED_CHANGED`.
 *
 * @internal
 */
export const readSeedFile = (path: string, expected: NFS.Stats, maxFileBytes: number): Uint8Array => {
	const constants = NFS.constants;
	const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
	const fd = NFS.openSync(path, flags);
	try {
		const stat = NFS.fstatSync(fd);
		if (!stat.isFile() || stat.dev !== expected.dev || stat.ino !== expected.ino) {
			throw seedError("ERR_SEED_CHANGED", path, "the entry changed while the fixture was read");
		}
		if (stat.size > maxFileBytes) {
			throw seedError("EFBIG", path, `file is ${stat.size} bytes, over maxFileBytes ${maxFileBytes}`);
		}
		// Our own buffer, not node's: a small Buffer is a view into a shared
		// pool, and the seed must own exactly these bytes.
		const content = new Uint8Array(stat.size);
		let offset = 0;
		while (offset < content.length) {
			const read = NFS.readSync(fd, content, offset, content.length - offset, offset);
			if (read === 0) break;
			offset += read;
		}
		if (offset < content.length) {
			throw seedError("ERR_SEED_CHANGED", path, "the file shrank while the fixture was read");
		}
		return content;
	} finally {
		NFS.closeSync(fd);
	}
};

/**
 * Throws `ERR_SEED_CHANGED` unless `path` is still the directory the walk saw,
 * at the real path it saw it. `follow` is for the root, which may be a link.
 */
const verifySeedDirectory = (path: string, expected: NFS.Stats, realExpected: string, follow: boolean): void => {
	const changed = (): Error => seedError("ERR_SEED_CHANGED", path, "the entry changed while the fixture was read");
	let stat: NFS.Stats;
	let real: string;
	try {
		stat = follow ? NFS.statSync(path) : NFS.lstatSync(path);
		real = NFS.realpathSync.native(path);
	} catch {
		throw changed();
	}
	if (!stat.isDirectory() || stat.dev !== expected.dev || stat.ino !== expected.ino || real !== realExpected) {
		throw changed();
	}
};

/**
 * Lists the directory at `path` that `expected` (its `lstat`) described, at
 * the real path `realExpected` the walk reached it by, sorted in code-unit
 * order.
 *
 * @remarks
 * The entry can change between the walk's `lstat` and the listing. Checked
 * before and after `readdirSync`, it must still be a directory (not a link
 * swapped in) with the `lstat`'s device and inode (not another directory
 * moved into its place), and its real path must still be `realExpected` (not
 * the same directory moved outside and reached through a linked parent), or
 * the listing throws `ERR_SEED_CHANGED`. Node has no `openat`, so a swap made
 * and undone between two checks is not seen. `follow` is for the walk's root,
 * whose argument may be a link to the directory (resolved, then re-checked by
 * the same device, inode and real path).
 *
 * @internal
 */
export const readSeedDirectory = (
	path: string,
	expected: NFS.Stats,
	realExpected: string,
	follow = false,
): Array<string> => {
	verifySeedDirectory(path, expected, realExpected, follow);
	const names = NFS.readdirSync(path).sort();
	verifySeedDirectory(path, expected, realExpected, follow);
	return names;
};
