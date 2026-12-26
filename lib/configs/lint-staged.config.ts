import { fileURLToPath } from "node:url";
import { Biome, Markdown, PackageJson, Preset, TypeScript, getWorkspacePackagePaths } from "@savvy-web/silk/lint";
import { pluginBuildCommands } from "../scripts/staged-plugin-builds.js";
import { typecheckCommands } from "../scripts/staged-typecheck.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

// The preset's TypeScript handler runs the root program alone. This one runs it and the `types:check` of every
// package a staged file belongs to, so the hook and each package's own gate agree (#1487). Why, and what the root
// tsconfig carries to match: lib/scripts/staged-typecheck.ts.
const config = Preset.silk({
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

// A formatter that rewrites plugin source leaves the committed plugin/builds behind it (#1808). lint-staged runs its
// globs at once and the tasks of one glob in order, so the check follows each formatter that writes such a file.
for (const glob of [PackageJson.glob, Biome.glob, Markdown.glob]) {
	const tasks = config[glob];
	if (tasks === undefined) throw new Error(`the silk preset no longer has a task for ${glob}`);
	config[glob] = [
		...(Array.isArray(tasks) ? tasks : [tasks]),
		(filenames: ReadonlyArray<string>) => pluginBuildCommands(filenames, ROOT),
	];
}

export default config;
