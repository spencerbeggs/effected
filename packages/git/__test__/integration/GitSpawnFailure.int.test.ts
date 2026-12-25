// @module-tag int
// A git that cannot be started, against the real spawner: core quotes the whole command line into its error, and
// neither the stored detail nor the transcript may carry a value the argv mask hides.

import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect } from "node:util";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Effect, Layer, Logger, References } from "effect";
import { Git, GitCommandError } from "../../src/Git.js";

const TestLayer = Git.layer.pipe(Layer.provideMerge(NodeServices.layer));

let root = "";

beforeAll(async () => {
	root = await mkdtemp(join(tmpdir(), "git-spawn-failure-"));
	// Found on PATH and not executable: a refusal other than "not installed", the arm that keeps core's message.
	await writeFile(join(root, "git"), "not a program\n");
	await chmod(join(root, "git"), 0o644);
});

afterAll(async () => {
	await rm(root, { recursive: true, force: true });
});

/** What a caller, a log and a trace each see of one failed call. */
const observe = (use: (git: Git["Service"]) => Effect.Effect<unknown, unknown>) =>
	Effect.gen(function* () {
		const lines: Array<string> = [];
		const logger = Logger.make((options) => {
			lines.push(inspect(options.message));
		});
		const { exit, spans } = yield* SpanCapture.run(
			Effect.flip(Effect.flatMap(Git, (git) => Git.withRunOptions(use(git), { env: { PATH: root } }))),
		).pipe(
			Effect.provideService(References.MinimumLogLevel, "Debug"),
			Effect.provide(Layer.mergeAll(TestLayer, Logger.layer([logger]))),
		);
		const error = yield* exit;
		return { error, log: lines.join("\n"), seen: inspect({ error, lines, spans }, { depth: null, showHidden: true }) };
	});

describe("a git that cannot be started", () => {
	for (const { name, value, hidden } of [
		{ name: "a quote", value: "hush'MARKER", hidden: "MARKER" },
		{ name: "a backslash", value: "hush\\MARKER", hidden: "MARKER" },
		{ name: "too few characters for the text mask", value: "%#", hidden: "%#" },
		{ name: "nothing special", value: "hushMARKER", hidden: "MARKER" },
	]) {
		it.effect.skipIf(process.platform === "win32")(`shows no config value holding ${name}`, () =>
			Effect.gen(function* () {
				const { error, log, seen } = yield* observe((git) => git.configSet(root, "x.token", value));
				assert.instanceOf(error, GitCommandError);
				// Controls: this is the arm that keeps the platform's own account, and the transcript has it too.
				assert.match((error as GitCommandError).detail ?? "", /^spawn failed: PermissionDenied: /);
				assert.include(log, "spawn failed: PermissionDenied: ");
				assert.notInclude(seen, hidden);
				assert.include((error as GitCommandError).detail ?? "", "git config x.token <redacted>");
			}),
		);
	}

	it.effect.skipIf(process.platform === "win32")("shows no part of a URL's password holding a quote", () =>
		Effect.gen(function* () {
			const { error, seen } = yield* observe((git) => git.remoteAdd(root, "origin", "https://u:hush'MARKER@h/o/r"));
			assert.instanceOf(error, GitCommandError);
			assert.match((error as GitCommandError).detail ?? "", /^spawn failed: PermissionDenied: /);
			assert.notInclude(seen, "MARKER");
		}),
	);
});
