import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { encode } from "@jridgewell/sourcemap-codec";
import { Effect } from "effect";
import { anyTypedExports, findInferredAnyExports, sourceWritesAny } from "../../src/meta/inferred-any.js";

const names = (source: string): ReadonlyArray<string> =>
	anyTypedExports(source, "/x/index.d.ts").map((e) => (e.name === e.localName ? e.name : `${e.localName}->${e.name}`));

describe("anyTypedExports", () => {
	it("finds exported variables and functions declared any, and nothing typed otherwise", () => {
		const dts = [
			"export declare const a: any;",
			"export declare let b: any, c: string;",
			"export declare function d(x: number): any;",
			"export declare function e(): string;",
			"declare const f: any;",
			"export declare const g: Array<any>;",
		].join("\n");
		assert.deepStrictEqual(names(dts), ["a", "b", "d"]);
	});

	it("follows a local typed any through an export clause and an export default", () => {
		const dts = [
			"declare const local: any;",
			"declare const _default: any;",
			"declare const typed: number;",
			"export { local as renamed, typed };",
			"export default _default;",
		].join("\n");
		assert.deepStrictEqual(names(dts), ["local->renamed", "_default->default"]);
	});

	it("reports an overloaded function once, at its 0-based name position", () => {
		const found = anyTypedExports(
			"export declare function f(): any;\nexport declare function f(x: number): any;\n",
			"/x/a.d.ts",
		);
		assert.deepStrictEqual(found, [{ name: "f", localName: "f", line: 0, column: 24 }]);
	});
});

describe("sourceWritesAny", () => {
	const check = (source: string, local: string, exported = local) =>
		sourceWritesAny(source, "/x/src/index.ts", local, exported);

	it("accepts an annotation or an assertion to any, and rejects an inferred type", () => {
		assert.isTrue(check("export const a: any = 1;", "a"));
		assert.isTrue(check("export const a = (1 as any);", "a"));
		assert.isTrue(check("export function f(): any { return 1; }", "f"));
		assert.isFalse(check("export const a = make();", "a"));
		assert.isFalse(check("export function f() { return make(); }", "f"));
		assert.isFalse(check("export const a: unknown = make();", "a"));
	});

	it("judges an export default the source never names by its expression", () => {
		assert.isTrue(check("export default make() as any;", "_default", "default"));
		assert.isFalse(check("export default make();", "_default", "default"));
	});

	it("rejects a name the source does not declare", () => {
		assert.isFalse(check("export const other: any = 1;", "missing"));
	});
});

describe("findInferredAnyExports", () => {
	const dir = "/ws/pkg/dist/prod/npm/declarations";
	const source = "/ws/pkg/src/index.ts";
	// Line 0 of the declaration maps to source line 2, line 1 to source line 4.
	const map = JSON.stringify({
		version: 3,
		file: "index.d.ts",
		names: [],
		sources: ["../../../../src/index.ts"],
		mappings: encode([[[21, 0, 2, 13]], [[21, 0, 4, 13]]]),
	});

	it.effect("reports an inferred any at its mapped source line and skips the one the source wrote", () => {
		const handle = MemoryFileSystem.makeSync({
			[join(dir, "index.d.ts")]: "export declare const made: any;\nexport declare const meant: any;\n",
			[join(dir, "index.d.ts.map")]: map,
			[source]: 'import { make } from "a";\n\nexport const made = make();\n\nexport const meant: any = make();\n',
		});
		return Effect.gen(function* () {
			const found = yield* findInferredAnyExports(dir);
			assert.deepStrictEqual(found, [{ name: "made", file: source, line: 3, column: 14 }]);
		}).pipe(Effect.provide(handle.layer));
	});

	it.effect(
		"reports at the declaration when no map leads to a source, and finds nothing in a missing directory",
		() => {
			const handle = MemoryFileSystem.makeSync({
				[join(dir, "sub", "a.d.ts")]: "export declare const lost: any;\n",
			});
			return Effect.gen(function* () {
				const found = yield* findInferredAnyExports(dir);
				assert.deepStrictEqual(found, [{ name: "lost", file: join(dir, "sub", "a.d.ts"), line: 1, column: 22 }]);
				assert.deepStrictEqual(yield* findInferredAnyExports("/ws/none"), []);
			}).pipe(Effect.provide(handle.layer));
		},
	);

	it.effect("mappedOnly skips a declaration whose map names a source that is not there", () => {
		const handle = MemoryFileSystem.makeSync({
			[join(dir, "vendor.d.ts")]: "export declare const x: any;\n",
			[join(dir, "vendor.d.ts.map")]: JSON.stringify({
				version: 3,
				file: "vendor.d.ts",
				names: [],
				sources: ["../src/vendor.ts"],
				mappings: encode([[[21, 0, 0, 13]]]),
			}),
			// The pass's own: one export mapped to its source, and one on a line its map says nothing about.
			[join(dir, "index.d.ts")]: "export declare const made: any;\n\nexport declare const unmapped: any;\n",
			[join(dir, "index.d.ts.map")]: map,
			[source]: 'import { make } from "a";\n\nexport const made = make();\n',
		});
		return Effect.gen(function* () {
			assert.deepStrictEqual(yield* findInferredAnyExports(dir, { mappedOnly: true }), [
				{ name: "made", file: source, line: 3, column: 14 },
				{ name: "unmapped", file: join(dir, "index.d.ts"), line: 3, column: 22 },
			]);
			// The control: without the option the vendored one is reported.
			const all = yield* findInferredAnyExports(dir);
			assert.deepStrictEqual(
				all.map((e) => e.name),
				["made", "unmapped", "x"],
			);
		}).pipe(Effect.provide(handle.layer));
	});

	it.effect("mappedOnly skips a declaration with no map beside it", () => {
		const handle = MemoryFileSystem.makeSync({
			[join(dir, "x.d.ts")]: "export const x: any;\n",
			[join(dir, "index.d.ts")]: "export declare const made: any;\n",
			[join(dir, "index.d.ts.map")]: map,
			[source]: 'import { make } from "a";\n\nexport const made = make();\n',
		});
		return Effect.gen(function* () {
			const mapped = yield* findInferredAnyExports(dir, { mappedOnly: true });
			assert.deepStrictEqual(mapped, [{ name: "made", file: source, line: 3, column: 14 }]);
			// The control: without the option the hand-written one is reported.
			const all = yield* findInferredAnyExports(dir);
			assert.deepStrictEqual(
				all.map((e) => e.name),
				["made", "x"],
			);
		}).pipe(Effect.provide(handle.layer));
	});
});
