// What the promise and synchronous runners say about a command that never started. Node's own error holds the whole
// argument list in `spawnargs`, and quotes an argument it refuses in its message, so these run real failed starts.

import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { NodeRunOnce, NodeToolDiscoverySync } from "../src/node.js";
import { runBounded } from "../src/node-bounded.js";
import * as Tool from "../src/Tool.js";
import * as ToolDiscoverySync from "../src/ToolDiscoverySync.js";

const MISSING = "no-such-executable-effected";
const MARK = "M4RKER";
const ARGS = ["publish", `it's a ${MARK}`, "--token", MARK];
/** An argument Node refuses before it spawns anything, quoting it in the message. */
const REFUSED = [`${MARK}\0`];

/** Every rendering of `error` a logger might print. */
const shown = (error: unknown): string => {
	const all = { depth: null, showHidden: true, maxStringLength: null } as const;
	const text = error instanceof Error ? `${error.message}\n${error.stack}` : "";
	return `${inspect(error, all)}\n${inspect(error, { ...all, customInspect: false })}\n${JSON.stringify(error)}\n${text}`;
};

const assertError: (error: unknown) => asserts error is NodeJS.ErrnoException = (error) =>
	assert.instanceOf(error, Error);

/** Each runner, answering the error it reports for a command that never started. */
const RUNNERS: ReadonlyArray<
	readonly [name: string, run: (command: string, args: ReadonlyArray<string>) => Promise<unknown>]
> = [
	[
		"runBounded",
		async (command, args) => {
			const result = await runBounded(command, args, { timeoutMs: 60_000 });
			return result._tag === "SpawnFailed" ? result.error : undefined;
		},
	],
	[
		"NodeToolDiscoverySync.spawnSync",
		async (command, args) => NodeToolDiscoverySync.spawnSync(command, args, {}).error,
	],
	[
		"NodeRunOnce.runCommandSync, capturing",
		async (command, args) =>
			NodeRunOnce.runCommandSync(command, args, { stdio: "capture", maxOutputBytes: 1024 }).error,
	],
	[
		"NodeRunOnce.runCommandSync, inheriting",
		async (command, args) =>
			NodeRunOnce.runCommandSync(command, args, { stdio: "inherit", maxOutputBytes: 1024 }).error,
	],
];

describe("the error of a command that never started", () => {
	for (const [name, run] of RUNNERS) {
		it(`${name}: shows no argument, and keeps what a caller branches on`, async () => {
			const error = await run(MISSING, ARGS);
			assertError(error);
			assert.include<NodeJS.ErrnoException>(error, { code: "ENOENT", path: MISSING });
			assert.include(error.message, MISSING);
			assert.isFalse("spawnargs" in error);
			assert.notInclude(shown(error), MARK);
		});

		it(`${name}: does not quote an argument Node refuses`, async () => {
			const error = await run(process.execPath, REFUSED);
			assertError(error);
			assert.include<NodeJS.ErrnoException>(error, { name: "TypeError", code: "ERR_INVALID_ARG_VALUE" });
			assert.include(error.message, "must be a string without null bytes");
			assert.include(error.stack ?? "", "\n    at ");
			assert.notInclude(shown(error), MARK);
		});
	}

	it("NodeToolDiscoverySync.spawnSync reports a refused argument rather than throwing it, with the result's own types", () => {
		assert.include(NodeToolDiscoverySync.spawnSync(process.execPath, REFUSED, {}), { status: null, stdout: "" });
		assert.include(NodeToolDiscoverySync.spawnSync(MISSING, ARGS, {}), { status: null, stdout: "" });
	});

	it("ToolDiscoverySync.make keeps nothing of the spawn's error, reported or thrown", () => {
		const raw = Object.assign(new Error(`spawn ${MARK}`), { spawnargs: [MARK] });
		let spawns = 0;
		const reported = ToolDiscoverySync.make({
			spawn: () => {
				spawns++;
				return { error: raw, status: null, stdout: "" };
			},
		});
		const threw = ToolDiscoverySync.make({
			spawn: () => {
				spawns++;
				throw raw;
			},
		});
		for (const discovery of [reported, threw]) {
			const result = discovery.resolveResult(Tool.make("effected-tool"));
			if (Result.isSuccess(result)) return assert.fail("an absent tool resolved");
			assert.strictEqual(result.failure._tag, "ToolNotFoundError");
			assert.notInclude(shown(result.failure), MARK);
		}
		assert.strictEqual(spawns, 2);
	});
});
