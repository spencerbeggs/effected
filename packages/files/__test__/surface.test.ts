import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, PlatformError } from "effect";
import * as AtomicDirectory from "../src/AtomicDirectory.js";
import * as AtomicFile from "../src/AtomicFile.js";
import * as Index from "../src/index.js";
import * as OpenFile from "../src/OpenFile.js";

describe("the module surfaces", () => {
	it("OpenFile exports its two functions", () => {
		assert.deepStrictEqual(Object.keys(OpenFile).sort(), ["descriptor", "truePath"]);
	});
	it("AtomicDirectory exports write and its error", () => {
		assert.deepStrictEqual(Object.keys(AtomicDirectory).sort(), ["AtomicDirectoryError", "write"]);
	});
	it("AtomicFile exports its functions and its errors", () => {
		assert.deepStrictEqual(
			Object.keys(AtomicFile).sort(),
			[
				"checkConfined",
				"checkReadable",
				"create",
				"isConfinementRefusal",
				"linkLeads",
				"makeParents",
				"readBytes",
				"readFileStringOption",
				"readPrefix",
				"readText",
				"refusalReason",
				"update",
				"withLock",
				"write",
				"AtomicFileBytesError",
				"AtomicFileChangedError",
				"AtomicFileCreateError",
				"AtomicFileExistsError",
				"AtomicFileGoneError",
				"AtomicFileLockBusyError",
				"AtomicFileLockConflictError",
				"AtomicFileLockError",
				"AtomicFileLockedError",
				"AtomicFileNotRegularError",
				"AtomicFileReadError",
				"AtomicFileStepError",
				"AtomicFileWriteError",
			].sort(),
		);
	});
	it("the index lists the three modules", () => {
		assert.deepStrictEqual(Object.keys(Index).sort(), ["AtomicDirectory", "AtomicFile", "OpenFile"]);
	});
	it("an error has one class whichever way it is reached", () => {
		assert.strictEqual(Index.AtomicFile.AtomicFileWriteError, AtomicFile.AtomicFileWriteError);
	});
	it.effect("a write failure is an instance of the namespace's class", () => {
		const injected = PlatformError.systemError({
			_tag: "Unknown",
			module: "FileSystem",
			method: "rename",
			pathOrDescriptor: "/work/config.json",
		});
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/work/config.json", "new"));
			assert.isTrue(error instanceof AtomicFile.AtomicFileWriteError);
			assert.strictEqual(error._tag, "AtomicFileWriteError");
			assert.strictEqual(error.operation, "rename");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ "/work/config.json": "old" },
					{ faults: { rename: () => Effect.fail(injected) } },
				),
			),
		);
	});
});
