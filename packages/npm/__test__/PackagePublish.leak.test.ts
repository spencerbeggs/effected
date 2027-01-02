import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as LocalExec from "@effected/commands/LocalExec";
import { ScriptedSpawner } from "@effected/commands/testing";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { SpawnFaults } from "@effected/testing";
import { Cause, Effect, Exit, Layer, Option, Tracer } from "effect";
import { PackagePublish } from "../src/PackagePublish.js";
import { PublishError } from "../src/PublishError.js";
import { fakeDigest } from "./publish-fixtures.js";

/*
 * Nothing npm printed is in what a `effected.npm.PackagePublish.*` span receives, on success or failure, by any
 * rendering of its exit a tracer could make. The caller still receives it: on `PublishError.output`, its `cause`, and
 * a dry run's `output`.
 */

const MARK = "CHLD-MARK";
const decoder = new TextDecoder();

/** Every string reachable through own property values (symbols and non-enumerables included), map and set entries. */
const ownStrings = (root: unknown): ReadonlyArray<string> => {
	const found: Array<string> = [];
	const seen = new WeakSet<object>();
	const stack: Array<unknown> = [root];
	while (stack.length > 0) {
		const value = stack.pop();
		if (typeof value === "string") {
			found.push(value);
			continue;
		}
		if (typeof value !== "object" || value === null || seen.has(value)) continue;
		seen.add(value);
		if (value instanceof Uint8Array) {
			found.push(decoder.decode(value));
			continue;
		}
		if (value instanceof Map) for (const [key, entry] of value) stack.push(key, entry);
		if (value instanceof Set) for (const entry of value) stack.push(entry);
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (descriptor !== undefined && "value" in descriptor) stack.push(descriptor.value);
		}
	}
	return found;
};

/** The renderings of `exit` that hold the marker, by name. */
const leaksOf = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(exit, { depth: null, showHidden: true })],
		["json", JSON.stringify(exit) ?? ""],
		["walk", ownStrings(exit).join("\n")],
	];
	if (Exit.isFailure(exit)) renderings.push(["pretty", Cause.pretty(exit.cause)]);
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;

/** Runs `program` over a scripted npm under a recording tracer: its exit, and the exit of the span named `name`. */
const record = (
	name: string,
	program: Effect.Effect<unknown, unknown, PackagePublish>,
	result: ScriptedSpawner.ScriptResult,
	dying = false,
) =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const fs = MemoryFileSystem.makeSync({ "/pkg": MemoryFileSystem.directory() });
		const layer = PackagePublish.layer.pipe(
			Layer.provide(
				Layer.mergeAll(
					dying
						? SpawnFaults.dyingFinalizer(ScriptedSpawner.make(() => result).layer)
						: ScriptedSpawner.make(() => result).layer,
					fs.layer,
					fakeDigest,
					LocalExec.layerNoop,
				),
			),
		);
		const exit = yield* Effect.exit(program.pipe(Effect.provide(layer), Effect.withTracer(tracer)));
		const span = started.find((candidate) => candidate.name === name);
		if (span === undefined) return assert.fail(`no ${name} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${name} did not end`);
		return { exit, spanExit: span.status.exit };
	});

/** The span ended as the caller's run did and holds no marker, and the caller holds it exactly when `holds`. */
const assertClean = (
	recorded: { readonly exit: Exit.Exit<unknown, unknown>; readonly spanExit: Exit.Exit<unknown, unknown> },
	holds: boolean,
) => {
	assert.deepStrictEqual(leaksOf(recorded.spanExit), [], "the span's exit holds npm's output");
	assert.strictEqual(recorded.spanExit._tag, recorded.exit._tag);
	const theirs = failureOf(recorded.exit);
	if (theirs !== undefined) {
		const ours = failureOf(recorded.spanExit);
		if (!(theirs instanceof PublishError && ours instanceof PublishError)) {
			return assert.fail("expected a PublishError on both sides");
		}
		assert.strictEqual(ours.kind, theirs.kind);
		assert.strictEqual(ours.subject, theirs.subject);
		assert.strictEqual(ours.exitCode, theirs.exitCode);
	}
	// The control: the caller still receives what npm printed.
	assert.strictEqual(leaksOf(recorded.exit).includes("walk"), holds, "what the caller receives");
};

const pack = Effect.gen(function* () {
	return yield* (yield* PackagePublish).pack("/pkg");
});
const dryRun = Effect.gen(function* () {
	return yield* (yield* PackagePublish).dryRun("/pkg");
});
const publish = Effect.gen(function* () {
	return yield* (yield* PackagePublish).publishTarball("/pkg/pkg-1.0.0.tgz", {
		registry: "https://registry.npmjs.org/",
	});
});

describe("no effected.npm.PackagePublish span receives what npm printed", () => {
	// The last field: whether the caller's result holds what npm printed.
	const cases: ReadonlyArray<
		readonly [string, string, Effect.Effect<unknown, unknown, PackagePublish>, ScriptedSpawner.ScriptResult, boolean]
	> = [
		["pack, a non-zero npm", "effected.npm.PackagePublish.pack", pack, { stdout: MARK, stderr: MARK, exit: 1 }, true],
		[
			"pack, a signalled npm",
			"effected.npm.PackagePublish.pack",
			pack,
			{ stdout: MARK, stderr: MARK, signal: "SIGKILL" },
			true,
		],
		// The decode failure names the path and the expected type, never the value it read.
		[
			"pack, JSON that does not decode",
			"effected.npm.PackagePublish.pack",
			pack,
			{ stdout: JSON.stringify([{ name: "pkg", version: "1.0.0", filename: "pkg.tgz", size: MARK }]) },
			false,
		],
		[
			"publishTarball, a non-zero npm",
			"effected.npm.PackagePublish.publishTarball",
			publish,
			{ stdout: MARK, stderr: MARK, exit: 1 },
			true,
		],
		// A publish's value is the provenance URL, matched to a log index, and how npm authenticated.
		[
			"publishTarball, a published tarball",
			"effected.npm.PackagePublish.publishTarball",
			publish,
			{ stdout: "+ pkg@1.0.0 https://search.sigstore.dev/?logIndex=42", stderr: MARK },
			false,
		],
		[
			"dryRun, a non-zero npm",
			"effected.npm.PackagePublish.dryRun",
			dryRun,
			{ stdout: MARK, stderr: MARK, exit: 1 },
			true,
		],
		[
			"dryRun, a packable package",
			"effected.npm.PackagePublish.dryRun",
			dryRun,
			{ stdout: JSON.stringify([{ name: "pkg", version: "1.0.0", filename: MARK }]), stderr: MARK },
			true,
		],
	];
	for (const [label, name, program, result, holds] of cases) {
		it.effect(label, () =>
			Effect.gen(function* () {
				assertClean(yield* record(name, program, result), holds);
			}),
		);
	}
});

describe("no effected.npm.PackagePublish span receives what npm printed when a finalizer of the spawn dies", () => {
	// The command error reaches the span as a defect beside the finalizer's: no PublishError is built around it.
	const signalled: ScriptedSpawner.ScriptResult = { stdout: MARK, stderr: MARK, signal: "SIGKILL" };
	const cases: ReadonlyArray<readonly [string, Effect.Effect<unknown, unknown, PackagePublish>]> = [
		["effected.npm.PackagePublish.pack", pack],
		["effected.npm.PackagePublish.publishTarball", publish],
		["effected.npm.PackagePublish.dryRun", dryRun],
	];
	for (const [name, program] of cases) {
		it.effect(name, () =>
			Effect.gen(function* () {
				const recorded = yield* record(name, program, signalled, true);
				assert.deepStrictEqual(leaksOf(recorded.spanExit), [], "the span's exit holds npm's output");
				if (!Exit.isFailure(recorded.exit)) return assert.fail("expected the run to die");
				assert.isTrue(Cause.hasDies(recorded.exit.cause));
				// The control: the caller still receives what npm printed.
				assert.include(leaksOf(recorded.exit), "walk");
			}),
		);
	}
});
