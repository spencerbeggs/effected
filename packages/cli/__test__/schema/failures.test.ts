// Every failure the schema library can end a run with, and the exit code the commands give it.
import { assert, describe, it } from "@effect/vitest";
import {
	InstanceValidatorError,
	JsonDepthExceededError,
	NonJsonValueError,
	SchemaConversionError,
	SchemaFileReadError,
	SchemaFileWriteError,
	SchemaValidatorError,
	UndeclaredAnnotationKeyError,
} from "@effected/schemastore";
import { Effect, PlatformError, Runtime } from "effect";
import { SchemaConfigError, SchemaRunError } from "../../src/commands/schema/errors.js";
import { schemaFailures } from "../../src/commands/schema/execute.js";

const cause = new Error("the cause");
const $id = "https://example.com/a.json";

const mapped = <E extends { readonly _tag: string }>(error: E) =>
	Effect.flip(
		(schemaFailures as unknown as Record<string, (error: E) => Effect.Effect<never, unknown>>)[error._tag]?.(error) ??
			Effect.fail(`${error._tag} is not mapped`),
	);

describe("schemaFailures", () => {
	it.effect("a schema at fault is SchemaConfigError, exit 2, keeping the library's message", () =>
		Effect.gen(function* () {
			for (const [error, text] of [
				[new SchemaConversionError({ $id, cause }), "the cause"],
				[new UndeclaredAnnotationKeyError({ $id, keys: ["x-odd"] }), '"x-odd"'],
				[new NonJsonValueError({ path: "/a", found: "bigint" }), "bigint"],
				[new JsonDepthExceededError({ path: "/a", maxDepth: 256 }), "256"],
			] as const) {
				const failure = yield* mapped(error);
				assert.instanceOf(failure, SchemaConfigError, error._tag);
				assert.strictEqual(Runtime.getErrorExitCode(failure), 2, error._tag);
				assert.include(failure.message, text);
			}
		}),
	);

	it.effect("a file or an engine at fault is SchemaRunError, exit 3, keeping the library's message", () =>
		Effect.gen(function* () {
			for (const [error, text] of [
				[new SchemaValidatorError({ cause }), "the cause"],
				[new InstanceValidatorError({ cause }), "the cause"],
				[new SchemaFileReadError({ path: "/repo/a.json", cause }), "/repo/a.json"],
				[new SchemaFileWriteError({ path: "/repo/a.json", cause }), "/repo/a.json"],
				[
					PlatformError.systemError({
						_tag: "PermissionDenied",
						module: "FileSystem",
						method: "open",
						pathOrDescriptor: "/repo/a.json",
					}),
					"/repo/a.json",
				],
			] as const) {
				const failure = yield* mapped(error);
				assert.instanceOf(failure, SchemaRunError, error._tag);
				assert.strictEqual(Runtime.getErrorExitCode(failure), 3, error._tag);
				assert.include(failure.message, text);
			}
		}),
	);
});
