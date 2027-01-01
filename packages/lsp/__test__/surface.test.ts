// Every module's keys, the entries that list them, and the identifier, tag and name of every error class, pinned.

import { assert, describe, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Index from "../src/index.js";
import * as LspEdit from "../src/LspEdit.js";
import * as LspFrame from "../src/LspFrame.js";
import * as LspMessage from "../src/LspMessage.js";
import * as LspPositionIndex from "../src/LspPositionIndex.js";
import * as LspStdio from "../src/LspStdio.js";
import * as LspTrace from "../src/LspTrace.js";
import * as LspUri from "../src/LspUri.js";
import * as LspWatchedFiles from "../src/LspWatchedFiles.js";
import * as LspProbe from "../src/testing/LspProbe.js";
import * as LspProcess from "../src/testing/LspProcess.js";
import * as LspTestError from "../src/testing/LspTestError.js";
import * as Testing from "../src/testing.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	LspEdit,
	LspFrame,
	LspMessage,
	LspPositionIndex,
	LspStdio,
	LspTrace,
	LspUri,
	LspWatchedFiles,
};
const testing = { LspProbe, LspProcess, LspTestError };

describe("the module surfaces", () => {
	it("each module exports exactly its runtime names", () => {
		assert.deepStrictEqual(Object.fromEntries(Object.entries(modules).map(([name, module]) => [name, keys(module)])), {
			LspEdit: ["makeWorkspaceEdit", "replacement"],
			LspFrame: [
				"ErrorCode",
				"LspFrameError",
				"decode",
				"decodeAll",
				"decodeAllResult",
				"decodeResult",
				"decodeStream",
				"encode",
			],
			LspMessage: [],
			LspPositionIndex: ["LspPositionIndex", "make"],
			LspStdio: ["exitCode", "launch", "makeTeardown"],
			LspTrace: ["notification", "request"],
			LspUri: ["fromPath", "toPath"],
			LspWatchedFiles: ["LspWatchedFilesUnsupportedError", "registrationResult"],
		});
	});

	it("each testing module exports exactly its runtime names, and none of the machinery behind them", () => {
		assert.deepStrictEqual(Object.fromEntries(Object.entries(testing).map(([name, module]) => [name, keys(module)])), {
			LspProbe: ["initialize"],
			LspProcess: ["LspProcess", "spawn"],
			LspTestError: ["LspTestError"],
		});
	});

	it("each entry lists its modules", () => {
		for (const [entry, listed] of [
			[Index, modules],
			[Testing, testing],
		] as const) {
			assert.deepStrictEqual(keys(entry), keys(listed));
			const found = new Map<string, object>(Object.entries(entry));
			for (const [name, module] of Object.entries(listed)) assert.strictEqual(found.get(name), module, name);
		}
	});

	it("no class keeps a static that is now an export of its module", () => {
		assert.isFalse(Object.hasOwn(LspPositionIndex.LspPositionIndex, "make"));
		assert.isFalse(Object.hasOwn(LspProcess.LspProcess, "spawn"));
	});

	it("the process client is built by spawn alone", () => {
		// @ts-expect-error the constructor is private
		const construct = () => new LspProcess.LspProcess({});
		assert.isFunction(construct);
	});
});

describe("the error classes", () => {
	it("the test tooling fails with an LspTestError", () => {
		const error = LspTestError.LspTestError.make({ reason: "TimedOut", message: "timed out waiting for x" });
		assert.strictEqual(error._tag, "LspTestError");
		assert.strictEqual(LspTestError.LspTestError.identifier, "LspTestError");
	});

	it("a refused registration is an LspWatchedFilesUnsupportedError", () => {
		const failure = Result.getFailure(LspWatchedFiles.registrationResult({}, { id: "a", watchers: [] }));
		assert.isTrue(
			failure._tag === "Some" && failure.value instanceof Index.LspWatchedFiles.LspWatchedFilesUnsupportedError,
		);
		const error = LspWatchedFiles.LspWatchedFilesUnsupportedError.make({ capability: "dynamicRegistration" });
		assert.strictEqual(error._tag, "LspWatchedFilesUnsupportedError");
		assert.strictEqual(LspWatchedFiles.LspWatchedFilesUnsupportedError.identifier, "LspWatchedFilesUnsupportedError");
	});

	it("a malformed frame is an LspFrameError, and one stored by an earlier version still decodes", () => {
		const failure = Result.getFailure(LspFrame.decodeAllResult("X: 1\r\n\r\n"));
		assert.isTrue(failure._tag === "Some" && failure.value instanceof Index.LspFrame.LspFrameError);
		assert.strictEqual(LspFrame.LspFrameError.identifier, "LspFrameError");
		// What the class encoded to before it moved into its module's namespace.
		const stored = { _tag: "LspFrameError", code: "MissingContentLength", offset: 3, excerpt: '"X: 1\\r\\n\\r\\n"' };
		const codec = Schema.toCodecJson(LspFrame.LspFrameError);
		const error = Schema.decodeUnknownSync(codec)(stored);
		assert.instanceOf(error, LspFrame.LspFrameError);
		assert.deepStrictEqual(Schema.encodeUnknownSync(codec)(error), stored);
		assert.strictEqual(error.message, 'the LSP frame at byte 3 has no Content-Length header: "X: 1\\r\\n\\r\\n"');
	});

	it.effect("a failed launch fails with a LaunchFailedError", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(LspStdio.launch(Effect.fail("boom")));
			const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
			assert.instanceOf(error, Error);
			assert.strictEqual(error.name, "LaunchFailedError");
			assert.strictEqual(error.constructor.name, "LaunchFailedError");
			assert.strictEqual(error.message, "the language server failed (exit 1)");
		}),
	);
});

describe("the messages that name a function", () => {
	it("keep the spelling they were written with", () => {
		assert.throws(() => LspUri.fromPath("a"), 'LspUri.fromPath: "a" is not an absolute posix path');
		assert.throws(() => LspUri.fromPath("/\0"), "LspUri.fromPath: a path cannot hold a NUL character");
		const index = LspPositionIndex.make("a");
		assert.throws(() => index.positionAt(1.5), "LspPositionIndex: offset must be an integer, received 1.5");
	});
});
