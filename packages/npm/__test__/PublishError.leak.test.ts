import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as LocalExec from "@effected/commands/LocalExec";
import { ScriptedSpawner } from "@effected/commands/testing";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { SpanCapture } from "@effected/testing";
import { Cause, Effect, Exit, Layer, Option } from "effect";
import { PackagePublish } from "../src/PackagePublish.js";
import { PublishError } from "../src/PublishError.js";
import { fakeDigest } from "./publish-fixtures.js";

/*
 * What npm or pnpm printed is on a field of `PublishError`, read on purpose, and in none of the text the error renders
 * as: a message is what every log line, report and span event shows.
 */

const SECRET = "npm_s3cretFromTheChild0123";

/** Every rendering of a failure that a reader gets without asking for the output. */
const textsOf = (error: PublishError): Readonly<Record<string, string>> => ({
	message: error.message,
	string: String(error),
	stack: error.stack ?? "",
	pretty: Cause.pretty(Cause.fail(error)),
});

const assertWithheld = (error: PublishError) => {
	for (const [name, text] of Object.entries(textsOf(error))) {
		assert.include(text, error.message, `control: ${name} renders the error`);
		assert.notInclude(text, SECRET, name);
	}
};

describe("PublishError.message", () => {
	const where = { subject: "/work/pkg", registry: "https://r.example/", exitCode: 1, output: `boom ${SECRET}` };
	const cases: ReadonlyArray<readonly [PublishError, string]> = [
		[PublishError.make({ kind: "auth", ...where }), "Could not write npm auth for https://r.example/"],
		[PublishError.make({ kind: "pack", ...where }), "npm pack failed for /work/pkg (exit 1)"],
		[PublishError.make({ kind: "publish", ...where }), "npm publish failed for /work/pkg (exit 1)"],
		[PublishError.make({ kind: "publish", tool: "pnpm", ...where }), "pnpm publish failed for /work/pkg (exit 1)"],
		[PublishError.make({ kind: "output", ...where }), "npm produced unreadable output for /work/pkg"],
		[PublishError.make({ kind: "digest", ...where }), "Packed tarball could not be read for hashing for /work/pkg"],
		[PublishError.make({ kind: "manifest", ...where }), "The tarball's package.json could not be read for /work/pkg"],
		[
			PublishError.make({ kind: "registry-override", ...where }),
			"The tarball's publishConfig names a registry, which pnpm would publish to in place of https://r.example/ for /work/pkg",
		],
		[
			PublishError.make({ kind: "pnpm-version", ...where }),
			`pnpm ${PackagePublish.provenancePnpmFloor} or later is required to publish with provenance for /work/pkg (exit 1)`,
		],
		[
			PublishError.make({ kind: "executor", ...where }),
			"A pinned npm or pnpm was requested, but this project has no launcher to fetch it",
		],
	];
	for (const [error, message] of cases) {
		it(`${error.tool ?? "npm"} ${error.kind} names the step and none of its output`, () => {
			assert.strictEqual(error.message, message);
			assertWithheld(error);
			assert.strictEqual(error.output, `boom ${SECRET}`, "the field holds it");
			assert.strictEqual(error.messageWithOutput(), `${message}:\nboom ${SECRET}`);
		});
	}
});

describe("PublishError.messageWithOutput", () => {
	it("is the message alone when nothing was printed", () => {
		for (const fields of [{}, { output: " \n" }]) {
			const error = PublishError.make({ kind: "publish", exitCode: 1, ...fields });
			assert.strictEqual(error.messageWithOutput(), "npm publish failed (exit 1)");
		}
	});

	it("renders the last 2000 characters and counts what it cut", () => {
		const last = "z".repeat(2000);
		const error = PublishError.make({ kind: "publish", output: `${"a".repeat(500)}${last}\n` });
		assert.strictEqual(
			error.messageWithOutput(),
			`npm publish failed:\n...[500 chars truncated from head]...\n${last}`,
		);
	});
});

describe("PackagePublish failures keep what npm printed off their text", () => {
	const run = (program: Effect.Effect<unknown, unknown, PackagePublish>, result: ScriptedSpawner.ScriptResult) =>
		SpanCapture.run(
			Effect.provide(
				program,
				PackagePublish.layer.pipe(
					Layer.provide(
						Layer.mergeAll(
							ScriptedSpawner.make(() => result).layer,
							MemoryFileSystem.makeSync({ "/pkg": MemoryFileSystem.directory() }).layer,
							fakeDigest,
							LocalExec.layerNoop,
						),
					),
				),
			),
		);
	const pack = Effect.flatMap(PackagePublish, (publish) => publish.pack("/pkg"));
	const dryRun = Effect.flatMap(PackagePublish, (publish) => publish.dryRun("/pkg"));
	const publish = Effect.flatMap(PackagePublish, (service) =>
		service.publishTarball("/pkg/pkg.tgz", { registry: "https://r.example/" }),
	);
	const cases: ReadonlyArray<
		readonly [
			string,
			Effect.Effect<unknown, unknown, PackagePublish>,
			ScriptedSpawner.ScriptResult,
			PublishError["kind"],
		]
	> = [
		["a refused publish", publish, { stderr: `npm error 403 ${SECRET}`, exit: 1 }, "publish"],
		["a killed publish", publish, { stderr: `npm error 403 ${SECRET}`, signal: "SIGKILL" }, "publish"],
		["a refused pack", pack, { stderr: `npm error ${SECRET}`, exit: 1 }, "pack"],
		["a pack that prints no JSON", pack, { stdout: `${SECRET} is not JSON` }, "output"],
		["a dry run that prints no JSON", dryRun, { stdout: `{"a":${SECRET}` }, "output"],
		["a pack of nothing", pack, { stdout: "[]" }, "output"],
	];
	for (const [name, program, result, kind] of cases) {
		it.effect(name, () =>
			Effect.gen(function* () {
				const { exit, spans } = yield* run(program, result);
				const error = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
				if (!(error instanceof PublishError)) return assert.fail("expected a PublishError");
				assert.strictEqual(error.kind, kind);
				assertWithheld(error);
				if (kind !== "output") {
					assert.include(error.messageWithOutput(), "npm error", "the caller can still ask for it");
					assert.include(error.messageWithOutput(), SECRET);
				}
				for (const span of spans) {
					if (Option.isNone(span.exit)) return assert.fail(`${span.name} did not end`);
					assert.notInclude(inspect(span.exit.value, { depth: null, showHidden: true }), SECRET, span.name);
				}
			}),
		);
	}
});
