import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem } from "effect";
import * as MemoryFileSystem from "../src/MemoryFileSystem.js";
import { firstEvent } from "./helpers.js";
import { NFC, NFD, normalizationInsensitiveSuite } from "./NormalizationInsensitiveContract.js";

// The host-proven contract (integration/normalization-insensitive.int.test.ts) against the memory engine, in both
// compositions APFS ships: default (case- and normalization-insensitive) and case-sensitive.
normalizationInsensitiveSuite(
	"memory",
	MemoryFileSystem.layerWith({}, { caseSensitive: false, normalizationSensitive: false }),
	{ caseSensitive: false },
);
normalizationInsensitiveSuite("memory", MemoryFileSystem.layerWith({}, { normalizationSensitive: false }), {
	caseSensitive: true,
});

describe("normalization-insensitive facade", () => {
	it.effect("the view and both ports fold", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(
				{ [`/repo/${NFC}/doc.txt`]: "x" },
				{ normalizationSensitive: false },
			);
			assert.strictEqual(volume.text(`/repo/${NFD}/doc.txt`), "x");
			assert.isTrue(volume.isDirectory(`/repo/${NFD}`));
			assert.deepStrictEqual(volume.readDirectory("/repo"), [NFC]);
			assert.deepStrictEqual(volume.paths(), [`/repo/${NFC}/doc.txt`]);
			assert.strictEqual(MemoryFileSystem.syncFileSystem(volume).readFile(`/repo/${NFD}/doc.txt`), "x");
			const promises = MemoryFileSystem.promisesFileSystem(volume);
			assert.strictEqual(yield* Effect.promise(() => promises.readFile(`/repo/${NFD}/doc.txt`, "utf8")), "x");
		}),
	);

	it.effect("seed keys in two normalization forms address one entry", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle(
				{ [`/${NFC}`]: "1", [`/${NFD}`]: "2" },
				{ normalizationSensitive: false },
			);
			assert.deepStrictEqual(volume.paths(), [`/${NFC}`]);
			assert.strictEqual(volume.text(`/${NFC}`), "2");
		}),
	);

	it.effect("the default stays normalization-sensitive, case-insensitive or not", () =>
		Effect.gen(function* () {
			const plain = yield* MemoryFileSystem.makeHandle({ [`/${NFC}`]: "1" });
			const folded = yield* MemoryFileSystem.makeHandle({ [`/${NFC}`]: "1" }, { caseSensitive: false });
			assert.isUndefined(plain.volume.text(`/${NFD}`));
			assert.isUndefined(folded.volume.text(`/${NFD}`));
			assert.strictEqual(folded.volume.text("/CAFÉ"), "1", "control: the case fold still applies");
		}),
	);

	it.effect("normalization folding alone does not fold case", () =>
		Effect.gen(function* () {
			const { volume } = yield* MemoryFileSystem.makeHandle({ [`/${NFC}`]: "1" }, { normalizationSensitive: false });
			assert.isUndefined(volume.text("/CAFÉ"));
		}),
	);
});

describe("normalization-insensitive watch", () => {
	const Volume = MemoryFileSystem.layerWith(
		{ [`/${NFC}/doc.txt`]: "{}", [`/${NFC}/sub/deep.txt`]: "{}" },
		{ normalizationSensitive: false },
	);

	it.effect("a watch in one form sees a write in the other", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const event = yield* firstEvent(
				fs,
				`/${NFD}`,
				undefined,
				fs.writeFileString(`/${NFC}/doc.txt`, "1"),
				fs.writeFileString(`/${NFD}/sentinel.txt`, ""),
			);
			assert.strictEqual(event?._tag, "Update");
			assert.strictEqual(event?.path.normalize("NFC"), `/${NFC}/doc.txt`);
		}).pipe(Effect.provide(Volume)),
	);

	it.effect("a recursive watch in one form sees a nested write in the other", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const event = yield* firstEvent(
				fs,
				`/${NFC}`,
				{ recursive: true },
				fs.writeFileString(`/${NFD}/sub/deep.txt`, "1"),
				fs.writeFileString(`/${NFC}/sentinel.txt`, ""),
			);
			assert.strictEqual(event?._tag, "Update");
			assert.strictEqual(event?.path.normalize("NFC"), `/${NFC}/sub/deep.txt`);
		}).pipe(Effect.provide(Volume)),
	);
});
