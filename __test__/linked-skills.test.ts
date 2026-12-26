import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * The Markdown auto-fix never writes through a linked skill (#1808).
 *
 * @remarks
 * pnpm links a dependency's skill into `.claude/skills` and lists it in the `.gitignore` there. markdownlint-cli2's
 * glob follows such a link to a path without `node_modules` in it, so `--fix` rewrote the installed `SKILL.md`
 * whenever that list was absent. The config names each one itself, and this holds the two lists to each other.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");

describe("the skills pnpm links into .claude/skills", () => {
	const linked = read(".claude/skills/.gitignore")
		.split("\n")
		.filter((line) => line.startsWith("/"))
		.map((line) => line.slice(1));

	it("are each excluded from markdownlint", () => {
		assert.include(linked, "tsdown");
		const config = JSON.parse(read("lib/configs/.markdownlint-cli2.jsonc").replace(/^\s*\/\/.*$/gm, "")) as {
			readonly ignores: ReadonlyArray<string>;
		};
		for (const skill of linked) {
			assert.include(config.ignores, `**/.claude/skills/${skill}`, "add it to lib/configs/.markdownlint-cli2.jsonc");
		}
	});
});
