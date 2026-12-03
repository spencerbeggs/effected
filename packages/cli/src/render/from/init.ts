// `action init` as a run view: a row per file written, and what is left to do as hints.

import { Fmt } from "@effected/cli-kit";
import type { ActionInitResult } from "@effected/engine/build";
import type { RunView } from "../RunView.js";

/**
 * A finished `action init` as a view.
 *
 * @remarks
 * Each row is `wrote` or `replaced` and the file, linked where it is on disk. The hints are the dependencies to add,
 * the module type when `package.json` lacks it, and the build to run next.
 *
 * @param result - what the engine wrote
 * @param options - `cwd`, the package directory, which the files are linked under
 */
export const fromInit = (result: ActionInitResult, options: { readonly cwd: string }): RunView => {
	const { cwd } = options;
	return {
		command: "effected action init",
		subject:
			cwd
				.split(/[\\/]/)
				.filter((part) => part !== "")
				.at(-1) ?? cwd,
		notices: [],
		groups: [
			{
				id: "files",
				rows: result.written.map((file) => {
					const replaced = result.overwritten.includes(file);
					return {
						id: file,
						name: replaced ? "replaced" : "wrote",
						state: "done" as const,
						cells: [
							{ text: file, link: { file: `${cwd}/${file}` }, ...(replaced ? { tone: "warning" as const } : {}) },
						],
					};
				}),
			},
		],
		blocks: [],
		issues: [],
		suppressed: [],
		diffs: [],
		hints: [
			...(result.missingDependencies.length > 0 ? [`add dependencies: ${result.missingDependencies.join(" ")}`] : []),
			...(result.missingDevDependencies.length > 0
				? [`add devDependencies: ${result.missingDevDependencies.join(" ")}`]
				: []),
			...(result.typeModule ? [] : ['set "type": "module" in package.json']),
			"then run: effected action build",
		],
		verdict: { tone: "success", label: `wrote ${Fmt.plural(result.written.length, "file")}`, counts: "" },
	};
};
