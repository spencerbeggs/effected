import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Exit, Layer, Path } from "effect";
import { Package } from "../src/Package.js";
import { PackageJsonFile, PackageJsonParseError } from "../src/PackageJsonFile.js";
import { PackageManifest } from "../src/PackageManifest.js";

const TARGET = "/repo/package.json";
const MARK = "\uFEFF";
const SOURCE = '{\r\n  "name": "a",\r\n  "version": "1.0.0"\r\n}\r\n';

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

const layerFor = (handle: ReturnType<typeof MemoryFileSystem.makeSync>) =>
	PackageJsonFile.layer.pipe(Layer.provide(Layer.mergeAll(handle.layer, Path.layer)));

const bumpVersion = [{ path: ["version"], value: "2.0.0" }];

describe("PackageJsonFile and the byte order mark", () => {
	it.effect("modify keeps the mark and the CRLF endings", () =>
		Effect.gen(function* () {
			const handle = MemoryFileSystem.makeSync({ [TARGET]: encode(`${MARK}${SOURCE}`) });
			const text = yield* Effect.gen(function* () {
				const file = yield* PackageJsonFile;
				return yield* file.modify(TARGET, bumpVersion);
			}).pipe(Effect.provide(layerFor(handle)));

			const expected = SOURCE.replace("1.0.0", "2.0.0");
			assert.deepStrictEqual(Array.from(handle.volume.bytes(TARGET) ?? []), Array.from(encode(`${MARK}${expected}`)));
			assert.strictEqual(text, expected);
		}),
	);

	it.effect("write keeps the mark under indent preserve", () =>
		Effect.gen(function* () {
			const pkg = yield* Package.decode({ name: "a", version: "2.0.0" });
			const manifest = yield* PackageManifest.decode({ private: true });
			const handle = MemoryFileSystem.makeSync({ [TARGET]: encode(`${MARK}${SOURCE}`) });

			yield* Effect.gen(function* () {
				const file = yield* PackageJsonFile;
				const head = () => Array.from(handle.volume.bytes(TARGET)?.slice(0, 4) ?? []);

				yield* file.write(TARGET, pkg, { indent: "preserve" });
				assert.deepStrictEqual(head(), [0xef, 0xbb, 0xbf, 0x7b]);

				yield* file.writeManifest(TARGET, manifest, { indent: "preserve" });
				assert.deepStrictEqual(head(), [0xef, 0xbb, 0xbf, 0x7b]);

				yield* file.write(TARGET, pkg);
				assert.strictEqual(head()[0], 0x7b);
			}).pipe(Effect.provide(layerFor(handle)));
		}),
	);

	it.effect("write under indent preserve with its own sourceText writes no mark over a marked file", () =>
		Effect.gen(function* () {
			const pkg = yield* Package.decode({ name: "a", version: "2.0.0" });
			const handle = MemoryFileSystem.makeSync({ [TARGET]: encode(`${MARK}${SOURCE}`) });

			yield* Effect.gen(function* () {
				const file = yield* PackageJsonFile;
				yield* file.write(TARGET, pkg, { indent: "preserve", sourceText: SOURCE });
			}).pipe(Effect.provide(layerFor(handle)));

			assert.strictEqual(handle.volume.bytes(TARGET)?.[0], 0x7b);
		}),
	);

	it.effect("modify accepts two leading marks and keeps the second in its text, while read rejects the file", () =>
		Effect.gen(function* () {
			const handle = MemoryFileSystem.makeSync({ [TARGET]: encode(`${MARK}${MARK}${SOURCE}`) });
			yield* Effect.gen(function* () {
				const file = yield* PackageJsonFile;
				assert.instanceOf(yield* Effect.flip(file.read(TARGET)), PackageJsonParseError);
				const text = yield* file.modify(TARGET, bumpVersion);
				assert.strictEqual(text, `${MARK}${SOURCE.replace("1.0.0", "2.0.0")}`);
			}).pipe(Effect.provide(layerFor(handle)));
		}),
	);

	it.effect("an unmarked file gains no mark", () =>
		Effect.gen(function* () {
			const handle = MemoryFileSystem.makeSync({ [TARGET]: SOURCE });
			yield* Effect.gen(function* () {
				const file = yield* PackageJsonFile;
				yield* file.modify(TARGET, bumpVersion);
			}).pipe(Effect.provide(layerFor(handle)));

			assert.strictEqual(handle.volume.bytes(TARGET)?.[0], 0x7b);
		}),
	);

	it.effect("an edit that changes nothing writes nothing", () =>
		Effect.gen(function* () {
			const handle = MemoryFileSystem.makeSync(
				{ [TARGET]: encode(`${MARK}${SOURCE}`) },
				{ faults: { rename: () => Effect.die(new Error("the file was written")) } },
			);
			yield* Effect.gen(function* () {
				const file = yield* PackageJsonFile;
				const text = yield* file.modify(TARGET, [{ path: ["version"], value: "1.0.0" }]);
				assert.strictEqual(text, SOURCE);

				// The control: an edit that does change something reaches the fault.
				const written = yield* Effect.exit(file.modify(TARGET, bumpVersion));
				assert.isTrue(Exit.hasDies(written));
			}).pipe(Effect.provide(layerFor(handle)));
		}),
	);

	it.effect("a UTF-16 file fails as a parse error", () =>
		Effect.gen(function* () {
			const bytes = new Uint8Array([0xff, 0xfe, 0x7b, 0x00, 0x7d, 0x00]);
			const handle = MemoryFileSystem.makeSync({ [TARGET]: bytes });
			const error = yield* Effect.gen(function* () {
				const file = yield* PackageJsonFile;
				return yield* Effect.flip(file.modify(TARGET, bumpVersion));
			}).pipe(Effect.provide(layerFor(handle)));

			assert.instanceOf(error, PackageJsonParseError);
			assert.deepStrictEqual(Array.from(handle.volume.bytes(TARGET) ?? []), Array.from(bytes));
		}),
	);
});
