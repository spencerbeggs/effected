import { fileURLToPath } from "node:url";
import { Preset, TypeScript, getWorkspacePackagePaths } from "@savvy-web/silk/lint";
import { typecheckCommands } from "../scripts/staged-typecheck.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

// The preset's TypeScript handler runs the root program alone. This one runs it and the `types:check` of every
// package a staged file belongs to, so the hook and each package's own gate agree (#1487). Why, and what the root
// tsconfig carries to match: lib/scripts/staged-typecheck.ts.
export default Preset.silk({
	typescript: false,
	custom: {
		[TypeScript.glob]: (filenames: ReadonlyArray<string>) =>
			typecheckCommands(filenames, {
				root: ROOT,
				packageDirs: getWorkspacePackagePaths(),
				rootCommand: TypeScript.getDefaultTypecheckCommand(),
			}),
	},
});
