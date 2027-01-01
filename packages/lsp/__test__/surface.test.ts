// The names a consumer can hold: every error class under the name, the `_tag` and the identifier it fails with.

import { assert, describe, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { LspStdio, LspWatchedFilesUnsupportedError } from "../src/index.js";
import { LspTestError } from "../src/testing.js";

describe("the error classes", () => {
	it("the test tooling fails with an LspTestError", () => {
		const error = LspTestError.make({ reason: "TimedOut", message: "timed out waiting for x" });
		assert.strictEqual(error._tag, "LspTestError");
		assert.strictEqual(LspTestError.identifier, "LspTestError");
	});

	it("a refused registration is an LspWatchedFilesUnsupportedError", () => {
		const error = LspWatchedFilesUnsupportedError.make({ capability: "dynamicRegistration" });
		assert.strictEqual(error._tag, "LspWatchedFilesUnsupportedError");
		assert.strictEqual(LspWatchedFilesUnsupportedError.identifier, "LspWatchedFilesUnsupportedError");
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
