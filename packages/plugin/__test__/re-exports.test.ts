// The root re-exports part of `@effected/schemastore`, and API Extractor holds that part closed: every schemastore type
// a re-exported declaration names in code (a forgotten export) or in a `{@link}` (an unresolved link) must be exported
// here too, or the build reports it and CI fails. That surfaced only in this package's build, far from the schemastore
// edit that caused it (`KeywordFamily`, then the drift rules' types), so this test states the rule over schemastore's
// own rolled-up declarations, which the root `globalSetup` builds before every run.

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { assert, describe, it } from "@effect/vitest";

const PLUGIN = resolve(import.meta.dirname, "..");
const ROLLUP = resolve(PLUGIN, "..", "schemastore", "dist/prod/npm/pkg/index.d.ts");

// The names this root re-exports from schemastore, by their schemastore name (`defineConfig as defineSchemastore`
// counts as `defineConfig`).
const reExported = (): ReadonlySet<string> => {
	const source = readFileSync(join(PLUGIN, "src/index.ts"), "utf8");
	const block = /export\s*\{([^}]*)\}\s*from\s*"@effected\/schemastore"/.exec(source);
	assert.isNotNull(block, "the root re-exports from @effected/schemastore");
	return new Set(
		(block?.[1] ?? "")
			.split(",")
			.map((entry) => entry.trim().replace(/^type\s+/, ""))
			.filter((entry) => entry.length > 0)
			.map((entry) => entry.split(/\s+as\s+/)[0] ?? entry),
	);
};

const DECLARATION =
	/^(?:export\s+)?(?:declare\s+)?(?:abstract\s+)?(?:class|const|function|type|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)/;

interface Rollup {
	/** Every name schemastore's entry exports. */
	readonly exported: ReadonlySet<string>;
	/** Each top-level declaration's text, its TSDoc included, by name. */
	readonly blocks: ReadonlyMap<string, string>;
}

const readRollup = (): Rollup => {
	const lines = readFileSync(ROLLUP, "utf8").split("\n");
	const exported = new Set<string>();
	const blocks = new Map<string, string>();
	let pending: Array<string> = [];
	let current: { name: string; lines: Array<string> } | undefined;
	const close = () => {
		if (current !== undefined) {
			blocks.set(
				current.name,
				[...(blocks.has(current.name) ? [blocks.get(current.name)] : []), ...current.lines].join("\n"),
			);
		}
		current = undefined;
	};
	for (const line of lines) {
		const list = /^export\s+(?:type\s+)?\{([^}]*)\}/.exec(line);
		if (list !== null) {
			close();
			for (const entry of (list[1] ?? "").split(",")) {
				const name = entry
					.trim()
					.replace(/^type\s+/, "")
					.split(/\s+as\s+/)
					.at(-1);
				if (name !== undefined && name.length > 0) exported.add(name);
			}
			continue;
		}
		if (line.startsWith("/**")) {
			close();
			pending = [line];
			continue;
		}
		if (pending.length > 0 && current === undefined && !DECLARATION.test(line)) {
			pending.push(line);
			continue;
		}
		const declared = DECLARATION.exec(line);
		if (declared !== null) {
			close();
			const name = declared[1] ?? "";
			if (line.startsWith("export ")) exported.add(name);
			current = { name, lines: [...pending, line] };
			pending = [];
			continue;
		}
		current?.lines.push(line);
	}
	close();
	return { exported, blocks };
};

// The schemastore exports a declaration needs beside it: every identifier in its code, and the first name of every
// `{@link}` that is not package-qualified. Comments are removed before the code is read, so prose that mentions a name
// in backticks needs nothing.
const references = (text: string, exported: ReadonlySet<string>): ReadonlySet<string> => {
	const needed = new Set<string>();
	for (const link of text.matchAll(/\{@link\s+\(?([A-Za-z_$][\w$]*)/g)) {
		if (link[1] !== undefined && exported.has(link[1])) needed.add(link[1]);
	}
	const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
	for (const word of code.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)) {
		if (word[1] !== undefined && exported.has(word[1])) needed.add(word[1]);
	}
	return needed;
};

const missing = (names: ReadonlySet<string>, rollup: Rollup): ReadonlyArray<string> => {
	const found: Array<string> = [];
	for (const name of names) {
		for (const needed of references(rollup.blocks.get(name) ?? "", rollup.exported)) {
			if (!names.has(needed)) found.push(`${name} needs ${needed}`);
		}
	}
	return [...new Set(found)].sort();
};

describe("the root's schemastore re-exports", () => {
	const rollup = readRollup();
	const names = reExported();

	it("control: every re-exported name is a schemastore export with a declaration the walk read", () => {
		assert.isAbove(names.size, 10);
		for (const name of names) {
			assert.isTrue(rollup.exported.has(name), `${name} is exported by schemastore`);
			assert.isTrue(rollup.blocks.has(name), `${name} has a declaration in the rollup`);
		}
	});

	it("control: dropping a type a re-export names is caught", () => {
		const without = new Set([...names].filter((name) => name !== "ChangeRules"));
		assert.include(missing(without, rollup), "DriftPolicy needs ChangeRules");
	});

	it("re-exports every schemastore type its re-exported declarations name", () => {
		assert.deepStrictEqual(missing(names, rollup), []);
	});
});
