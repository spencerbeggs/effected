// @module-tag int
// The oracle for the normalization-insensitive contract: the same suite the memory engine runs, against the real
// filesystem through @effect/platform-node. It runs where the temp directory sits on a volume that treats NFC and
// NFD spellings as one name (APFS does; ext4 and NTFS do not), and skips elsewhere, which is the honest outcome.
//
// APFS's case-sensitive variant differs in one rule (see the contract), so a second run targets a case-sensitive,
// normalization-insensitive directory when EFFECTED_MEMFS_CS_NORMALIZATION_DIR names one, such as a mounted
// "Case-sensitive APFS" image:
//   hdiutil create -size 20m -fs "Case-sensitive APFS" -volname memfscs cs.dmg
//   hdiutil attach cs.dmg -mountpoint "$PWD/csmnt" -nobrowse
//   EFFECTED_MEMFS_CS_NORMALIZATION_DIR="$PWD/csmnt" pnpm vitest run --project @effected/memfs normalization

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { NFC, NFD, normalizationInsensitiveSuite } from "../NormalizationInsensitiveContract.js";

/** How the volume under `directory` treats a second spelling of a name, or undefined when there is no directory. */
const probe = (directory: string | undefined) => {
	if (directory === undefined || !existsSync(directory)) return undefined;
	const root = mkdtempSync(join(directory, "memfs-normalization-"));
	try {
		writeFileSync(join(root, NFC), "");
		writeFileSync(join(root, "probe"), "");
		return { foldsNormalization: existsSync(join(root, NFD)), foldsCase: existsSync(join(root, "PROBE")) };
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
};

const host = probe(tmpdir());
normalizationInsensitiveSuite("node", NodeFileSystem.layer, {
	skip: host?.foldsNormalization !== true,
	caseSensitive: host?.foldsCase !== true,
});

const caseSensitiveDirectory = process.env.EFFECTED_MEMFS_CS_NORMALIZATION_DIR;
const caseSensitive = probe(caseSensitiveDirectory);
normalizationInsensitiveSuite("node", NodeFileSystem.layer, {
	skip: caseSensitive?.foldsNormalization !== true || caseSensitive.foldsCase,
	caseSensitive: true,
	directory: caseSensitiveDirectory,
});
