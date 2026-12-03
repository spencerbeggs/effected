// `--format` is shared with `effected schema`, so its default follows the audience the same way.

import { Flag } from "effect/cli";
import { quietFlag, verboseFlag } from "../output.js";
import { formatFlag } from "../schema/flags.js";

/** What `package build` takes. */
export const buildFlags = {
	format: formatFlag,
	noExe: Flag.Boolean("no-exe").pipe(
		// Omission fails unless a boolean flag is given a fallback.
		Flag.withDefault(false),
		Flag.withDescription("Skip the single-executable compile; the manifest still points at the binary"),
	),
	quiet: quietFlag,
	verbose: verboseFlag,
	watch: Flag.Boolean("watch").pipe(
		Flag.withDefault(false),
		Flag.withDescription("Rebuild whenever a source file or effected.toml changes, until interrupted"),
	),
};
