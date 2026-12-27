// `ActionRun.run` over real temporary directories, because rolldown bundles on the real disk.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Layer, Logger, References } from "effect";
import type { ActionRunProgress } from "../../src/build/index.js";
import { ActionRun, ActionRunResult, NotAPackageError, NotAnActionError } from "../../src/build/index.js";

const Live = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);

const ACTION_YML = `name: test
description: A test action
runs:
  using: node24
  main: dist/main.js
branding:
  icon: zap
  color: blue
`;

const GOOD: Readonly<Record<string, string>> = {
	"package.json": JSON.stringify({ name: "action", version: "1.0.0" }),
	"effected.toml": '[action.entries]\nmain = "src/main.ts"\n',
	"action.yml": ACTION_YML,
	"src/main.ts": 'console.log("main");\n',
};

const withAction = <A, E>(files: Readonly<Record<string, string | null>>, use: (cwd: string) => Effect.Effect<A, E>) =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const cwd = mkdtempSync(join(tmpdir(), "effected-action-run-"));
			for (const [name, source] of Object.entries(files)) {
				if (source === null) continue;
				mkdirSync(dirname(join(cwd, name)), { recursive: true });
				writeFileSync(join(cwd, name), source);
			}
			return cwd;
		}),
		use,
		(cwd) => Effect.sync(() => rmSync(cwd, { recursive: true, force: true })),
	);

const run = (
	cwd: string,
	input: { readonly validate?: boolean; readonly persist?: boolean; readonly check?: boolean } = {},
	onProgress?: (event: ActionRunProgress) => Effect.Effect<void>,
) =>
	ActionRun.run(
		{ validate: input.validate ?? true, persist: input.persist ?? false, check: input.check ?? false },
		{ cwd, ci: false, ...(onProgress !== undefined ? { onProgress } : {}) },
	).pipe(Effect.provide(Live));

// biome-ignore lint/suspicious/noExplicitAny: a raw journal line, asserted on field by field
const journalOf = (cwd: string): ReadonlyArray<any> => {
	const file = join(cwd, ".cache/effected/build.jsonl");
	if (!existsSync(file)) return [];
	return readFileSync(file, "utf8")
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => JSON.parse(line));
};

describe("ActionRun.run progress and journal", () => {
	it.live("forwards the builder's progress and ends with Done", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				const events: Array<ActionRunProgress> = [];
				yield* run(cwd, {}, (event) => Effect.sync(() => void events.push(event)));
				assert.deepStrictEqual(
					events.map((event) => event._tag),
					["Planned", "StepStarted", "StepDone", "Entries", "EntryStarted", "EntryDone", "Done"],
				);
				assert.deepStrictEqual(events.at(-1), { _tag: "Done", verdict: "ok" });
			}),
		),
	);

	it.live("a failing onProgress does not fail the run", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				const answer = yield* run(cwd, {}, () => Effect.die("boom"));
				assert.strictEqual(answer.verdict, "ok");
			}),
		),
	);

	it.live("a build that is not a check appends one action line with the entry sizes", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				const answer = yield* run(cwd);
				const stats = answer.result.build.entries[0]?.stats;
				const lines = journalOf(cwd);
				assert.strictEqual(lines.length, 1);
				assert.strictEqual(lines[0].event, "action");
				assert.strictEqual(lines[0].scope, "action");
				assert.strictEqual(lines[0].data.verdict, "ok");
				assert.deepStrictEqual(lines[0].data.sizes, [{ group: "main", bytes: stats?.size, gzip: stats?.gzip }]);
				assert.isUndefined(answer.previous);
			}),
		),
	);

	it.live("a second build returns the first one's sizes as previous", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				const first = yield* run(cwd);
				const stats = first.result.build.entries[0]?.stats;
				const second = yield* run(cwd);
				assert.deepStrictEqual(second.previous, [{ group: "main", bytes: stats?.size ?? -1, gzip: stats?.gzip ?? -1 }]);
			}),
		),
	);

	it.live("a check appends nothing and still returns previous", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				yield* run(cwd, { persist: true });
				const checked = yield* run(cwd, { persist: true, check: true });
				assert.strictEqual(checked.verdict, "ok");
				assert.strictEqual(journalOf(cwd).length, 1);
				assert.strictEqual(checked.previous?.[0]?.group, "main");
			}),
		),
	);

	/** `effect` with every entry it logs at Warn or above. */
	const warnings = <A, E, R>(effect: Effect.Effect<A, E, R>) => {
		const entries: Array<{
			readonly message: unknown;
			readonly cause: Cause.Cause<unknown>;
			readonly annotations: Readonly<Record<string, unknown>>;
		}> = [];
		const logger = Logger.make<unknown, void>(({ logLevel, message, cause, fiber }) => {
			if (logLevel !== "Warn" && logLevel !== "Error") return;
			entries.push({ message, cause, annotations: { ...fiber.getRef(References.CurrentLogAnnotations) } });
		});
		return effect.pipe(
			Effect.provide(Logger.layer([logger])),
			Effect.map((answer) => ({ answer, entries })),
		);
	};

	/** One warning: a fixed string naming the journal by its place in the workspace, the failure in the cause alone. */
	const assertJournalWarning = (entries: Effect.Success<ReturnType<typeof warnings>>["entries"], reason: string) => {
		assert.lengthOf(entries, 1);
		assert.deepStrictEqual(entries[0]?.message, [
			"The build journal .cache/effected/build.jsonl could not be used, so this build's size change is unknown and it may not be recorded",
		]);
		assert.deepStrictEqual(entries[0]?.annotations, {});
		// Control: the failure is there to read, so its absence from the message is the log call's doing.
		assert.include(Cause.pretty(entries[0]?.cause ?? Cause.empty), reason);
	};

	it.live("a journal that cannot be opened leaves the verdict ok and warns once, the failure in the cause", () =>
		withAction({ ...GOOD, ".cache": "a file, so the journal's directory cannot be made" }, (cwd) =>
			Effect.gen(function* () {
				const { answer, entries } = yield* warnings(run(cwd));
				assert.strictEqual(answer.verdict, "ok");
				assert.isUndefined(answer.previous);
				assertJournalWarning(entries, join(cwd, ".cache"));
			}),
		),
	);

	it.live("a check whose journal is there but cannot be read warns once, the failure in the cause", () =>
		withAction({ ...GOOD, ".cache/effected/build.jsonl/in-the-way": "the journal's path is a directory" }, (cwd) =>
			Effect.gen(function* () {
				const { answer, entries } = yield* warnings(run(cwd, { persist: true, check: true }));
				assert.isUndefined(answer.previous);
				assertJournalWarning(entries, "FileSystem.");
			}),
		),
	);

	it.live("a check in a tree that never built, and a build that journals, warn about nothing", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				assert.deepStrictEqual((yield* warnings(run(cwd, { persist: true, check: true }))).entries, []);
				assert.deepStrictEqual((yield* warnings(run(cwd))).entries, []);
			}),
		),
	);

	it.live("a check in a tree that never built creates no journal, no directory and no previous", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				// Nothing was ever built or persisted here, so the check reports drift and has no earlier size to compare.
				const checked = yield* run(cwd, { persist: true, check: true });
				assert.strictEqual(checked.verdict, "failed");
				assert.isUndefined(checked.previous);
				assert.isFalse(existsSync(join(cwd, ".cache")));
				// The control: the same tree's ordinary build is what creates the journal.
				yield* run(cwd);
				assert.isTrue(existsSync(join(cwd, ".cache/effected/build.jsonl")));
			}),
		),
	);

	it.live("a failed build appends a line with verdict failed, which previous then skips", () =>
		withAction({ ...GOOD, "src/main.ts": 'import "./missing.js";\n' }, (cwd) =>
			Effect.gen(function* () {
				const failed = yield* run(cwd);
				assert.strictEqual(failed.verdict, "failed");
				assert.strictEqual(journalOf(cwd)[0].data.verdict, "failed");
				const again = yield* run(cwd);
				assert.isUndefined(again.previous);
			}),
		),
	);

	it.live("the result names the package and the start time", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				const answer = yield* run(cwd);
				assert.strictEqual(answer.package, "action");
				assert.isFalse(Number.isNaN(Date.parse(answer.at ?? "")));
				assert.isNumber(answer.wallMs);
				assert.strictEqual(journalOf(cwd)[0].data.at, answer.at);
			}),
		),
	);
});

describe("ActionRun.run", () => {
	it.live("answers ok with the whole result", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				const answer = yield* run(cwd);
				assert.instanceOf(answer, ActionRunResult);
				assert.strictEqual(answer.verdict, "ok");
				assert.isTrue(answer.result.build.success);
				assert.strictEqual(answer.result.build.entries[0]?.stats?.outputPath, "dist/main.js");
				assert.isFalse(answer.result.persisted);
				assert.sameMembers(readdirSync(join(cwd, "dist")), ["main.js", "package.json"]);
			}),
		),
	);

	it.live("persists when asked", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				const answer = yield* run(cwd, { persist: true });
				assert.isTrue(answer.result.persisted);
				assert.include(readdirSync(join(cwd, ".github/actions/local/dist")), "main.js");
			}),
		),
	);

	it.live("answers a validation failure as a failed verdict with what it found and no bundle", () =>
		withAction({ ...GOOD, "action.yml": "name: [unclosed\n" }, (cwd) =>
			Effect.gen(function* () {
				const answer = yield* run(cwd);
				assert.strictEqual(answer.verdict, "failed");
				assert.strictEqual(answer.result.validation.errors[0]?.code, "ACTION_YML_SYNTAX_ERROR");
				assert.deepStrictEqual(answer.result.build.entries, []);
				assert.isFalse(answer.result.build.success);
				assert.isFalse(answer.result.persisted);
			}),
		),
	);

	it.live("answers a size failure in strict mode as failed, keeping the build it stopped after", () =>
		withAction({ ...GOOD, "effected.toml": '[action.validation]\nmaxBundleSize = "1b"\nstrict = true\n' }, (cwd) =>
			Effect.gen(function* () {
				const answer = yield* run(cwd);
				assert.strictEqual(answer.verdict, "failed");
				assert.strictEqual(answer.result.validation.warnings[0]?.code, "MAX_BUNDLE_SIZE_EXCEEDED");
				assert.isTrue(answer.result.build.success);
			}),
		),
	);

	it.live("answers an entry that does not load as failed, keeping validation's warnings", () =>
		withAction(
			{
				...GOOD,
				"action.yml": ACTION_YML.replace("branding:\n  icon: zap\n  color: blue\n", ""),
				"src/main.ts": 'throw new TypeError("broken at load");\n',
			},
			(cwd) =>
				Effect.gen(function* () {
					const answer = yield* run(cwd);
					assert.strictEqual(answer.verdict, "failed");
					assert.strictEqual(answer.result.validation.warnings[0]?.code, "ACTION_YML_NO_BRANDING");
					assert.include(answer.result.build.entries[0]?.error ?? "", "broken at load");
				}),
		),
	);

	it.live("uses ci for strict mode", () =>
		withAction({ ...GOOD, "action.yml": null }, (cwd) =>
			Effect.gen(function* () {
				const local = yield* ActionRun.run({ validate: true, persist: false, check: false }, { cwd, ci: false }).pipe(
					Effect.provide(Live),
				);
				assert.strictEqual(local.verdict, "ok");
				const inCi = yield* ActionRun.run({ validate: true, persist: false, check: false }, { cwd, ci: true }).pipe(
					Effect.provide(Live),
				);
				assert.strictEqual(inCi.verdict, "failed");
			}),
		),
	);

	it.live("fails NotAnActionError when no [action] table was written", () =>
		withAction({ ...GOOD, "effected.toml": "[package.build]\nminify = false\n" }, (cwd) =>
			Effect.gen(function* () {
				const error = yield* run(cwd).pipe(Effect.flip);
				assert.instanceOf(error, NotAnActionError);
				assert.include(error.message, cwd);
				assert.notInclude(readdirSync(cwd), "dist");
			}),
		),
	);

	it.live("fails NotAPackageError with no package.json", () =>
		withAction({ ...GOOD, "package.json": null }, (cwd) =>
			Effect.gen(function* () {
				assert.instanceOf(yield* run(cwd).pipe(Effect.flip), NotAPackageError);
			}),
		),
	);

	it.live("fails EffectedConfigError on a removed key, naming it", () =>
		withAction({ ...GOOD, "effected.toml": '[action.build]\nnativeDynamicImports = ["x"]\n' }, (cwd) =>
			Effect.gen(function* () {
				const error = yield* run(cwd).pipe(Effect.flip);
				assert.strictEqual(error._tag, "EffectedConfigError");
				assert.include(error.message, "action.build.nativeDynamicImports");
			}),
		),
	);

	it.live("fails with what the builder could not get past, such as a missing entry when not validating", () =>
		withAction({ ...GOOD, "src/main.ts": null }, (cwd) =>
			Effect.gen(function* () {
				const error = yield* run(cwd, { validate: false }).pipe(Effect.flip);
				assert.strictEqual(error._tag, "BundleFailed");
			}),
		),
	);

	it.live("fails with a runs path the persisted copy cannot resolve", () =>
		withAction({ ...GOOD, "action.yml": ACTION_YML.replace("dist/main.js", "dist/elsewhere.js") }, (cwd) =>
			Effect.gen(function* () {
				const error = yield* run(cwd, { persist: true }).pipe(Effect.flip);
				assert.strictEqual(error._tag, "ActionYmlPathError");
			}),
		),
	);

	it.live("check drift is a failed verdict carrying drift", () =>
		withAction(GOOD, (cwd) =>
			Effect.gen(function* () {
				// Nothing was ever persisted, so every built file differs from the committed build.
				const answer = yield* run(cwd, { check: true, persist: true });
				assert.strictEqual(answer.verdict, "failed");
				assert.isDefined(answer.result.drift);
				assert.isAbove(answer.result.drift?.length ?? 0, 0);
				assert.isTrue(answer.result.build.success);
				assert.isFalse(answer.result.persisted);
			}),
		),
	);

	it.live("check fails CheckUnavailable when persisting is disabled", () =>
		withAction(
			{ ...GOOD, "effected.toml": '[action.entries]\nmain = "src/main.ts"\n[action.persistLocal]\nenabled = false\n' },
			(cwd) =>
				Effect.gen(function* () {
					const error = yield* run(cwd, { check: true, persist: true }).pipe(Effect.flip);
					assert.strictEqual(error._tag, "CheckUnavailable");
				}),
		),
	);

	it.live("dist = false with persist off fails NoOutput", () =>
		Effect.acquireUseRelease(
			Effect.sync(() => {
				const root = mkdtempSync(join(tmpdir(), "effected-action-run-no-output-"));
				const files: Record<string, string> = {
					"package.json": JSON.stringify({ name: "root", private: true }),
					"pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
					"packages/one/package.json": JSON.stringify({ name: "one", version: "1.0.0" }),
					"packages/one/effected.toml":
						'[action.entries]\nmain = "src/main.ts"\n[action.persistLocal]\nbase = "workspace"\ndist = false\n',
					"packages/one/action.yml": ACTION_YML,
					"packages/one/src/main.ts": 'console.log("main");\n',
				};
				for (const [name, source] of Object.entries(files)) {
					mkdirSync(dirname(join(root, name)), { recursive: true });
					writeFileSync(join(root, name), source);
				}
				return root;
			}),
			(root) =>
				Effect.gen(function* () {
					const error = yield* run(join(root, "packages/one"), { persist: false }).pipe(Effect.flip);
					assert.strictEqual(error._tag, "NoOutput");
				}),
			(root) => Effect.sync(() => rmSync(root, { recursive: true, force: true })),
		),
	);

	it.live("workspace base persists at the root", () =>
		Effect.acquireUseRelease(
			Effect.sync(() => {
				const root = mkdtempSync(join(tmpdir(), "effected-action-run-ws-"));
				const files: Record<string, string> = {
					"package.json": JSON.stringify({ name: "root", private: true }),
					"pnpm-workspace.yaml": 'packages:\n  - "packages/*"\n',
				};
				for (const name of ["one", "two"]) {
					files[`packages/${name}/package.json`] = JSON.stringify({ name, version: "1.0.0" });
					files[`packages/${name}/effected.toml`] =
						'[action.entries]\nmain = "src/main.ts"\n[action.persistLocal]\nbase = "workspace"\ndist = false\n';
					files[`packages/${name}/action.yml`] = ACTION_YML;
					files[`packages/${name}/src/main.ts`] = 'console.log("main");\n';
				}
				for (const [name, source] of Object.entries(files)) {
					mkdirSync(dirname(join(root, name)), { recursive: true });
					writeFileSync(join(root, name), source);
				}
				return root;
			}),
			(root) =>
				Effect.gen(function* () {
					for (const name of ["one", "two"]) {
						const answer = yield* run(join(root, "packages", name), { persist: true });
						assert.strictEqual(answer.verdict, "ok");
						assert.isTrue(answer.result.persisted);
						assert.include(readdirSync(join(root, ".github/actions", name, "dist")), "main.js");
					}
				}),
			(root) => Effect.sync(() => rmSync(root, { recursive: true, force: true })),
		),
	);
});
