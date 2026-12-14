import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * The subprocess metric family is recorded by three copies of one module: `src/internal/metrics.ts` in `commands`,
 * `git` and `github-actions`. `git` and `github-actions` may not depend on `commands`, and the family is not HTTP, so
 * it has no shared home in `@effected/http`. These tests keep the copies from drifting.
 *
 * @remarks
 * A copy is compared as code: comments are dropped (each copy's TSDoc names its own caller) and the package segment of
 * every instrument name is normalized. `git` and `github-actions` both await `handle.exitCode` and must match
 * declaration for declaration. `commands` awaits `handle.exitStatus`, so its `observeExit` and the `recordEnd` it
 * alone has differ by design; every declaration all three share must still match. `github-actions` also declares the
 * outbound HTTP family there; those declarations are its own, and stay out of the comparison.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const COPIES = ["commands", "git", "github-actions"] as const;
type Copy = (typeof COPIES)[number];

/** Declarations of the HTTP family, which only github-actions has in this file and which no copy shares. */
const HTTP_FAMILY = new Set(["httpRequests", "httpDuration", "httpRetries", "outbound"]);

/** The comment-free, segment-normalized source of one top-level declaration, keyed by name. */
const declarations = (source: string): ReadonlyMap<string, string> => {
	const code = source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/(^|\n)\s*\/\/[^\n]*/g, "$1")
		.replace(/"effected\.[a-z_]+\./g, '"effected.<segment>.');
	const out = new Map<string, string>();
	const starts = [...code.matchAll(/^(?:export\s+)?(?:const|type|function)\s+([A-Za-z_$][\w$]*)/gm)];
	starts.forEach((match, i) => {
		const end = starts[i + 1]?.index ?? code.length;
		const text = code
			.slice(match.index, end)
			.split("\n")
			.map((line) => line.trimEnd())
			.filter((line) => line !== "")
			.join("\n");
		out.set(match[1] as string, text);
	});
	return out;
};

const read = (copy: Copy): ReadonlyMap<string, string> =>
	declarations(readFileSync(join(ROOT, "packages", copy, "src/internal/metrics.ts"), "utf8"));

const subprocess = (copy: Copy): ReadonlyMap<string, string> =>
	new Map([...read(copy)].filter(([name]) => !HTTP_FAMILY.has(name)));

/** The declarations whose text differs between two copies, by name, with names one copy lacks. */
const drift = (a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>, names: Iterable<string>) =>
	[...names].filter((name) => a.get(name) !== b.get(name)).sort();

describe("the subprocess metric module's copies", () => {
	it("git and github-actions match declaration for declaration", () => {
		const git = subprocess("git");
		const actions = subprocess("github-actions");
		const names = new Set([...git.keys(), ...actions.keys()]);
		assert.deepStrictEqual(
			drift(git, actions, names),
			[],
			"packages/git/src/internal/metrics.ts and packages/github-actions/src/internal/metrics.ts drifted: change both",
		);
	});

	it("every declaration all three share matches commands'", () => {
		const commands = subprocess("commands");
		const git = subprocess("git");
		// `observeExit` awaits `exitStatus` in commands and `exitCode` in the other two; `recordEnd` is commands' alone.
		const shared = [...commands.keys()].filter((name) => name !== "observeExit" && name !== "recordEnd");
		assert.deepStrictEqual(
			drift(commands, git, shared),
			[],
			"a shared subprocess declaration drifted from packages/commands/src/internal/metrics.ts: change every copy",
		);
	});

	it("finds the declarations it compares", () => {
		// The control: a blinded parser would compare two empty maps and pass.
		for (const copy of COPIES) {
			const names = [...subprocess(copy).keys()];
			for (const expected of [
				"spawnCount",
				"spawnDuration",
				"ExitClass",
				"spawnStart",
				"observeSpawn",
				"observeExit",
			]) {
				assert.include(names, expected, `${copy} has no ${expected}`);
			}
		}
		assert.notInclude([...subprocess("github-actions").keys()], "httpRequests");
		assert.include([...read("github-actions").keys()], "httpRequests");
	});

	it("sees a one-character change and ignores comments and the package segment", () => {
		const base = [
			"/** A doc comment. */",
			'export const spawnCount = Metric.counter("effected.git.spawn.count", {});',
			"// a line comment",
			"export const observeExit = (handle) => handle.exitCode;",
		].join("\n");
		const renamed = base.replace("effected.git.", "effected.github_actions.").replace("A doc comment", "Other prose");
		assert.deepStrictEqual(drift(declarations(base), declarations(renamed), ["spawnCount", "observeExit"]), []);
		const edited = base.replace("handle.exitCode", "handle.exitCodf");
		assert.deepStrictEqual(drift(declarations(base), declarations(edited), ["spawnCount", "observeExit"]), [
			"observeExit",
		]);
	});
});
