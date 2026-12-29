import type { Dirent } from "node:fs";
import * as SemVer from "@effected/sample/SemVer";

const options: SemVer.ParseOptions = { loose: true };

export const read = (entry: Dirent) => {
	try {
		return SemVer.parse(entry.name, options);
	} catch (error) {
		if (error instanceof SemVer.InvalidVersionError) return undefined;
		throw error;
	}
};
