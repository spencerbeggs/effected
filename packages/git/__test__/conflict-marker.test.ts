// The ./conflict-marker entry: the scan as plain functions, and the promise that its built module graph imports
// nothing, so a script can load it where `effect` is not installed. The graph and the load are read from the build
// the root vitest setup refreshes.

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import { ConflictMarker } from "../src/ConflictMarker.js";
import { conflictMarkerKind, scanConflictMarkers } from "../src/conflict-marker.js";

const BUILT = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "prod", "npm", "pkg");

const TEXT = [
	"a",
	"<<<<<<< ours",
	"b",
	"||||||| base",
	"=======",
	"c",
	">>>>>>> theirs",
	"<<<<<<<<",
	"=======x",
	" <<<<<<< indented",
	"<<<<<<",
	"=======\r",
	">>>>>>>\tx",
	">>>>>>>",
].join("\n");

describe("scanConflictMarkers", () => {
	it("answers each marker line as a plain object with its line number and kind", () => {
		const markers = scanConflictMarkers("a\n<<<<<<< ours\nb\n=======\nc\n>>>>>>> theirs\n");
		assert.deepStrictEqual<unknown>(markers, [
			{ line: 2, kind: "ours" },
			{ line: 4, kind: "separator" },
			{ line: 6, kind: "theirs" },
		]);
		for (const marker of markers) assert.strictEqual(Object.getPrototypeOf(marker), Object.prototype);
	});

	it("answers nothing for a text with no marker, the empty text included", () => {
		assert.deepStrictEqual<unknown>(scanConflictMarkers(""), []);
		assert.deepStrictEqual<unknown>(scanConflictMarkers("Title\n======\n\n<<<<<< six\n"), []);
	});

	it("is the scan ConflictMarker.scan answers, line for line", () => {
		const plain = scanConflictMarkers(TEXT);
		assert.deepStrictEqual(
			plain.map((marker) => `${marker.line}:${marker.kind}`),
			["2:ours", "4:base", "5:separator", "7:theirs", "12:separator", "13:theirs", "14:theirs"],
		);
		const classes = ConflictMarker.scan(TEXT);
		assert.deepStrictEqual<unknown>(
			classes.map(({ line, kind }) => ({ line, kind })),
			plain,
		);
		for (const marker of classes) assert.instanceOf(marker, ConflictMarker);
	});
});

describe("conflictMarkerKind", () => {
	it("reads one line: the character seven times, then whitespace or the line's end", () => {
		assert.strictEqual(conflictMarkerKind("<<<<<<< HEAD"), "ours");
		assert.strictEqual(conflictMarkerKind("|||||||"), "base");
		assert.strictEqual(conflictMarkerKind("=======\r\n"), "separator");
		assert.strictEqual(conflictMarkerKind(">>>>>>>\tbranch"), "theirs");
		for (const line of ["", "<<<<<<", "<<<<<<<<", "=======x", " =======", "<<<<<<=", "-------"]) {
			assert.isUndefined(conflictMarkerKind(line), JSON.stringify(line));
		}
	});
});

/** Block and line comments removed, so a TSDoc example's `import … from "…"` is not an edge. */
const stripComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** Every specifier a module loads: static imports, re-exports, side-effect imports and `import("<literal>")`. */
const specifiersOf = (text: string): ReadonlyArray<string> =>
	[...stripComments(text).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])([^"']+)\1/g)].map(
		(match) => match[2] ?? "",
	);

/** Every specifier loaded by a module reachable from `entry`, relative ones followed, sorted. */
const reachedFrom = (entry: string, read: (file: string) => string): ReadonlyArray<string> => {
	const seen = new Set<string>();
	const specifiers = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const file = queue.pop();
		if (file === undefined || seen.has(file)) continue;
		seen.add(file);
		for (const specifier of specifiersOf(read(file))) {
			specifiers.add(ModuleGraph.foldCoreModule(specifier));
			if (specifier.startsWith(".")) queue.push(resolve(dirname(file), specifier));
		}
	}
	return [...specifiers].sort();
};

const readDisk = (file: string): string => readFileSync(file, "utf8");

describe("the built ./conflict-marker entry", () => {
	it("imports nothing at all, where the class built on it reaches effect", () => {
		assert.deepStrictEqual(reachedFrom(join(BUILT, "conflict-marker.js"), readDisk), []);
		// The control: the same walk over the module that holds the schema class finds both of its imports.
		assert.deepStrictEqual(reachedFrom(join(BUILT, "ConflictMarker.js"), readDisk), ["./conflict-marker.js", "effect"]);
	});

	it("mutation control: an import reached through a relative module is found; one in a comment is not", () => {
		const files: Record<string, string> = {
			"/pkg/entry.js": '/** import { Schema } from "effect" */\nexport { a } from "./a.js";',
			"/pkg/a.js": 'import { Schema } from "effect";\nexport const a = Schema;',
		};
		assert.deepStrictEqual(
			reachedFrom("/pkg/entry.js", (file) => files[file] ?? ""),
			["./a.js", "effect"],
		);
	});

	it("declares its four exports and names no other module", () => {
		const dts = readDisk(join(BUILT, "conflict-marker.d.ts"));
		assert.deepStrictEqual(specifiersOf(dts), []);
		for (const name of ["ConflictMarkerKind", "ConflictMarkerLine", "conflictMarkerKind", "scanConflictMarkers"]) {
			assert.match(dts, new RegExp(`^export (?:declare const|type|interface) ${name}\\b`, "m"), name);
		}
	});

	it("is exported by the published manifest", () => {
		const manifest = JSON.parse(readDisk(join(BUILT, "package.json"))) as {
			readonly exports?: Record<string, unknown>;
		};
		assert.deepStrictEqual(manifest.exports?.["./conflict-marker"], {
			types: "./conflict-marker.d.ts",
			import: "./conflict-marker.js",
			default: "./conflict-marker.js",
		});
	});

	it("loads and runs under node in a directory where effect does not resolve", () => {
		const dir = mkdtempSync(join(tmpdir(), "git-conflict-marker-"));
		try {
			for (const file of ["conflict-marker.js", "ConflictMarker.js"]) copyFileSync(join(BUILT, file), join(dir, file));
			const load = (file: string, expression: string) =>
				spawnSync(
					process.execPath,
					[
						"--input-type=module",
						"-e",
						`const loaded = await import(${JSON.stringify(join(dir, file))}); console.log(JSON.stringify(${expression}));`,
					],
					{ cwd: dir, encoding: "utf8", env: {} },
				);
			const plain = load("conflict-marker.js", 'loaded.scanConflictMarkers("<<<<<<< a\\n=======\\n>>>>>>> b\\n")');
			assert.strictEqual(plain.status, 0, plain.stderr);
			assert.deepStrictEqual(JSON.parse(plain.stdout), [
				{ line: 1, kind: "ours" },
				{ line: 2, kind: "separator" },
				{ line: 3, kind: "theirs" },
			]);
			// The control: from the same directory the class module cannot load, because effect is not there.
			const withEffect = load("ConflictMarker.js", "Object.keys(loaded)");
			assert.notStrictEqual(withEffect.status, 0);
			assert.include(withEffect.stderr, "Cannot find package 'effect'");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
