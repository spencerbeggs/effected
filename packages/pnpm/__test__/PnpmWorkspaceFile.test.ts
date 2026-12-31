// PnpmWorkspaceFile: the pnpm-workspace.yaml editor. Ported from
// rolldown-pnpm-config's package/__test__/cli/workspace-file.test.ts and
// workspace-style.test.ts (every case but the findWorkspaceFile walk, which
// is not ported: discovery is @effected/workspaces' job), plus the typed
// failure and hostile-input rows.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as YamlLint from "@effected/yaml/YamlLint";
import { Effect, Equal, Result } from "effect";
import { vi } from "vitest";
import { PnpmWorkspaceFile, PnpmWorkspaceFileError } from "../src/PnpmWorkspaceFile.js";

// A module's exports cannot be replaced in place, so the module is served with a call-through spy on `observe`.
// `{ spy: true }` fails as the module loads: Vitest runs the `message` getter of `YamlStyleConflictError` on its prototype.
vi.mock("@effected/yaml/YamlLint", async (importOriginal) => {
	const original = await importOriginal<typeof YamlLint>();
	return { ...original, observe: vi.fn(original.observe) };
});

// Stored as `.yaml.txt` so the pre-commit YAML formatter cannot normalize away
// the very style each fixture is named for.
const FIXTURES = join(import.meta.dirname, "fixtures", "workspace-style");
const fixture = (name: string): string => readFileSync(join(FIXTURES, `${name}.txt`), "utf8");

const read = (source: string): PnpmWorkspaceFile => {
	const result = PnpmWorkspaceFile.parseResult(source);
	if (Result.isFailure(result)) throw new Error("fixture did not parse");
	return result.success;
};
const valueOfText = (source: string): Record<string, unknown> => ({ ...read(source).value });
const write = (source: string, next: Record<string, unknown>): string => read(source).write(next);

interface Catalogs {
	catalogs: { effected: Record<string, string> };
}

/** The source with `effect` bumped to ~4.1.1, everything else as parsed. */
const bumpEffect = (source: string): Record<string, unknown> => {
	const ws = valueOfText(source) as unknown as Catalogs;
	ws.catalogs.effected.effect = "~4.1.1";
	return ws as unknown as Record<string, unknown>;
};

describe("PnpmWorkspaceFile (workspace-file.test.ts)", () => {
	it("parses and renders deterministically and idempotently", () => {
		const parsed = valueOfText('publicHoistPattern:\n  - "@types/*"\npackages:\n  - pkg/*\n');
		assert.deepStrictEqual(parsed, { publicHoistPattern: ["@types/*"], packages: ["pkg/*"] });
		const once = PnpmWorkspaceFile.render(parsed);
		assert.strictEqual(PnpmWorkspaceFile.render(valueOfText(once)), once); // idempotent
		assert.deepStrictEqual(valueOfText(""), {});
	});

	it("treats a top-level sequence as an empty workspace, not an index-keyed record", () => {
		assert.deepStrictEqual(valueOfText("- a\n- b\n"), {});
	});
});

describe("PnpmWorkspaceFile.canonicalize", () => {
	it("sorts primitive arrays lexicographically", () => {
		assert.deepStrictEqual(PnpmWorkspaceFile.canonicalize({ a: ["swc", "esbuild", "sharp"] }), {
			a: ["esbuild", "sharp", "swc"],
		});
	});

	it("preserves arrays that contain objects", () => {
		const v = { a: [{ x: 2 }, { x: 1 }] };
		assert.deepStrictEqual(PnpmWorkspaceFile.canonicalize(v), { a: [{ x: 2 }, { x: 1 }] });
	});

	it("alpha-sorts object keys recursively", () => {
		const sorted = PnpmWorkspaceFile.canonicalize({ b: 1, a: { d: 1, c: 2 } }) as Record<
			string,
			Record<string, number>
		>;
		assert.deepStrictEqual(Object.keys(sorted), ["a", "b"]);
		assert.deepStrictEqual(Object.keys(sorted.a ?? {}), ["c", "d"]);
	});

	it("sorts keys and primitive arrays by code unit, independent of locale", () => {
		assert.deepStrictEqual(Object.keys(PnpmWorkspaceFile.canonicalize({ b: 1, B: 2, a: 3 }) as object), [
			"B",
			"a",
			"b",
		]);
		assert.deepStrictEqual(PnpmWorkspaceFile.canonicalize(["b", "B", "a"]), ["B", "a", "b"]);
	});
});

describe("PnpmWorkspaceFile.inferStyle (workspace-style.test.ts)", () => {
	it("reads double quotes, indented sequences and 2-space indent", () => {
		const style = PnpmWorkspaceFile.inferStyle(fixture("double-indented.yaml"));
		assert.strictEqual(style.indent, 2);
		assert.strictEqual(style.indentSequences, true);
		assert.strictEqual(style.quoteStyle, "double");
		assert.strictEqual(style.lineWidth, 0);
	});

	it("reads single quotes and unindented sequences", () => {
		const style = PnpmWorkspaceFile.inferStyle(fixture("single-unindented.yaml"));
		assert.strictEqual(style.indent, 2);
		assert.strictEqual(style.indentSequences, false);
		assert.strictEqual(style.quoteStyle, "single");
	});

	it("reads a 4-space indent", () => {
		const style = PnpmWorkspaceFile.inferStyle(fixture("four-space.yaml"));
		assert.strictEqual(style.indent, 4);
		assert.strictEqual(style.indentSequences, true);
	});

	it("takes the dominant quote style of a mixed file", () => {
		assert.strictEqual(PnpmWorkspaceFile.inferStyle(fixture("mixed-quotes.yaml")).quoteStyle, "double");
	});

	it("falls back to the historical defaults for dimensions with no votes", () => {
		const style = PnpmWorkspaceFile.inferStyle(fixture("no-votes.yaml"));
		assert.strictEqual(style.indent, 2);
		assert.strictEqual(style.indentSequences, false);
		assert.strictEqual(style.quoteStyle, "single");
	});
});

describe("PnpmWorkspaceFile#write (workspace-style.test.ts)", () => {
	for (const name of ["double-indented.yaml", "single-unindented.yaml", "four-space.yaml"]) {
		it(`changes only the changed line in ${name}`, () => {
			const source = fixture(name);
			assert.strictEqual(
				write(source, bumpEffect(source)),
				source.replace('effect": ~4.1.0', 'effect": ~4.1.1').replace("effect': ~4.1.0", "effect': ~4.1.1"),
			);
		});

		it(`keeps the quotes and trailing comment of a changed scalar in ${name}`, () => {
			const source = fixture(name);
			const ws = valueOfText(source) as unknown as Catalogs;
			ws.catalogs.effected["@effect/ai-anthropic"] = "~4.1.1";
			assert.strictEqual(
				write(source, ws as unknown as Record<string, unknown>),
				source.replace("~4.1.0 # pinned", "~4.1.1 # pinned"),
			);
		});
	}

	it("keeps a changed plain scalar plain when its siblings quote theirs", () => {
		const source = "catalog:\n  a: 1.0.0 # plain\n  'b': '2.0.0'\n  'c': '3.0.0'\n  'd': '4.0.0'\n";
		const ws = valueOfText(source) as { catalog: Record<string, string> };
		ws.catalog.a = "1.1.0";
		assert.strictEqual(write(source, ws), source.replace("1.0.0", "1.1.0"));
	});

	it("inserts new keys and sequences in the file's own style", () => {
		const source = fixture("double-indented.yaml");
		const next = bumpEffect(source) as Record<string, unknown> & Catalogs;
		next.catalogs.effected["@effect/vitest"] = "~4.1.1";
		next.publicHoistPattern = ["@types/*"];
		const out = write(source, next);
		assert.include(out, '    "effect": ~4.1.1\n    "@effect/vitest": ~4.1.1\n');
		assert.isTrue(out.endsWith('publicHoistPattern:\n  - "@types/*"\n'));
		assert.include(out, "# Repo workspace — hand-maintained.\n");
		assert.include(out, "# pinned with the kit");
		assert.deepStrictEqual(valueOfText(out), next);
	});

	it("keeps the author's key order and removes dropped keys in place", () => {
		const source = fixture("single-unindented.yaml");
		const { minimumReleaseAgeExclude: _dropped, ...next } = valueOfText(source);
		assert.strictEqual(write(source, next), source.slice(0, source.indexOf("minimumReleaseAgeExclude:")));
	});

	it("removes a key set to undefined in place, keeping comments", () => {
		const source = "# keep\npackages:\n  - a\nfoo: 1 # x\n";
		assert.strictEqual(write(source, { ...valueOfText(source), foo: undefined }), "# keep\npackages:\n  - a\n");
	});

	it("removes a nested key set to undefined in place", () => {
		const source = "# keep\ncatalog:\n  a: 1.0.0 # a\n  b: 2.0.0\n";
		const next = { catalog: { a: "1.0.0", b: undefined } };
		assert.strictEqual(write(source, next), "# keep\ncatalog:\n  a: 1.0.0 # a\n");
	});

	it("keeps an undefined array element, written as null as JSON does", () => {
		const out = write("packages:\n  - a\n", { packages: ["a", undefined] });
		assert.deepStrictEqual(valueOfText(out), { packages: ["a", null] });
	});

	it("is a no-op when nothing changed, including a reordered sequence", () => {
		const source = fixture("double-indented.yaml");
		const next = valueOfText(source) as { packages: string[] };
		next.packages = [...next.packages].reverse();
		assert.strictEqual(write(source, next), source);
	});

	it("renders an empty or new file exactly as render does", () => {
		const next = { packages: ["pkg/*"], catalogs: { silk: { "@types/node": "^24.0.0" } } };
		assert.strictEqual(write("", next), PnpmWorkspaceFile.render(next));
		assert.strictEqual(write("\n  \n", next), PnpmWorkspaceFile.render(next));
	});

	it("re-renders in the inferred style when the source is not a mapping", () => {
		// A top-level sequence votes for double quotes but not for nested-sequence indentation.
		const next = { publicHoistPattern: ["@types/*"] };
		assert.strictEqual(write('- "a"\n', next), 'publicHoistPattern:\n- "@types/*"\n');
	});

	it("adds one item to an all-quoted list without touching the others", () => {
		const source = 'onlyBuiltDependencies:\n  - "esbuild"\n  - "sharp"\nstrictDepBuilds: true\n';
		const out = write(source, { onlyBuiltDependencies: ["esbuild", "sharp", "zz"], strictDepBuilds: true });
		assert.strictEqual(out, 'onlyBuiltDependencies:\n  - "esbuild"\n  - "sharp"\n  - "zz"\nstrictDepBuilds: true\n');
	});

	it("removes one item from a list without touching the others", () => {
		const source = "onlyBuiltDependencies:\n- 'esbuild' # native\n- 'sharp'\n- 'swc'\n";
		const out = write(source, { onlyBuiltDependencies: ["esbuild", "swc"] });
		assert.strictEqual(out, "onlyBuiltDependencies:\n- 'esbuild' # native\n- 'swc'\n");
	});

	it("quotes a new key where the file quotes keys by choice", () => {
		const source = fixture("double-indented.yaml");
		const next = valueOfText(source) as unknown as Catalogs;
		next.catalogs.effected.vitest = "^4.0.0";
		assert.include(
			write(source, next as unknown as Record<string, unknown>),
			'    "effect": ~4.1.0\n    "vitest": ^4.0.0\n',
		);
	});

	it("leaves a new key plain where the file quotes only what it must", () => {
		const source = 'catalogs:\n  effected:\n    "@effect/vitest": ~4.1.0\n    effect: ~4.1.0\n';
		const out = write(source, {
			catalogs: { effected: { "@effect/vitest": "~4.1.0", effect: "~4.1.0", vitest: "^4.0.0" } },
		});
		assert.strictEqual(out, `${source}    vitest: ^4.0.0\n`);
	});

	it("keeps CRLF line endings on both the splice and the insert path", () => {
		const source = "packages:\r\n  - pkg/*\r\ncatalogs:\r\n  silk:\r\n    typescript: ^5.8.0\r\n";
		const out = write(source, {
			packages: ["pkg/*"],
			catalogs: { silk: { typescript: "^5.9.0" } },
			strictDepBuilds: true,
		});
		assert.strictEqual(
			out,
			"packages:\r\n  - pkg/*\r\ncatalogs:\r\n  silk:\r\n    typescript: ^5.9.0\r\nstrictDepBuilds: true\r\n",
		);
	});

	it("keeps the comments of a CRLF file with a blank line before a flow catalog", () => {
		const source = "# my workspace\r\npackages:\r\n  - a # app\r\n\r\ncatalog: { react: 19.0.0, vue: 3.0.0 }\r\n";
		const next = { packages: ["a", "b"], catalog: { react: "19.0.0", vue: "3.0.0" }, nodeLinker: "hoisted" };
		const out = write(source, next);
		assert.isTrue(out.startsWith("# my workspace\r\npackages:\r\n  - a # app\r\n"), JSON.stringify(out));
		assert.deepStrictEqual(valueOfText(out), next);
		assert.notMatch(out, /[^\r]\n/);
	});

	it("never leaves a dangling alias when an anchored node changes", () => {
		const source = "onlyBuiltDependencies: &b\n  - esbuild\nignoredBuiltDependencies: *b\n";
		const next = { onlyBuiltDependencies: ["esbuild", "sharp"], ignoredBuiltDependencies: ["esbuild"] };
		assert.deepStrictEqual(valueOfText(write(source, next)), next);
	});

	it("does not change an alias's value when a scalar under its anchor is spliced", () => {
		const source = "catalogs:\n  a:\n    effect: &v ~4.1.0\n  b:\n    effect: *v\n";
		const next = { catalogs: { a: { effect: "~4.1.1" }, b: { effect: "~4.1.0" } } };
		assert.deepStrictEqual(valueOfText(write(source, next)), next);
	});

	it("drops the inner comment of a map it replaces whole, also under a key that is a number", () => {
		for (const name of ["18", "a18", "'18'"]) {
			const source = `catalogs:\n  ${name}:\n    # about react\n    react: ^18.0.0\n  other:\n    react: ^19.0.0\n`;
			const key = name.replaceAll("'", "");
			assert.strictEqual(
				write(source, { catalogs: { [key]: { vue: "^3" }, other: { react: "^19.0.0" } } }),
				`catalogs:\n  ${name}:\n    vue: ^3\n  other:\n    react: ^19.0.0\n`,
			);
		}
	});

	it("never writes a key that collides with an existing non-string key", () => {
		const out = write("1: a\n", { "1": "b" });
		assert.deepStrictEqual(valueOfText(out), { "1": "b" });
		assert.lengthOf(out.trim().split("\n"), 1);
	});
});

describe("PnpmWorkspaceFile#write: a map that moves keeps its comments", () => {
	it("opens a section around a flat map", () => {
		const source =
			"# top\npackages: [] # p\nzeta: 1\n# block\noverrides:\n  # CVE pin\n  a: 1.0.0 # why\nauditLevel: low\n";
		const next = { packages: [], zeta: 1, overrides: { rules: { a: "1.0.0" }, unused: "ignore" }, auditLevel: "low" };
		assert.strictEqual(
			write(source, next),
			"# top\npackages: [] # p\nzeta: 1\n# block\noverrides:\n  rules:\n    # CVE pin\n    a: 1.0.0 # why\n  unused: ignore\nauditLevel: low\n",
		);
	});

	it("edits the moved map in the same write", () => {
		const source = "overrides:\n  # one\n  a: 1.0.0 # a\n  b: 1.0.0 # b\n  c: 1.0.0 # c\n";
		assert.strictEqual(
			write(source, { overrides: { rules: { a: "1.0.0", b: "2.0.0", d: "1.0.0" }, unused: "warn" } }),
			"overrides:\n  rules:\n    # one\n    a: 1.0.0 # a\n    b: 2.0.0 # b\n    d: 1.0.0\n  unused: warn\n",
		);
	});

	it("opens a section inside a named catalog and leaves the others alone", () => {
		const source = "catalogs:\n  x:\n    a: ^1.0.0 # a\n  # y\n  y:\n    # b\n    b: ^1.0.0\n# z\nz: 1\n";
		const next = {
			catalogs: { x: { a: "^1.0.0" }, y: { entries: { b: "^1.0.0" }, unused: "prune" } },
			z: 1,
		};
		assert.strictEqual(
			write(source, next),
			"catalogs:\n  x:\n    a: ^1.0.0 # a\n  # y\n  y:\n    entries:\n      # b\n      b: ^1.0.0\n    unused: prune\n# z\nz: 1\n",
		);
	});

	it("moves catalogs.default to catalog.entries, beside the named catalogs", () => {
		const source =
			"# top\ncatalogs: # t\n  # d\n  default:\n    # r\n    react: ^19.0.0 # why\n  # y\n  y:\n    b: ^1.0.0 # b\n# z\nz: 1\n";
		const next = {
			catalog: { entries: { react: "^19.0.0" }, unused: "prune" },
			catalogs: { y: { b: "^1.0.0" } },
			z: 1,
		};
		assert.strictEqual(
			write(source, next),
			"# top\ncatalogs: # t\n  # y\n  y:\n    b: ^1.0.0 # b\ncatalog:\n  # d\n  entries:\n    # r\n    react: ^19.0.0 # why\n  unused: prune\n# z\nz: 1\n",
		);
	});

	it("puts catalog where a catalogs holding only the default was", () => {
		const source = "# cats\ncatalogs:\n  default:\n    react: ^19.0.0 # why\nz: 1 # z\n";
		assert.strictEqual(
			write(source, { catalog: { entries: { react: "^19.0.0" }, unused: "prune" }, z: 1 }),
			"# cats\ncatalog:\n  entries:\n    react: ^19.0.0 # why\n  unused: prune\nz: 1 # z\n",
		);
		assert.strictEqual(
			write(source, { catalog: { react: "^19.0.0" }, z: 1 }),
			"# cats\ncatalog:\n  react: ^19.0.0 # why\nz: 1 # z\n",
		);
	});

	const assertMoves = (source: string, next: Record<string, unknown>, expected: string): void => {
		assert.strictEqual(write(source, next), expected);
		const explicit = source.replace(/^( *)(\w+): #/gm, "$1? $2\n$1: #");
		assert.notStrictEqual(explicit, source);
		assert.strictEqual(write(explicit, next), expected);
	};

	it("keeps the comment behind the colon of a moved section, with a question mark or without", () => {
		for (const [source, next, expected] of [
			[
				"overrides: # t\n  a: 1.0.0\n  b: 1.0.0\n",
				{ overrides: { rules: { a: "1.0.0", b: "1.0.0" }, unused: "warn" } },
				"overrides: # t\n  rules:\n    a: 1.0.0\n    b: 1.0.0\n  unused: warn\n",
			],
			[
				"catalogs: # t\n  default: # d\n    react: ^19.0.0\n",
				{ catalog: { react: "^19.0.0" } },
				"catalog: # t\n  react: ^19.0.0\n",
			],
			[
				"catalogs: # t\n  default: # d\n    react: ^19.0.0\n  y:\n    b: ^1.0.0\n",
				{ catalog: { react: "^19.0.0" }, catalogs: { y: { b: "^1.0.0" } } },
				"catalogs: # t\n  y:\n    b: ^1.0.0\ncatalog: # d\n  react: ^19.0.0\n",
			],
			[
				"catalogs: # t\n  x: # d\n    react: ^19.0.0\n",
				{ catalogs: { z: { react: "^19.0.0" } } },
				"catalogs: # t\n  z: # d\n    react: ^19.0.0\n",
			],
			[
				"auditConfig: # t\n  ignoreGhsas: # d\n    - GHSA-1\n",
				{ audit: { ignore: ["GHSA-1"] } },
				"audit: # t\n  ignore: # d\n    - GHSA-1\n",
			],
		] as const) {
			assertMoves(source, next, expected);
		}
	});

	it("drops the comment behind the colon of a section left empty by a move into one that is there already", () => {
		// `# t` has no place left: its section is gone, and the line of `audit` is another one's.
		assertMoves(
			"auditConfig: # t\n  ignoreGhsas: # d\n    - GHSA-1\naudit:\n  level: low\n",
			{ audit: { level: "low", ignore: ["GHSA-1"] } },
			"audit:\n  level: low\n  ignore: # d\n    - GHSA-1\n",
		);
	});

	it("moves a list into a section that is there already", () => {
		const source =
			"# ac\nauditConfig:\n  # ig\n  ignoreGhsas:\n    - GHSA-1 # because\naudit:\n  level: low # l\nz: 1\n";
		assert.strictEqual(
			write(source, { audit: { level: "low", ignore: ["GHSA-1"] }, z: 1 }),
			"audit:\n  level: low # l\n  # ac\n  # ig\n  ignore:\n    - GHSA-1 # because\nz: 1\n",
		);
	});

	const ignoring =
		"# top\nauditConfig:\n  ignoreGhsas:\n    # why x\n    - GHSA-x # until 2027\n    # why y\n    - GHSA-y\nzeta: 1\n";
	const X = "    # why x\n    - GHSA-x # until 2027\n";
	const Y = "    # why y\n    - GHSA-y\n";
	const M = "    - GHSA-m\n";
	for (const [change, ignore, items] of [
		["nothing", ["GHSA-x", "GHSA-y"], X + Y],
		["an item added at the end", ["GHSA-x", "GHSA-y", "GHSA-m"], X + Y + M],
		["an item added at the start", ["GHSA-m", "GHSA-x", "GHSA-y"], X + Y + M],
		["an item added between", ["GHSA-x", "GHSA-m", "GHSA-y"], X + Y + M],
		["the last item removed", ["GHSA-x"], X],
		["the first item removed", ["GHSA-y"], Y],
	] as const) {
		it(`moves a list and changes it in one write: ${change}`, () => {
			assert.strictEqual(
				write(ignoring, { audit: { ignore: [...ignore] }, zeta: 1 }),
				`# top\naudit:\n  ignore:\n${items}zeta: 1\n`,
			);
		});
	}

	for (const [name, above, left] of [
		["is dropped where the items have their own", "  # why a\n  - a # t\n  # why b\n  - b\n", "  # why b\n  - b\n"],
		["stays where no other item has one", "  # the list\n  - a\n  - b\n", "  # the list\n  - b\n"],
		[
			"is dropped up to a blank line",
			"  # the list\n\n  # why a\n  # more\n  - a\n  # why b\n  - b\n",
			"  # the list\n\n  # why b\n  - b\n",
		],
	] as const) {
		it(`the comment above a removed first item ${name}`, () => {
			assert.strictEqual(write(`l: # t\n${above}z: 1\n`, { l: ["b"], z: 1 }), `l: # t\n${left}z: 1\n`);
		});
	}

	it("does not take a list that shares too little for the one that left", () => {
		const source = "old:\n  - a # a\n  - b\n  - c\nz: 1\n";
		assert.strictEqual(write(source, { z: 1, fresh: ["a", "d"] }), "z: 1\nfresh:\n  - a\n  - d\n");
	});

	it("tells a package named like the section key from the section", () => {
		const source = "overrides:\n  rules: 1.0.0 # a package\n";
		assert.strictEqual(
			write(source, { overrides: { rules: { rules: "1.0.0" }, unused: "warn" } }),
			"overrides:\n  rules:\n    rules: 1.0.0 # a package\n  unused: warn\n",
		);
	});

	it("keeps a flow map as it is under its new key", () => {
		assert.strictEqual(
			write("overrides: {a: 1.0.0} # c\nz: 1\n", { overrides: { rules: { a: "1.0.0" }, unused: "warn" }, z: 1 }),
			"overrides:\n  rules: {a: 1.0.0} # c\n  unused: warn\nz: 1\n",
		);
	});

	it("does not move a map into a section another map just went under", () => {
		const source = "overrides:\n  a: 1.0.0 # o\n  b: 1.0.0\ncatalogs:\n  default:\n    a: 1.0.0 # c\n";
		const next = { overrides: { rules: { a: "1.0.0", b: "1.0.0" } }, catalog: { entries: { a: "1.0.0" } } };
		assert.strictEqual(
			write(source, next),
			"overrides:\n  rules:\n    a: 1.0.0 # o\n    b: 1.0.0\ncatalog:\n  entries:\n    a: 1.0.0 # c\n",
		);
	});

	it("does not take a setting that shares a key for one that moved", () => {
		const source = "x:\n  enabled: true # about x\nz: 1\n";
		const out = write(source, { y: { enabled: false, other: 1 }, z: 1 });
		assert.notInclude(out, "# about x");
		assert.deepStrictEqual(valueOfText(out), { y: { enabled: false, other: 1 }, z: 1 });
	});

	it("keeps everything outside a map it replaces whole", () => {
		const source = "# top\nzeta: 1 # z\n# block\noverrides:\n  # gone\n  a: 1.0.0\nalpha: 1 # a\n";
		assert.strictEqual(
			write(source, { zeta: 1, overrides: { b: "2.0.0" }, alpha: 1 }),
			"# top\nzeta: 1 # z\n# block\noverrides:\n  b: 2.0.0\nalpha: 1 # a\n",
		);
		assert.strictEqual(
			write(source, { zeta: 1, overrides: {}, alpha: 1 }),
			"# top\nzeta: 1 # z\n# block\noverrides: {}\nalpha: 1 # a\n",
		);
	});

	it("takes every comment above the first entry of a map it replaces whole, and none on the line of its key", () => {
		assert.strictEqual(
			write("overrides: # kept\n  # gone\n\n  # gone too\n  a: 1.0.0\nalpha: 1\n", {
				overrides: { b: "2.0.0" },
				alpha: 1,
			}),
			"overrides: # kept\n  b: 2.0.0\nalpha: 1\n",
		);
		assert.strictEqual(
			write("overrides:\r\n  # gone\r\n  a: 1.0.0\r\n", { overrides: { b: "2.0.0" } }),
			"overrides:\r\n  b: 2.0.0\r\n",
		);
	});

	it("writes a block when every key of the file is replaced", () => {
		assert.strictEqual(write("a: 1\n", { b: 1 }), "b: 1\n");
	});

	it("keeps CRLF, a byte order mark and an anchor another setting reads", () => {
		const next = { overrides: { rules: { a: 1 }, unused: "warn" } };
		assert.strictEqual(
			write("overrides:\r\n  a: 1 # c\r\n", next),
			"overrides:\r\n  rules:\r\n    a: 1 # c\r\n  unused: warn\r\n",
		);
		assert.strictEqual(
			write("\uFEFFoverrides:\n  a: 1 # c\n", next),
			"\uFEFFoverrides:\n  rules:\n    a: 1 # c\n  unused: warn\n",
		);
		assert.strictEqual(
			write("\uFEFFoverrides:\r\n  a: 1 # c\r\n", next),
			"\uFEFFoverrides:\r\n  rules:\r\n    a: 1 # c\r\n  unused: warn\r\n",
		);
		assert.strictEqual(
			write("overrides: &o\n  a: 1 # c\nother: *o\n", { ...next, other: { a: 1 } }),
			"overrides:\n  rules: &o\n    a: 1 # c\n  unused: warn\nother: *o\n",
		);
	});
});

describe("PnpmWorkspaceFile.parse failures and hostile input", () => {
	it.effect("fails malformed YAML through the typed channel, in both forms", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(PnpmWorkspaceFile.parse("packages: [unclosed\n"));
			assert.instanceOf(error, PnpmWorkspaceFileError);
			assert.strictEqual(error._tag, "PnpmWorkspaceFileError");
			assert.strictEqual(error.reason, "invalid-yaml");
			assert.isString(error.message);
			const result = PnpmWorkspaceFile.parseResult("packages: [unclosed\n");
			assert.isTrue(Result.isFailure(result));
		}),
	);

	it.effect("parse decodes the same file as parseResult", () =>
		Effect.gen(function* () {
			const file = yield* PnpmWorkspaceFile.parse("packages:\n  - pkg/*\n");
			assert.deepStrictEqual(file.value, { packages: ["pkg/*"] });
			assert.strictEqual(file.source, "packages:\n  - pkg/*\n");
		}),
	);

	it("never defects on deeply nested input", () => {
		const text = `a: ${"[".repeat(20000)}${"]".repeat(20000)}\n`;
		const result = PnpmWorkspaceFile.parseResult(text);
		assert.isTrue(Result.isFailure(result));
		if (Result.isFailure(result)) assert.strictEqual(result.failure.reason, "invalid-yaml");
	});

	it("a __proto__ key is an own data property and pollutes nothing", () => {
		const file = read("__proto__:\n  polluted: true\npackages:\n  - a\n");
		assert.isTrue(Object.hasOwn(file.value, "__proto__"));
		assert.isUndefined(({} as Record<string, unknown>).polluted);
		const out = file.write({ packages: ["a"], ["__proto__"]: { polluted: true } } as Record<string, unknown>);
		assert.isString(out);
		assert.isUndefined(({} as Record<string, unknown>).polluted);
	});

	it("an inherited key name is never read as present", () => {
		// "constructor" is absent from the source; writing it must add it, not skip it as already there.
		const out = write("packages:\n  - a\n", { packages: ["a"], constructor: "x" });
		assert.deepStrictEqual(valueOfText(out), { packages: ["a"], constructor: "x" });
	});

	it("a multi-document stream is refused on read", () => {
		const source = "packages:\n  - a\n---\npackages:\n  - b\n";
		const parsed = PnpmWorkspaceFile.parseResult(source);
		if (Result.isSuccess(parsed)) return assert.fail("only the first document would be read");
		assert.strictEqual(parsed.failure.reason, "invalid-yaml");
		assert.include(parsed.failure.message, "MultiDocumentStream at 3:1");
	});

	it("text the reader refuses makes no file, so no write replaces it", () => {
		const failsTyped = (run: () => unknown): void => {
			try {
				run();
			} catch (error) {
				assert.instanceOf(error, PnpmWorkspaceFileError);
				assert.strictEqual((error as PnpmWorkspaceFileError).reason, "invalid-yaml");
				return;
			}
			assert.fail("expected a typed failure");
		};
		for (const source of ["packages:\n  - a\n---\npackages:\n  - b\n", "a: [unclosed\n", "a: 1\na: 2\n"]) {
			failsTyped(() => PnpmWorkspaceFile.make({ source }));
			// The constructor and a decode take any string: such a file has no value and cannot be written.
			const file = new PnpmWorkspaceFile({ source });
			failsTyped(() => file.value);
			failsTyped(() => file.write({ packages: ["a"] }));
			const written = file.writeResult({ packages: ["a"] });
			assert.isTrue(Result.isFailure(written) && written.failure.reason === "invalid-yaml");
		}
	});

	it("make takes empty text and a document that is no mapping, which read as empty", () => {
		for (const source of ["", " \n", "- a\n", "a\n"]) {
			assert.deepStrictEqual(PnpmWorkspaceFile.make({ source }).value, {}, JSON.stringify(source));
		}
	});

	it("value is derived from source: the only field", () => {
		const file = PnpmWorkspaceFile.make({ source: "a: 1\n" });
		assert.deepStrictEqual(file.value, { a: 1 });
		assert.deepStrictEqual(Object.keys(PnpmWorkspaceFile.fields), ["source"]);
		assert.isTrue(Equal.equals(file, PnpmWorkspaceFile.make({ source: "a: 1\n" })));
		assert.strictEqual(file.value, file.value, "memoised");
	});
});

describe("PnpmWorkspaceFile write/render: values with no YAML form fail typed", () => {
	const deep = (n: number): Record<string, unknown> => {
		const root: Record<string, unknown> = {};
		let at = root;
		for (let i = 0; i < n; i++) {
			const child: Record<string, unknown> = {};
			at.x = child;
			at = child;
		}
		return root;
	};
	const cyclic = (): Record<string, unknown> => {
		const a: Record<string, unknown> = {};
		a.self = a;
		return a;
	};
	const hostile: ReadonlyArray<readonly [string, () => Record<string, unknown>]> = [
		["a 20k-deep value", () => deep(20000)],
		["a cycle", cyclic],
		["a function", () => ({ a: () => 1 })],
		["a symbol", () => ({ a: Symbol("s") })],
		["a Map", () => ({ a: new Map([["b", 1]]) })],
		["an empty Map in a list", () => ({ a: [new Map()] })],
		["a Set", () => ({ a: { b: new Set([1]) } })],
		["an invalid Date", () => ({ a: new Date(Number.NaN) })],
		[
			"an instance of a class",
			() => ({
				a: new (class Point {
					x = 1;
				})(),
			}),
		],
		[
			"a throwing getter",
			() =>
				Object.defineProperty({}, "a", {
					enumerable: true,
					get: () => {
						throw new Error("getter");
					},
				}),
		],
		[
			"a throwing proxy",
			() =>
				new Proxy(
					{},
					{
						ownKeys: () => {
							throw new Error("proxy");
						},
					},
				) as Record<string, unknown>,
		],
	];
	const sources = ["", "a: 1\n", "- x\n"];

	for (const [name, make] of hostile) {
		it(`${name}: render and write return Failure(unrepresentable), never throw`, () => {
			const rendered = PnpmWorkspaceFile.renderResult(make());
			assert.isTrue(Result.isFailure(rendered));
			if (Result.isFailure(rendered)) assert.strictEqual(rendered.failure.reason, "unrepresentable");
			for (const source of sources) {
				const written = read(source).writeResult(make());
				assert.isTrue(Result.isFailure(written), source);
				if (Result.isFailure(written)) assert.strictEqual(written.failure.reason, "unrepresentable");
			}
		});

		it(`${name}: the throwing forms throw only PnpmWorkspaceFileError`, () => {
			for (const run of [() => PnpmWorkspaceFile.render(make()), () => read("a: 1\n").write(make())]) {
				try {
					run();
					assert.fail("expected a throw");
				} catch (error) {
					assert.instanceOf(error, PnpmWorkspaceFileError);
				}
			}
		});
	}

	it("a deep value at the cap writes; one past it fails (control for the boundary)", () => {
		assert.isTrue(Result.isSuccess(PnpmWorkspaceFile.renderResult(deep(200))));
		assert.isTrue(Result.isFailure(PnpmWorkspaceFile.renderResult(deep(300))));
	});

	it("a bigint is representable: it renders and writes", () => {
		const rendered = PnpmWorkspaceFile.renderResult({ n: 12345678901234567890n });
		assert.isTrue(Result.isSuccess(rendered));
		if (Result.isSuccess(rendered)) assert.include(rendered.success, "12345678901234567890");
		const written = read("a: 1\nn: 1\n").writeResult({ a: 1, n: 12345678901234567890n });
		assert.isTrue(Result.isSuccess(written));
		if (Result.isSuccess(written)) assert.strictEqual(written.success, "a: 1\nn: 12345678901234567890\n");
		const inList = PnpmWorkspaceFile.renderResult({ l: [1n, 2n] });
		assert.isTrue(Result.isSuccess(inList));
	});

	it("NaN, Infinity and null are distinct values, not conflated", () => {
		const source = "a: .nan\nb: .inf\nc: null\n";
		// unchanged: a no-op
		assert.strictEqual(read(source).write({ a: Number.NaN, b: Number.POSITIVE_INFINITY, c: null }), source);
		// swapped: each change is made
		const out = read(source).write({ a: null, b: Number.NaN, c: Number.POSITIVE_INFINITY });
		assert.deepStrictEqual(valueOfText(out), { a: null, b: Number.NaN, c: Number.POSITIVE_INFINITY });
	});

	it("a primitive list of 1, '1' and 1n keeps them apart", () => {
		const out = read("l:\n  - 1\n").write({ l: [1, "1"] });
		assert.deepStrictEqual(valueOfText(out), { l: [1, "1"] });
	});

	it("an editor bug dies as a defect rather than failing typed", () => {
		// Control: the same call succeeds without the injected fault.
		assert.isTrue(Result.isSuccess(read("a: 1\n").writeResult({ a: 2 })));
		const spy = vi.mocked(YamlLint.observe).mockImplementation(() => {
			throw new TypeError("injected editor bug");
		});
		try {
			assert.throws(() => read("a: 1\n").writeResult({ a: 2 }), TypeError, "injected editor bug");
			assert.throws(() => read("a: 1\n").write({ a: 2 }), TypeError, "injected editor bug");
		} finally {
			spy.mockReset();
		}
		assert.isTrue(Result.isSuccess(read("a: 1\n").writeResult({ a: 2 })));
	});

	it("mutating file.value does not change what write produces", () => {
		const file = read("a: 1\nl:\n  - x\n");
		const before = file.write({ a: 1, l: ["x"] });
		const value = file.value as Record<string, unknown>;
		value.a = 99;
		(value.l as string[]).push("y");
		delete value.l;
		assert.strictEqual(file.write({ a: 1, l: ["x"] }), before);
		assert.strictEqual(before, "a: 1\nl:\n  - x\n");
	});
});

describe("a Date in a mapping", () => {
	const DAY = "2020-01-02T03:04:05.000Z";
	const date = () => new Date(DAY);

	it("renders as its quoted ISO string", () => {
		assert.strictEqual(PnpmWorkspaceFile.render({ a: date() }), `a: '${DAY}'\n`);
		assert.strictEqual(PnpmWorkspaceFile.render({ a: { b: [date()] } }), `a:\n  b:\n  - '${DAY}'\n`);
	});

	it("is written in place, as a new key, over another value and in a list", () => {
		assert.strictEqual(read("# h\na: 1\n").write({ a: date() }), `# h\na: '${DAY}'\n`);
		assert.strictEqual(read("# h\na: 1\n").write({ a: 1, b: date() }), `# h\na: 1\nb: '${DAY}'\n`);
		assert.strictEqual(read("# h\na:\n  - x\n").write({ a: ["x", date()] }), `# h\na:\n  - x\n  - '${DAY}'\n`);
	});

	it("is the string a file holds for it, so writing it again changes nothing", () => {
		const text = `# h\na: "${DAY}" # c\nb:\n  - '${DAY}'\n`;
		assert.strictEqual(read(text).write({ b: [date()], a: date() }), text);
	});
});
