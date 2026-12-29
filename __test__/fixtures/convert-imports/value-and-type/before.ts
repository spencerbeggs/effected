import type { Dirent } from "node:fs";
import { InvalidVersionError, type ParseOptions, parse as p } from "@effected/sample";

const options: ParseOptions = { loose: true };

export const read = (entry: Dirent) => {
	try {
		return p(entry.name, options);
	} catch (error) {
		if (error instanceof InvalidVersionError) return undefined;
		throw error;
	}
};
