import { readFileSync } from "node:fs";

/** `src/Git.ts` as written: the one source the structural tests read the service's surface from. */
export const gitSource = readFileSync(new URL("../src/Git.ts", import.meta.url), "utf8");

/**
 * Each `GitShape` member, read from the interface's own text (`source`, `src/Git.ts` by default), and whether its TSDoc
 * opens `Mutating:`. The structural tests compare other views of the surface (the `makeTest` double, the shape `make`
 * returns, the mutating tuple) against this one, so a new member costs no edit in any of them.
 */
export const shapeMembers = (source: string = gitSource): ReadonlyMap<string, boolean> => {
	const start = source.indexOf("export interface GitShape {");
	const body = source.slice(start, source.indexOf("\n}\n", start));
	const members = new Map<string, boolean>();
	// The comment body stops at the first `*/`, which no comment body can contain. A lazy `[\s\S]*?` instead runs from a
	// documented option field (`readonly depth?:`, which the member pattern does not match) across to the next member,
	// handing that member the option's TSDoc, so a `Mutating:` member read as a reader.
	for (const match of body.matchAll(/\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*readonly (\w+):/g)) {
		const doc = (match[1] ?? "").replace(/^\s*\* ?/gm, "").trim();
		members.set(match[2] ?? "", doc.startsWith("Mutating:"));
	}
	return members;
};

/**
 * The fewest members a parse of `GitShape` may find: a guard against a walk that finds nothing, which would pass every
 * comparison. Well under the real count, so adding a member never touches it.
 */
export const SHAPE_FLOOR = 90;
