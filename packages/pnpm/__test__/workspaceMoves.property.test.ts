// @module-tag property
// Random workspace files with a comment on every entry, written back with a
// map nested or moved: the text reads back as the value asked for, every
// comment is there once, and no setting that did not move changes place.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Result } from "effect";
import { PnpmWorkspaceFile } from "../src/PnpmWorkspaceFile.js";

/** A small seeded generator, so a failure names a seed that replays it. */
const random = (seed: number) => () => {
	seed = (seed * 1664525 + 1013904223) % 4294967296;
	return seed / 4294967296;
};

const SEEDS = Depth.pick({ sample: 300, full: 5_000 });
const TIMEOUT = Depth.pick({ sample: 60_000, full: 180_000 });
const NAMES = ["a", "'@s/b'", "rules", "entries", "unused", "default", "c"] as const;

type Entries = Record<string, string>;
interface Generated {
	readonly source: string;
	readonly value: Record<string, unknown>;
	readonly comments: number;
}

const generate = (seed: number): Generated => {
	const next = random(seed);
	const lines: Array<string> = [];
	let comments = 0;
	const note = () => `# n${comments++}.`;
	const map = (pad: string): Entries => {
		const held: Entries = {};
		for (const name of NAMES) {
			if (next() < 0.5) continue;
			if (next() < 0.4) lines.push(`${pad}${note()}`);
			if (next() < 0.2 && Object.keys(held).length > 0) lines.push("");
			const version = `${Math.floor(next() * 9)}.0.0`;
			lines.push(`${pad}${name}: ${version}${next() < 0.6 ? ` ${note()}` : ""}`);
			held[name.replaceAll("'", "")] = version;
		}
		if (Object.keys(held).length === 0) {
			lines.push(`${pad}z: 1.0.0 ${note()}`);
			held.z = "1.0.0";
		}
		return held;
	};
	const value: Record<string, unknown> = {};
	for (const setting of ["zeta", "overrides", "auditConfig", "catalogs", "alpha"]) {
		if (next() < 0.5) lines.push(note());
		if (setting === "overrides") {
			lines.push("overrides:");
			value.overrides = map("  ");
		} else if (setting === "auditConfig") {
			lines.push("auditConfig:");
			if (next() < 0.5) lines.push(`  ${note()}`);
			lines.push("  ignoreGhsas:");
			const ids = Array.from({ length: 1 + Math.floor(next() * 4) }, (_, i) => `GHSA-${i}`);
			for (const id of ids) {
				if (next() < 0.5) lines.push(`    ${note()}`);
				lines.push(`    - ${id}${next() < 0.5 ? ` ${note()}` : ""}`);
			}
			value.auditConfig = { ignoreGhsas: ids };
		} else if (setting === "catalogs") {
			lines.push("catalogs:");
			value.catalogs = Object.fromEntries(
				(next() < 0.5 ? ["default", "x"] : ["x", "default"]).map((name) => {
					if (next() < 0.5) lines.push(`  ${note()}`);
					lines.push(`  ${name}:`);
					return [name, map("    ")];
				}),
			);
		} else {
			lines.push(`${setting}: 1 ${note()}`);
			value[setting] = 1;
		}
	}
	return { source: `${lines.join("\n")}\n`, value, comments };
};

describe("PnpmWorkspaceFile#write over moved maps", () => {
	it(
		"loses no comment and moves nothing else",
		() => {
			for (let seed = 1; seed <= SEEDS; seed++) {
				const { source, value, comments } = generate(seed);
				const file = Result.getOrThrow(PnpmWorkspaceFile.parseResult(source));
				assert.deepStrictEqual(file.value, value, `seed ${seed}`);
				const { default: main, x } = value.catalogs as Record<"default" | "x", Entries>;
				const { auditConfig, ...others } = value;
				const ids = (auditConfig as Record<"ignoreGhsas", ReadonlyArray<string>>).ignoreGhsas;
				// Moved, and changed in the same write for two seeds of three.
				const ignore = [[...ids], ["GHSA-new", ...ids], [...ids, "GHSA-new"]][seed % 3];
				const target = {
					...others,
					audit: { ignore },
					overrides: { rules: value.overrides, unused: "ignore" },
					catalog: { entries: main, unused: "prune" },
					catalogs: { x: { entries: x, unused: "prune" } },
				};
				const out = file.write(target);
				const at = `seed ${seed}\n${source}---\n${out}`;
				// An item added to a list goes last, wherever the new value has it.
				const added = seed % 3 === 0 ? [] : ["GHSA-new"];
				const expected = { ...target, audit: { ignore: [...ids, ...added] } };
				assert.deepStrictEqual(Result.getOrThrow(PnpmWorkspaceFile.parseResult(out)).value, expected, at);
				for (let i = 0; i < comments; i++) assert.lengthOf(out.split(`# n${i}.`), 2, at);
				const order = [...out.matchAll(/^(\w+):/gm)].map(([, key]) => key).filter((key) => key !== "catalog");
				assert.deepStrictEqual(order, ["zeta", "overrides", "audit", "catalogs", "alpha"], at);
				assert.strictEqual(Result.getOrThrow(PnpmWorkspaceFile.parseResult(out)).write(target), out, at);
			}
		},
		TIMEOUT,
	);
});
