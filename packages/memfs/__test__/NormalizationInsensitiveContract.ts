// The normalization-insensitive volume contract. It runs against the host filesystem first
// (integration/normalization-insensitive.int.test.ts, on a volume that treats canonically equivalent Unicode
// spellings as one name, such as APFS) so every expectation below is observed behaviour, not assumed behaviour; the
// memory engine (NormalizationInsensitive.test.ts) must then match it. Every case works under a scoped temp
// directory.
//
// `caseSensitive` selects the one rule that differs between APFS's two variants: a rename between two spellings of
// one entry respells it on a case-insensitive volume and is a no-op on a case-sensitive one. Measured on default
// APFS (case-insensitive) and on a "Case-sensitive APFS" disk image.

import { assert, describe, it } from "@effect/vitest";
import type { Layer } from "effect";
import { Effect, FileSystem } from "effect";

/** `café` composed (U+00E9) and decomposed (e + U+0301): two spellings of one name. */
export const NFC = "café";
export const NFD = "café";

export interface NormalizationInsensitiveSuiteOptions {
	readonly skip?: boolean;
	/** Whether the volume under test is also case-sensitive: decides the respelling-rename rule. */
	readonly caseSensitive: boolean;
	/** The directory scoped temp directories are made under; the default temp directory when omitted. */
	readonly directory?: string | undefined;
}

export const normalizationInsensitiveSuite = (
	name: string,
	layer: Layer.Layer<FileSystem.FileSystem, unknown>,
	options: NormalizationInsensitiveSuiteOptions,
) =>
	describe.skipIf(options.skip === true)(
		`normalization-insensitive volume (${name}, ${options.caseSensitive ? "case-sensitive" : "case-insensitive"})`,
		() => {
			const run = <A>(body: (fs: FileSystem.FileSystem, d: string) => Effect.Effect<A, unknown>) =>
				Effect.scoped(
					Effect.gen(function* () {
						const fs = yield* FileSystem.FileSystem;
						const d = yield* fs.makeTempDirectoryScoped(
							options.directory === undefined ? undefined : { directory: options.directory },
						);
						return yield* body(fs, d);
					}),
				).pipe(Effect.provide(layer));

			it.effect("a lookup in the other normalization form resolves the stored entry", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/${NFC}`, "1");
						assert.strictEqual(yield* fs.readFileString(`${d}/${NFD}`), "1");
						assert.strictEqual((yield* fs.stat(`${d}/${NFD}`)).type, "File");
						assert.isTrue(yield* fs.exists(`${d}/${NFD}`));
					}),
				),
			);

			it.effect("every canonical equivalence folds: singletons, Hangul, combining-mark order", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/Å`, "angstrom sign");
						yield* fs.writeFileString(`${d}/가`, "hangul syllable");
						yield* fs.writeFileString(`${d}/ậ`, "marks");
						assert.strictEqual(yield* fs.readFileString(`${d}/Å`), "angstrom sign");
						assert.strictEqual(yield* fs.readFileString(`${d}/가`), "hangul syllable");
						assert.strictEqual(yield* fs.readFileString(`${d}/ậ`), "marks");
					}),
				),
			);

			it.effect("compatibility equivalents stay distinct names: only canonical equivalence folds", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/①`, "");
						yield* fs.writeFileString(`${d}/ａ`, "");
						assert.isFalse(yield* fs.exists(`${d}/1`));
						assert.isFalse(yield* fs.exists(`${d}/a`));
						const error = yield* Effect.flip(fs.readFileString(`${d}/1`));
						assert.strictEqual(error.reason._tag, "NotFound");
					}),
				),
			);

			it.effect("listings keep the stored spelling", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/${NFD}`, "");
						assert.deepStrictEqual(yield* fs.readDirectory(d), [NFD]);
					}),
				),
			);

			it.effect("a write under the other form overwrites in place and keeps the stored spelling", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/${NFC}`, "1");
						yield* fs.writeFileString(`${d}/${NFD}`, "2");
						assert.deepStrictEqual(yield* fs.readDirectory(d), [NFC]);
						assert.strictEqual(yield* fs.readFileString(`${d}/${NFC}`), "2");
					}),
				),
			);

			it.effect("an exclusive create, a makeDirectory and a symlink under the other form are AlreadyExists", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/${NFC}`, "");
						const exclusive = yield* Effect.flip(fs.writeFileString(`${d}/${NFD}`, "", { flag: "wx" }));
						const directory = yield* Effect.flip(fs.makeDirectory(`${d}/${NFD}`));
						const link = yield* Effect.flip(fs.symlink(`${d}/elsewhere`, `${d}/${NFD}`));
						assert.strictEqual(exclusive.reason._tag, "AlreadyExists");
						assert.strictEqual(directory.reason._tag, "AlreadyExists");
						assert.strictEqual(link.reason._tag, "AlreadyExists");
					}),
				),
			);

			it.effect(
				options.caseSensitive
					? "a rename between two spellings of one entry is a no-op on a case-sensitive volume"
					: "a rename between two spellings of one entry respells it, children kept",
				() =>
					run((fs, d) =>
						Effect.gen(function* () {
							yield* fs.makeDirectory(`${d}/${NFC}`);
							yield* fs.writeFileString(`${d}/${NFC}/child.txt`, "c");
							yield* fs.rename(`${d}/${NFC}`, `${d}/${NFD}`);
							assert.deepStrictEqual(yield* fs.readDirectory(d), [options.caseSensitive ? NFC : NFD]);
							assert.strictEqual(yield* fs.readFileString(`${d}/${NFC}/child.txt`), "c");
						}),
					),
			);

			it.effect("a rename onto a different, equivalent entry replaces it under the destination's stored spelling", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/source`, "src");
						yield* fs.writeFileString(`${d}/${NFC}`, "dst");
						yield* fs.rename(`${d}/source`, `${d}/${NFD}`);
						assert.deepStrictEqual(yield* fs.readDirectory(d), [NFC]);
						assert.strictEqual(yield* fs.readFileString(`${d}/${NFC}`), "src");
					}),
				),
			);

			it.effect("copyFile onto an equivalent entry keeps its stored spelling; copy takes the requested one", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/a`, "A");
						yield* fs.writeFileString(`${d}/${NFC}`, "old");
						yield* fs.copyFile(`${d}/a`, `${d}/${NFD}`);
						assert.deepStrictEqual([...(yield* fs.readDirectory(d))].sort(), ["a", NFC]);
						assert.strictEqual(yield* fs.readFileString(`${d}/${NFC}`), "A");
						yield* fs.copy(`${d}/a`, `${d}/${NFD}`, { overwrite: true });
						assert.deepStrictEqual([...(yield* fs.readDirectory(d))].sort(), ["a", NFD]);
					}),
				),
			);

			it.effect("a create under the other form of a parent lands in the stored directory", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.makeDirectory(`${d}/${NFC}`);
						yield* fs.writeFileString(`${d}/${NFD}/a.txt`, "a");
						assert.deepStrictEqual(yield* fs.readDirectory(d), [NFC]);
						assert.deepStrictEqual(yield* fs.readDirectory(`${d}/${NFC}`), ["a.txt"]);
					}),
				),
			);

			it.effect("remove under the other form removes the stored entry", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.writeFileString(`${d}/${NFC}`, "");
						yield* fs.remove(`${d}/${NFD}`);
						assert.deepStrictEqual(yield* fs.readDirectory(d), []);
					}),
				),
			);

			// The node adapter wraps the JS `fs.realpath`, which never canonicalizes: components keep the queried
			// spelling, and only a link's target text supplies its own.
			it.effect("realPath keeps the queried spelling and takes a link's target text", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						const realD = yield* fs.realPath(d);
						yield* fs.makeDirectory(`${d}/${NFC}`);
						yield* fs.writeFileString(`${d}/${NFC}/x`, "");
						yield* fs.symlink(`${d}/${NFD}`, `${d}/link`);
						assert.strictEqual(yield* fs.realPath(`${d}/${NFD}/x`), `${realD}/${NFD}/x`);
						assert.strictEqual(yield* fs.realPath(`${d}/link/x`), `${realD}/${NFD}/x`);
						assert.strictEqual(yield* fs.readLink(`${d}/link`), `${d}/${NFD}`);
					}),
				),
			);

			// The oracle is core's derived glob: a wildcard segment matches the stored names byte for byte, while a
			// literal segment is looked up (and so folds) and keeps the queried spelling.
			it.effect("glob matches wildcards against stored spellings and folds literal segments", () =>
				run((fs, d) =>
					Effect.gen(function* () {
						yield* fs.makeDirectory(`${d}/${NFC}`);
						yield* fs.writeFileString(`${d}/${NFC}/x.ts`, "");
						assert.deepStrictEqual(yield* fs.glob(`${NFD}*`, { root: d }), []);
						assert.deepStrictEqual(yield* fs.glob(`${NFC}*`, { root: d }), [NFC]);
						assert.deepStrictEqual(yield* fs.glob(`${NFD}/*.ts`, { root: d }), [`${NFD}/x.ts`]);
						assert.deepStrictEqual(yield* fs.glob(NFD, { root: d }), [NFD]);
					}),
				),
			);

			if (!options.caseSensitive) {
				it.effect("on a case-insensitive volume, case and normalization fold together", () =>
					run((fs, d) =>
						Effect.gen(function* () {
							yield* fs.writeFileString(`${d}/${NFC}`, "1");
							assert.strictEqual(yield* fs.readFileString(`${d}/CAFÉ`), "1");
							assert.strictEqual(yield* fs.readFileString(`${d}/CAFÉ`), "1");
						}),
					),
				);
			} else {
				it.effect("on a case-sensitive volume, a differently-cased equivalent is a different name", () =>
					run((fs, d) =>
						Effect.gen(function* () {
							yield* fs.writeFileString(`${d}/${NFC}`, "1");
							assert.isFalse(yield* fs.exists(`${d}/CAFÉ`));
						}),
					),
				);
			}
		},
	);
