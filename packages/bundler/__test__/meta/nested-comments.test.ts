import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { encode } from "@jridgewell/sourcemap-codec";
import { Effect, Layer, Path } from "effect";
import { nestedComments, readNestedComments } from "../../src/meta/nested-comments.js";

/** Each comment's top-level declaration, the names the model holds, those it does not, the line, and its link. */
const read = (source: string) =>
	[...nestedComments(source, "a.d.ts")].flatMap(([name, comments]) =>
		comments.map(({ text, modelled, path, line }) => [
			name,
			modelled.join("."),
			path.join("."),
			line,
			/\{@link (\w+)/.exec(text)?.[1],
		]),
	);

describe("nestedComments", () => {
	it("reads the comment of every member written inside a type", () => {
		const source = `export declare const cfg: {
  /** {@link constant} */
  readonly field: {
    /** {@link deeper} */
    readonly under: string;
  };
};
export type Alias = {
  /** {@link alias} */
  readonly a: string;
};
export declare class Files {
  static readonly write: {
    /** {@link signature} */
    (a: string): void;
    /** {@link method} */
    run(): void;
  };
}
export declare function f(o: {
  /** {@link parameter} */
  readonly a: string;
}): {
  /** {@link returned} */
  readonly b: string;
};
`;
		assert.deepStrictEqual(read(source), [
			["cfg", "", "field", 2, "constant"],
			["cfg", "", "field.under", 4, "deeper"],
			["Alias", "", "a", 9, "alias"],
			["Files", "write", "", 14, "signature"],
			["Files", "write", "run", 16, "method"],
			["f", "", "a", 21, "parameter"],
			["f", "", "b", 24, "returned"],
		]);
	});

	it("leaves out what the model has an item for, and a comment with no link", () => {
		const source = `/** {@link a} */
export declare class Files {
  /** {@link b} */
  write(): void;
}
export declare class Failure extends Base<{
  /** Its class holds it as a member. {@link f} */
  readonly cause: unknown;
}> {}
/** {@link c} */
export interface Shape {
  /** {@link d} */
  readonly x: string;
}
export declare namespace Inner {
  /** {@link e} */
  const y: { /** No link. */ readonly z: 1 };
}
`;
		assert.deepStrictEqual(read(source), []);
	});

	it("reads the comments a merged declaration loses", () => {
		const source = `/** {@link first} */
export interface Shape {
  readonly x: string;
}
/** {@link second} */
export interface Shape {
  readonly y: string;
}
export declare class Files {
  /** {@link getter} */
  get size(): number;
  /** {@link setter} */
  set size(value: number);
}
/** {@link one} */
export declare function ov(a: string): void;
/** {@link two} */
export declare function ov(a: number): void;
`;
		assert.deepStrictEqual(read(source), [
			["Shape", "", "", 5, "second"],
			["Files", "size", "", 12, "setter"],
		]);
	});

	it("takes the closest doc comment", () => {
		const source = "export type A = {\n  /** {@link far} */\n  /** {@link near} */\n  readonly a: 1;\n};\n";
		assert.deepStrictEqual(read(source), [["A", "", "a", 3, "near"]]);
	});
});

it.effect("readNestedComments locates each comment its file's map leads back from", () => {
	const source = "export type A = {\n  /** {@link x} */\n  readonly a: 1;\n  /** {@link y} */\n  readonly b: 1;\n};\n";
	const map = { version: 3, sources: ["../src/A.ts"], names: [], mappings: encode([[], [], [[2, 0, 9, 1]]]) };
	return Effect.gen(function* () {
		const found = yield* readNestedComments(["/p/dist/A.d.ts", "/p/dist/B.d.ts"]);
		assert.deepStrictEqual(
			[...found].map(([key, comments]) => [key, comments.map(({ origin }) => origin)]),
			[
				// The map says nothing about the second one.
				["/p/dist/A.d.ts#A", [{ file: "/p/src/A.ts", line: 10, column: 2 }, undefined]],
				// Written by hand, with no map.
				[
					"/p/dist/B.d.ts#A",
					[
						{ file: "/p/dist/B.d.ts", line: 3, column: 3 },
						{ file: "/p/dist/B.d.ts", line: 5, column: 3 },
					],
				],
			],
		);
	}).pipe(
		Effect.provide(
			Layer.mergeAll(
				MemoryFileSystem.layerWith({
					"/p/dist/A.d.ts": source,
					"/p/dist/A.d.ts.map": JSON.stringify(map),
					"/p/dist/B.d.ts": source,
				}),
				Path.layer,
			),
		),
	);
});
