import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import config from "../lib/configs/lint-staged.config.js";
import { ownsDrift, pluginBuildCommands, pluginSources } from "../lib/scripts/staged-plugin-builds.js";

/**
 * A commit whose formatter pass leaves `plugin/builds` behind fails at the commit, not at push (#1808).
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

type Task = string | ((files: ReadonlyArray<string>) => string | ReadonlyArray<string>);

describe("the plugin source a commit holds", () => {
	it("is what pluginfinity builds from, relative to plugin/", () => {
		assert.deepStrictEqual(
			pluginSources(
				[
					"/repo/plugin/skills/effect/SKILL.md",
					"/repo/plugin/agents/tsdoc-fixer.md",
					"/repo/plugin/hooks/session-start/orientation.sh",
					"/repo/plugin/pluginfinity.config.ts",
				],
				"/repo",
			),
			[
				"skills/effect/SKILL.md",
				"agents/tsdoc-fixer.md",
				"hooks/session-start/orientation.sh",
				"pluginfinity.config.ts",
			],
		);
	});

	it("leaves out the builds, the plugin's tooling and tests, and every other directory", () => {
		const files = [
			"/repo/plugin/builds/claude/skills/effect/SKILL.md",
			"/repo/plugin/scripts/generate-constructs.mts",
			"/repo/plugin/__test__/helpers/skill-anchors.mjs",
			"/repo/plugin/CLAUDE.md",
			"/repo/packages/git/src/Git.ts",
			"/repo/plugin-other/skills/effect/SKILL.md",
		];
		assert.deepStrictEqual(pluginSources(files, "/repo"), []);
		assert.deepStrictEqual(pluginBuildCommands(files, "/repo"), []);
	});

	it("is quoted in the command", () => {
		assert.deepStrictEqual(pluginBuildCommands(["/repo/plugin/skills/a/it's.md"], "/repo"), [
			"pnpm exec tsx lib/scripts/staged-plugin-builds.ts 'plugin/skills/a/it'\\''s.md'",
		]);
	});
});

describe("the drift a commit owns", () => {
	const drift =
		"builds are out of date for /r/plugin/pluginfinity.config.ts: claude would have added skills/new/SKILL.md; changed agents/tsdoc-fixer.md, skills/effect/SKILL.md; copilot would have changed com.github.copilot/agents/tsdoc-fixer.agent.md, skills/effect/SKILL.md";

	it("is a staged skill or agent file the report names", () => {
		for (const source of ["skills/effect/SKILL.md", "skills/new/SKILL.md", "agents/tsdoc-fixer.md"]) {
			assert.isTrue(ownsDrift(drift, [source]), source);
		}
	});

	it("is not another file's", () => {
		for (const source of ["skills/effect/references/idioms.md", "skills/effect/SKILL", "agents/fixer.md"]) {
			assert.isFalse(ownsDrift(drift, [source]), source);
		}
	});

	it("is any drift when a hook or the config is staged, and any failure that is not a drift report", () => {
		assert.isTrue(ownsDrift(drift, ["hooks/session-start/orientation.sh"]));
		assert.isTrue(ownsDrift(drift, ["pluginfinity.config.ts"]));
		assert.isTrue(ownsDrift("bad frontmatter in skills/other/SKILL.md", ["skills/effect/SKILL.md"]));
	});
});

describe("the lint-staged config", () => {
	const commandsOf = (file: string, glob: string): ReadonlyArray<string> => {
		const tasks = (config as Readonly<Record<string, Task | ReadonlyArray<Task>>>)[glob];
		assert.isDefined(tasks, glob);
		return [tasks as Task | ReadonlyArray<Task>]
			.flat()
			.flatMap((task) => (typeof task === "function" ? task([join(ROOT, file)]) : task));
	};

	// Each case starts the formatter, which took 3 to 5 seconds on a busy runner: too close to the default limit.
	it("checks the builds after each formatter that writes plugin source", () => {
		const cases = [
			["plugin/skills/effect/SKILL.md", "**/*.{md,mdx}", "markdownlint-cli2"],
			["plugin/pluginfinity.config.ts", "*.{js,ts,cjs,mjs,d.cts,d.mts,jsx,tsx,json,jsonc}", "biome"],
			["plugin/package.json", "**/package.json", "biome"],
		] as const;
		for (const [file, glob, formatter] of cases) {
			const commands = commandsOf(file, glob);
			assert.include(commands.at(-2) ?? "", formatter, file);
			assert.include(commands.at(-1) ?? "", "staged-plugin-builds.ts", file);
		}
	}, 30_000);

	it("adds nothing to a commit without plugin source", () => {
		assert.lengthOf(commandsOf("okf/index.md", "**/*.{md,mdx}"), 1);
	});
});
