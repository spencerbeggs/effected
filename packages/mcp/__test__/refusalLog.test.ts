// The debug line a refused tool call leaves for the operator: a fixed string, with the failure in the entry's cause,
// where an exporter's redactor reaches it, and never in the message.
import { assert, describe, it } from "@effect/vitest";
import { McpHarness } from "@effected/mcp-kit/testing";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Layer, Logger, Option, Path, References } from "effect";
import { ServerLayer } from "../src/server.js";

const ROOT = "/repo";

describe("a refused tool call", () => {
	for (const [name, tool, tag] of [
		["schema", "schema_check", "ConfigNotFoundError"],
		["package", "package_build", "NotAPackageError"],
		["action", "action_build", "NotAPackageError"],
	] as const) {
		it.effect(`${tool} logs its ${tag} as a cause beside a fixed message`, () =>
			Effect.gen(function* () {
				const entries: Array<{ readonly message: unknown; readonly cause: Cause.Cause<unknown> }> = [];
				const logger = Logger.make<unknown, void>(({ message, cause }) => {
					entries.push({ message, cause });
				});
				const services = yield* Layer.build(
					Layer.merge(MemoryFileSystem.layerWith({ [`${ROOT}/pnpm-workspace.yaml`]: "" }), Path.layer),
				);
				const harness = yield* McpHarness.make(
					ServerLayer({ cwd: ROOT }).pipe(
						Layer.provide([Logger.layer([logger]), Layer.succeed(References.MinimumLogLevel, "Debug")]),
					),
					{ services },
				);
				yield* harness.initialize;
				const { result } = yield* harness.callTool(tool, {});
				assert.isTrue((result as { readonly isError?: boolean }).isError);

				const refused = entries.filter(({ message }) => JSON.stringify(message).includes("tool refused"));
				assert.lengthOf(refused, 1);
				assert.deepStrictEqual(refused[0]?.message, [`${name} tool refused`]);
				const error = Option.getOrUndefined(Cause.findErrorOption(refused[0]?.cause ?? Cause.empty));
				assert.strictEqual((error as { readonly _tag?: string } | undefined)?._tag, tag);
				// Control: the failure names the directory, so the message leaving it out is the logger call's doing.
				assert.include((error as Error).message, ROOT);
			}).pipe(Effect.scoped),
		);
	}
});
