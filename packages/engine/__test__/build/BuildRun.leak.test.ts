// A build that crashes on a hook replay's failure: the bundler's error keeps what the child printed off its message,
// and `messageWithOutput()` renders it. The tool's answer shows it to the person or agent who asked, on
// `failureOutput`, and nowhere else: not in the failure stamped in `issues`, not in the journal lines, and not in the
// exit of the `effected.engine.BuildRun.run` span, which would otherwise end holding the whole answer.

import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { BundlerSeams } from "@effected/bundler";
import { flattenIssues, serializeIssues } from "@effected/bundler";
import { JournalWatcher } from "@effected/jsonl";
import type { MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, Stream, Tracer } from "effect";
import { BuildRun } from "../../src/build/BuildRun.js";
import { BuildRunResult } from "../../src/build/BuildRunResult.js";

const ROOT = "/repo";
const CWD = `${ROOT}/packages/a`;
const BUILD_JOURNAL = `${ROOT}/.cache/effected/build.jsonl`;
const ISSUE_JOURNAL = `${ROOT}/.cache/effected/issues.jsonl`;
const SPAN = "effected.engine.BuildRun.run";
const MARK = "HOOK-REPLAY-PRINTED-THIS";

const idleWatcher = Layer.succeed(JournalWatcher, { watch: () => Effect.succeed(Stream.never) });

const workspace = {
	[`${ROOT}/package.json`]: JSON.stringify({ name: "root" }),
	[`${ROOT}/pnpm-workspace.yaml`]: 'packages:\n  - "packages/*"\n',
	[`${CWD}/package.json`]: JSON.stringify({ name: "@scope/a", version: "1.0.0", exports: { ".": "./src/index.ts" } }),
};

/** `@effected/commands`' error as a hook replay's failure reaches the build: its stream is the child's output. */
const commandFailure = () =>
	Object.assign(new Error('Command "node replay-pnpmfile.cjs" failed (exit 1)'), {
		_tag: "CommandFailedError",
		kind: "nonZero",
		command: "node",
		args: ["replay-pnpmfile.cjs"],
		exitCode: 1,
		stderr: MARK,
		messageWithOutput: () => `Command "node replay-pnpmfile.cjs" failed (exit 1):\n${MARK}`,
	});

const seamsFor = (handle: MemoryFileSystemHandle, thrown: unknown): Partial<BundlerSeams> => ({
	readPackageJson: () => ({ name: "@scope/a", version: "1.0.0", exports: { ".": "./src/index.ts" } }),
	readTsconfigJsx: () => ({}),
	writeTsconfig: () => "/fake/tsconfig.json",
	buildTargetGroups: () => Promise.reject(thrown),
	writeTargetsBinding: (cwd) => `${cwd}/dist/prod/targets.json`,
	runMetaPass: async () => {},
	writeIssues: ({ cwd, reports, buildOk, failure }) => {
		const path = `${cwd}/dist/prod/issues.json`;
		handle.write(
			path,
			serializeIssues(
				flattenIssues(reports, { target: "prod", generatedAt: new Date().toISOString(), buildOk, failure }),
			),
		);
		return path;
	},
});

/** One build that crashes with `thrown`, under a recording tracer. */
const crashed = (thrown: unknown) =>
	Effect.gen(function* () {
		const handle = yield* MemoryFileSystem.makeHandle(workspace);
		const spans: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				spans.push(span);
				return span;
			},
		});
		const result = yield* BuildRun.run(
			{ noExe: false },
			{ cwd: CWD, ci: false, journalWatcher: idleWatcher, seams: seamsFor(handle, thrown) },
		).pipe(Effect.provide(handle.layer), Effect.withTracer(tracer));
		const span = spans.find((candidate) => candidate.name === SPAN);
		if (span === undefined) return assert.fail(`no ${SPAN} span`);
		return { handle, result, span };
	});

describe("a build that crashes on a hook replay's failure", () => {
	it.effect("answers the child's output on failureOutput, and keeps it out of issues, journals and the span", () =>
		Effect.gen(function* () {
			const { handle, result, span } = yield* crashed(
				new Error("manifest resolution failed", { cause: commandFailure() }),
			);
			assert.strictEqual(result.verdict, "failed");
			assert.instanceOf(result, BuildRunResult);
			// The user-facing answer carries the output, tailed, for the front end to show.
			assert.include(result.failureOutput ?? "", MARK);
			// The failure line is the bundler's message, read along the chain only as far as the wrapper over the
			// command error.
			assert.strictEqual(result.issues.failure?.message, "manifest resolution failed");
			for (const journal of [BUILD_JOURNAL, ISSUE_JOURNAL]) {
				assert.notInclude(handle.volume.text(journal) ?? "", MARK, journal);
			}
			if (span.status._tag !== "Ended") return assert.fail(`${SPAN} did not end`);
			assert.notInclude(inspect(span.status.exit, { depth: null, showHidden: true }), MARK);
			assert.notInclude(inspect(span.events, { depth: null }), MARK);
		}),
	);

	it.effect("answers no failureOutput for a crash whose error carries no output", () =>
		Effect.gen(function* () {
			const { result } = yield* crashed(new Error("tsdown exploded"));
			assert.strictEqual(result.verdict, "failed");
			assert.strictEqual(result.issues.failure?.message, "tsdown exploded");
			assert.isUndefined(result.failureOutput);
		}),
	);
});
