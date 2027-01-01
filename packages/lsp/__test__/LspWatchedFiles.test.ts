// LspWatchedFiles: the parameters of a dynamic `workspace/didChangeWatchedFiles`
// registration, or why this client cannot take it.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { LspUri, LspWatchedFiles } from "../src/index.js";

const supporting = (relativePatternSupport?: boolean) => ({
	workspace: {
		didChangeWatchedFiles: {
			dynamicRegistration: true,
			...(relativePatternSupport === undefined ? {} : { relativePatternSupport }),
		},
	},
});

const GLOB: LspWatchedFiles.FileWatcher = { globPattern: "**/.okfit.toml" };
const RELATIVE: LspWatchedFiles.FileWatcher = {
	globPattern: { baseUri: LspUri.fromPath("/home/me/shared profile"), pattern: "**/*.toml" },
	kind: 1 | 4,
};

const refusedBy = (result: ReturnType<typeof LspWatchedFiles.registrationResult>) => {
	if (Result.isSuccess(result)) return assert.fail("expected the registration to be refused");
	assert.instanceOf(result.failure, LspWatchedFiles.LspWatchedFilesUnsupportedError);
	return result.failure;
};

describe("LspWatchedFiles.registrationResult", () => {
	it("gives the register and unregister requests, under one id, with the protocol's own spelling", () => {
		const registration = Result.getOrThrow(
			LspWatchedFiles.registrationResult(supporting(true), { id: "watch-1", watchers: [GLOB, RELATIVE] }),
		);
		assert.deepStrictEqual(registration, {
			register: {
				method: "client/registerCapability",
				params: {
					registrations: [
						{
							id: "watch-1",
							method: "workspace/didChangeWatchedFiles",
							registerOptions: {
								watchers: [
									{ globPattern: "**/.okfit.toml" },
									{ globPattern: { baseUri: "file:///home/me/shared%20profile", pattern: "**/*.toml" }, kind: 5 },
								],
							},
						},
					],
				},
			},
			unregister: {
				method: "client/unregisterCapability",
				params: { unregisterations: [{ id: "watch-1", method: "workspace/didChangeWatchedFiles" }] },
			},
		});
	});

	it("is refused unless the client declared dynamicRegistration as true", () => {
		const capabilities: ReadonlyArray<Parameters<typeof LspWatchedFiles.registrationResult>[0]> = [
			{},
			{ workspace: {} },
			{ workspace: { didChangeWatchedFiles: {} } },
			{ workspace: { didChangeWatchedFiles: { dynamicRegistration: false, relativePatternSupport: true } } },
		];
		for (const capability of capabilities) {
			const error = refusedBy(LspWatchedFiles.registrationResult(capability, { id: "a", watchers: [GLOB] }));
			assert.strictEqual(error.capability, "dynamicRegistration");
			assert.include(error.message, "workspace.didChangeWatchedFiles.dynamicRegistration");
		}
	});

	it("reads a client's null or mistyped capability as undeclared", () => {
		// A client's capabilities come off the wire, where nothing has checked them.
		for (const wire of [
			"null",
			'{"workspace":null}',
			'{"workspace":{"didChangeWatchedFiles":null}}',
			'{"workspace":{"didChangeWatchedFiles":{"dynamicRegistration":"yes"}}}',
		]) {
			const error = refusedBy(LspWatchedFiles.registrationResult(JSON.parse(wire), { id: "a", watchers: [GLOB] }));
			assert.strictEqual(error.capability, "dynamicRegistration", wire);
		}
	});

	it("refuses the whole registration when one watcher is relative and the client takes none", () => {
		for (const capabilities of [supporting(), supporting(false)]) {
			const error = refusedBy(
				LspWatchedFiles.registrationResult(capabilities, { id: "a", watchers: [GLOB, RELATIVE] }),
			);
			assert.strictEqual(error.capability, "relativePatternSupport");
			assert.include(error.message, "workspace.didChangeWatchedFiles.relativePatternSupport");
		}
	});

	it("needs no relativePatternSupport for string globs", () => {
		assert.isTrue(
			Result.isSuccess(LspWatchedFiles.registrationResult(supporting(false), { id: "a", watchers: [GLOB] })),
		);
	});

	it("copies the watchers, so a later push does not reach a built request", () => {
		const watchers = [GLOB];
		const { register } = Result.getOrThrow(LspWatchedFiles.registrationResult(supporting(), { id: "a", watchers }));
		watchers.push(GLOB);
		assert.lengthOf(register.params.registrations[0]?.registerOptions.watchers ?? [], 1);
	});
});
