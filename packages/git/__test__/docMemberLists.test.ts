// The member lists the package's TSDoc keeps by hand, each held to the source it describes, so a new member cannot be
// left off one. `GitRunOptions.untrusted`'s list of read members has its own file, GitRunOptions.readMembers.test.ts.

import { readFileSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import { SHAPE_FLOOR, gitSource, shapeMembers } from "./shapeMembers.js";

const read = (file: string): string => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const commandSource = read("GitCommand.ts");
const runOptionsSource = read("GitRunOptions.ts");

/** Every backticked name in the one stretch of `source` from `opening` to the next `closing`, sorted. */
const listed = (source: string, opening: string, closing: string): ReadonlyArray<string> => {
	const start = source.indexOf(opening);
	assert.isAbove(start, -1, `the list's opening was found: ${opening}`);
	assert.strictEqual(source.indexOf(opening, start + 1), -1, `the opening names one list: ${opening}`);
	const end = source.indexOf(closing, start + opening.length);
	assert.isAbove(end, start, `the list's closing was found: ${closing}`);
	const names = [...source.slice(start, end).matchAll(/`(?:Git\.)?(\w+)`/g)].map((match) => match[1] ?? "");
	assert.strictEqual(new Set(names).size, names.length, "no member is listed twice");
	return names.sort();
};

/** Each `GitShape` member with its signature, TSDoc removed. */
const signatures = (): ReadonlyMap<string, string> => {
	const start = gitSource.indexOf("export interface GitShape {");
	const body = gitSource.slice(start, gitSource.indexOf("\n}\n", start)).replace(/\/\*\*(?:(?!\*\/)[\s\S])*\*\//g, "");
	const found = new Map<string, string>();
	for (const part of body.split(/\n\treadonly (?=\w+:)/).slice(1)) found.set(part.slice(0, part.indexOf(":")), part);
	assert.deepStrictEqual([...found.keys()].sort(), [...shapeMembers().keys()].sort(), "every member was read");
	assert.isAbove(found.size, SHAPE_FLOOR);
	return found;
};

const membersNaming = (type: string): ReadonlyArray<string> =>
	[...signatures()]
		.filter(([, signature]) => new RegExp(`\\b${type}\\b`).test(signature))
		.map(([name]) => name)
		.sort();

/** Each `GitCommand` constructor with its source, the next constructor's TSDoc left off. */
const constructors = (): ReadonlyMap<string, string> =>
	new Map(
		commandSource
			.split(/\n\tstatic readonly (?=\w+)/)
			.slice(1)
			.map((part) => [/^\w+/.exec(part)?.[0] ?? "", part.split("\n\t/**")[0] ?? ""]),
	);

const constructorsUsing = (text: string): ReadonlyArray<string> => {
	const names = [...constructors()].filter(([, source]) => source.includes(text)).map(([name]) => name);
	assert.isAbove(names.length, 0, `a constructor uses ${text}`);
	return names.sort();
};

describe("the member lists in the TSDoc", () => {
	it("DirtyWorktreeError names every member that can fail with it", () => {
		assert.deepStrictEqual(
			listed(gitSource, "Only the merge-shaped members (", ") can fail"),
			membersNaming("DirtyWorktreeError"),
		);
	});

	it("GitLocateOptions names every member that takes it", () => {
		assert.deepStrictEqual(
			listed(gitSource, "Options for the repository-locating reads (", ") and for"),
			membersNaming("GitLocateOptions"),
		);
	});

	it("Git.layer names every member that uses its FileSystem and Path", () => {
		const wrapped = [...gitSource.matchAll(/^\t\t(\w+): withPlatform\(/gm)].map((match) => match[1] ?? "").sort();
		assert.isAbove(wrapped.length, 0);
		assert.deepStrictEqual(
			listed(gitSource, "The members that read or write a file themselves (", ") use the"),
			wrapped,
		);
	});

	it("Git.makeNotARepository names every member that dies", () => {
		const start = gitSource.indexOf("static readonly makeNotARepository = ");
		const body = gitSource.slice(start, gitSource.indexOf("...overrides", start));
		const dying = [...body.matchAll(/unmodelledOutside\(\s*"(\w+)"/g)].map((match) => match[1] ?? "");
		assert.isAbove(dying.length, 10);
		const from = gitSource.indexOf("Every error names the `cwd` the call was given");
		const doc = gitSource.slice(from, gitSource.indexOf("The double models a call", from));
		assert.deepStrictEqual(
			dying.filter((name) => !doc.includes(`\`${name}\``)),
			[],
		);
	});

	it("untrusted mode names every patch member, a member over a command that passes --no-textconv", () => {
		const patches = constructorsUsing('"--no-textconv"');
		const members = [...shapeMembers().keys()].filter((name) => patches.some((patch) => name.startsWith(patch)));
		assert.deepStrictEqual(listed(runOptionsSource, "the patch members, ", "already pass"), members.sort());
	});

	it("GitCommand's redaction policy names every constructor that masks a value or an address", () => {
		assert.deepStrictEqual(
			listed(commandSource, "positional — a config value (", "), or an argument"),
			constructorsUsing("secretValue("),
		);
		assert.deepStrictEqual(
			listed(commandSource, "may be a URL embedding userinfo (", "past the subcommand)"),
			constructorsUsing("secretUrl("),
		);
	});
});
