import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import type { ActionProgress } from "../../src/index.js";
import { ActionBuilder, BuildFailed } from "../../src/index.js";
import { configOf, withFiles } from "../e2e/action-fixture.js";

const Live = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const ACTION = {
	"src/main.ts": 'console.log("main");\n',
	"src/post.ts": 'console.log("post");\n',
	"action.yml": `name: test
description: A test action
runs:
  using: node24
  main: dist/main.js
branding:
  icon: zap
  color: blue
`,
};

const base = { validate: true, persist: true, ci: false, check: false } as const;

const recorder = () => {
	const events: Array<ActionProgress> = [];
	return {
		events,
		onProgress: (event: ActionProgress) =>
			Effect.sync(() => {
				events.push(event);
			}),
	};
};

const tags = (events: ReadonlyArray<ActionProgress>) =>
	events.map((event) =>
		"step" in event ? `${event._tag}:${event.step}` : "entry" in event ? `${event._tag}:${event.entry}` : event._tag,
	);

describe("ActionBuilder.build progress", () => {
	it.live("reports the steps, then each entry, in the order they run", () =>
		withFiles(ACTION, (cwd) =>
			Effect.gen(function* () {
				const { events, onProgress } = recorder();
				yield* ActionBuilder.build({ ...base, cwd, root: cwd, config: configOf(), onProgress });
				assert.deepStrictEqual(tags(events), [
					"Planned",
					"StepStarted:validate",
					"StepDone:validate",
					"Entries",
					"EntryStarted:main",
					"EntryDone:main",
					"EntryStarted:post",
					"EntryDone:post",
					"StepStarted:persist",
					"StepDone:persist",
				]);
				assert.deepStrictEqual(events[0], { _tag: "Planned", steps: ["validate", "persist"] });
				assert.deepStrictEqual(events[3], {
					_tag: "Entries",
					entries: ["main", "post"],
					importChecked: ["main", "post"],
				});
				const done = events.filter((event) => event._tag === "EntryDone");
				assert.deepStrictEqual(
					done.map((event) => event.importCheck),
					["passed", "passed"],
				);
			}).pipe(Effect.provide(Live)),
		),
	);

	it.live("with the load check off, Entries names no checked entry and each EntryDone says skipped", () =>
		withFiles(ACTION, (cwd) =>
			Effect.gen(function* () {
				const { events, onProgress } = recorder();
				const config = configOf({ build: { importCheck: false } });
				yield* ActionBuilder.build({ ...base, cwd, root: cwd, config, onProgress });
				const entries = events.find((event) => event._tag === "Entries");
				assert.deepStrictEqual(entries, { _tag: "Entries", entries: ["main", "post"], importChecked: [] });
				assert.deepStrictEqual(
					events.flatMap((event) => (event._tag === "EntryDone" ? [event.importCheck] : [])),
					["skipped", "skipped"],
				);
			}).pipe(Effect.provide(Live)),
		),
	);

	it.live("plans a check in place of the persist step under check", () =>
		withFiles(ACTION, (cwd) =>
			Effect.gen(function* () {
				yield* ActionBuilder.build({ ...base, cwd, root: cwd, config: configOf() });
				const { events, onProgress } = recorder();
				yield* ActionBuilder.build({ ...base, check: true, cwd, root: cwd, config: configOf(), onProgress });
				assert.deepStrictEqual(events[0], { _tag: "Planned", steps: ["validate", "check"] });
				assert.deepStrictEqual(events.at(-1), { _tag: "StepDone", step: "check", ok: true });
			}).pipe(Effect.provide(Live)),
		),
	);

	it.live("plans no validate step when validation is off, and no persist step when persisting is off", () =>
		withFiles(ACTION, (cwd) =>
			Effect.gen(function* () {
				const { events, onProgress } = recorder();
				yield* ActionBuilder.build({
					...base,
					validate: false,
					persist: false,
					cwd,
					root: cwd,
					config: configOf(),
					onProgress,
				});
				assert.deepStrictEqual(events[0], { _tag: "Planned", steps: [] });
				assert.isFalse(tags(events).some((tag) => tag.startsWith("Step")));
			}).pipe(Effect.provide(Live)),
		),
	);

	it.live("each entry's EntryDone and stats carry its bytes and gzip", () =>
		withFiles(ACTION, (cwd) =>
			Effect.gen(function* () {
				const { events, onProgress } = recorder();
				const result = yield* ActionBuilder.build({ ...base, cwd, root: cwd, config: configOf(), onProgress });
				const done = events.find((event) => event._tag === "EntryDone" && event.entry === "main");
				const stats = result.build.entries[0]?.stats;
				if (done?._tag !== "EntryDone" || stats === undefined) return assert.fail("main did not finish");
				assert.isTrue(done.ok);
				assert.strictEqual(done.bytes, stats.size);
				assert.strictEqual(done.gzip, stats.gzip);
				assert.isAbove(done.gzip, 0);
				assert.isAbove(done.bytes, 0);
			}).pipe(Effect.provide(Live)),
		),
	);

	it.live("the persist step names where the build was copied", () =>
		withFiles(ACTION, (cwd) =>
			Effect.gen(function* () {
				const { events, onProgress } = recorder();
				yield* ActionBuilder.build({ ...base, cwd, root: cwd, config: configOf(), onProgress });
				assert.deepStrictEqual(events.at(-1), {
					_tag: "StepDone",
					step: "persist",
					ok: true,
					detail: ".github/actions/local",
				});
			}).pipe(Effect.provide(Live)),
		),
	);

	it.live("a failed bundle emits EntryDone with ok false and no persist step runs", () =>
		withFiles({ ...ACTION, "src/main.ts": 'import "./missing.js";\n' }, (cwd) =>
			Effect.gen(function* () {
				const { events, onProgress } = recorder();
				const error = yield* ActionBuilder.build({ ...base, cwd, root: cwd, config: configOf(), onProgress }).pipe(
					Effect.flip,
				);
				assert.instanceOf(error, BuildFailed);
				const done = events.find((event) => event._tag === "EntryDone" && event.entry === "main");
				assert.deepStrictEqual(done && { ...done, ms: 0 }, {
					_tag: "EntryDone",
					entry: "main",
					ms: 0,
					bytes: 0,
					gzip: 0,
					ok: false,
				});
				assert.isFalse(tags(events).includes("StepStarted:persist"));
			}).pipe(Effect.provide(Live)),
		),
	);

	it.live("a failing onProgress does not fail the build", () =>
		withFiles(ACTION, (cwd) =>
			Effect.gen(function* () {
				const result = yield* ActionBuilder.build({
					...base,
					cwd,
					root: cwd,
					config: configOf(),
					onProgress: () => Effect.die("boom"),
				});
				assert.isTrue(result.build.success);
			}).pipe(Effect.provide(Live)),
		),
	);
});
