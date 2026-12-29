import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, ConfigProvider, Effect, FileSystem, Logger, Option, PlatformError, References } from "effect";
import { StepSummary } from "../../src/schema/StepSummary.js";

// The env is a `ConfigProvider`, swapped per test; an empty record is the
// unset case, which the real `fromEnv()` default would read from the process.
const env = (record: Record<string, string>) => ConfigProvider.layer(ConfigProvider.fromEnv({ env: record }));

describe("StepSummary.append", () => {
	it.effect("appends to an existing GITHUB_STEP_SUMMARY file and returns true", () =>
		Effect.gen(function* () {
			const appended = yield* StepSummary.append("hello\n");
			assert.isTrue(appended);
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString("/summary.md"), "existing\nhello\n");
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWith({ "/summary.md": "existing\n" })),
			Effect.provide(env({ GITHUB_STEP_SUMMARY: "/summary.md" })),
		),
	);

	it.effect("starts a new line when the existing summary does not end in one", () =>
		Effect.gen(function* () {
			const appended = yield* StepSummary.append("### hello\n");
			assert.isTrue(appended);
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString("/summary.md"), "existing\n### hello\n");
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWith({ "/summary.md": "existing" })),
			Effect.provide(env({ GITHUB_STEP_SUMMARY: "/summary.md" })),
		),
	);

	it.effect("creates the file when GITHUB_STEP_SUMMARY points at nothing yet", () =>
		Effect.gen(function* () {
			const appended = yield* StepSummary.append("hello\n");
			assert.isTrue(appended);
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString("/summary.md"), "hello\n");
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWith({})),
			Effect.provide(env({ GITHUB_STEP_SUMMARY: "/summary.md" })),
		),
	);

	it.effect("returns false and writes nothing when GITHUB_STEP_SUMMARY is unset", () =>
		Effect.gen(function* () {
			const appended = yield* StepSummary.append("hello\n");
			assert.isFalse(appended);
			const fs = yield* FileSystem.FileSystem;
			assert.isFalse(yield* fs.exists("/summary.md"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWith({})), Effect.provide(env({}))),
	);

	it.effect("returns false and writes nothing when GITHUB_STEP_SUMMARY is empty", () =>
		Effect.gen(function* () {
			const appended = yield* StepSummary.append("hello\n");
			assert.isFalse(appended);
		}).pipe(Effect.provide(MemoryFileSystem.layerWith({})), Effect.provide(env({ GITHUB_STEP_SUMMARY: "" }))),
	);

	it.effect("logs a warning and returns false when the write fails", () =>
		Effect.gen(function* () {
			const appended = yield* StepSummary.append("hello\n");
			assert.isFalse(appended);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWith(
					{ "/summary.md": "existing\n" },
					{
						faults: {
							writeFile: (path) =>
								Effect.fail(
									PlatformError.systemError({
										_tag: "PermissionDenied",
										module: "FileSystem",
										method: "writeFile",
										pathOrDescriptor: path,
									}),
								),
						},
					},
				),
			),
			Effect.provide(env({ GITHUB_STEP_SUMMARY: "/summary.md" })),
		),
	);

	it.effect("carries the failure as the log entry's cause, and a plain string as its message", () =>
		Effect.gen(function* () {
			const failure = PlatformError.systemError({
				_tag: "PermissionDenied",
				module: "FileSystem",
				method: "writeFile",
				pathOrDescriptor: "/summary.md",
			});
			const entries: Array<{
				readonly level: string;
				readonly message: unknown;
				readonly cause: Cause.Cause<unknown>;
				readonly annotations: Readonly<Record<string, unknown>>;
			}> = [];
			const logger = Logger.make((entry) => {
				entries.push({
					level: entry.logLevel,
					message: entry.message,
					cause: entry.cause,
					annotations: { ...entry.fiber.getRef(References.CurrentLogAnnotations) },
				});
			});
			const appended = yield* StepSummary.append("hello\n").pipe(
				Effect.provide([
					MemoryFileSystem.layerWith({ "/summary.md": "" }, { faults: { writeFile: () => Effect.fail(failure) } }),
					env({ GITHUB_STEP_SUMMARY: "/summary.md" }),
					Logger.layer([logger]),
				]),
			);

			assert.isFalse(appended);
			assert.lengthOf(entries, 1);
			const [entry] = entries;
			if (entry === undefined) return assert.fail("no entry");
			assert.strictEqual(entry.level, "Warn");
			assert.deepStrictEqual(entry.message, ["StepSummary.append: could not update GITHUB_STEP_SUMMARY"]);
			// The summary file is a filesystem location, which no annotation records.
			assert.deepStrictEqual(entry.annotations, {});
			assert.strictEqual(Option.getOrUndefined(Cause.findErrorOption(entry.cause)), failure);
		}),
	);

	it.effect("logs a warning and returns false when the read fails", () =>
		Effect.gen(function* () {
			const appended = yield* StepSummary.append("hello\n");
			assert.isFalse(appended);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWith(
					{ "/summary.md": "existing\n" },
					{
						faults: {
							readFile: (path) =>
								Effect.fail(
									PlatformError.systemError({
										_tag: "PermissionDenied",
										module: "FileSystem",
										method: "readFile",
										pathOrDescriptor: path,
									}),
								),
						},
					},
				),
			),
			Effect.provide(env({ GITHUB_STEP_SUMMARY: "/summary.md" })),
		),
	);
});
