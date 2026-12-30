import { assert, describe, it } from "@effect/vitest";
import * as JournalWatcher from "@effected/jsonl/JournalWatcher";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, FileSystem, Layer, Option, PlatformError, Stream } from "effect";
import { BuildJournal, IssueJournal } from "../../src/journal/BuildJournal.js";
import type { BuildIssues, PlainDiagnostic } from "../../src/report/issues-artifact.js";

const ROOT = "/repo";
const BUILD_PATH = `${ROOT}/.cache/effected/build.jsonl`;
const ISSUE_PATH = `${ROOT}/.cache/effected/issues.jsonl`;

/** Watches that arm and never report: these suites only append and query. */
const idleWatcher = Layer.succeed(JournalWatcher.JournalWatcher, { watch: () => Effect.succeed(Stream.never) });

/** A fresh pair of journals over the root; every `Effect.provide` of it builds its own instances. */
const journalsAt = Layer.mergeAll(BuildJournal.layerAt(ROOT), IssueJournal.layerAt(ROOT));

const warning: PlainDiagnostic = { source: "tsdown", level: "warn", text: "a warning", code: "W1" };
const error: PlainDiagnostic = {
	source: "meta",
	level: "error",
	text: "an error",
	file: "src/a.ts",
	line: 3,
	column: 7,
};
const suppressed: PlainDiagnostic = {
	source: "api-extractor",
	level: "warn",
	text: "hidden",
	code: "ae-forgotten-export",
};

const issuesOf = (overrides: Partial<BuildIssues> = {}): BuildIssues => ({
	generatedAt: "2026-11-06T12:00:00.000Z",
	package: "@scope/a",
	target: "prod",
	buildOk: true,
	warnings: [],
	errors: [],
	suppressed: [],
	...overrides,
});

const volume = () => MemoryFileSystem.makeHandle({ [`${ROOT}/package.json`]: "{}" });

const textOf = (fs: { readonly volume: { readonly text: (path: string) => string | undefined } }, path: string) => {
	const text = fs.volume.text(path);
	assert.isDefined(text, `${path} was never created`);
	return text as string;
};

// biome-ignore lint/suspicious/noExplicitAny: a raw journal line, asserted on field by field
const linesOf = (fs: Parameters<typeof textOf>[0], path: string): ReadonlyArray<any> =>
	textOf(fs, path)
		.trimEnd()
		.split("\n")
		.map((line) => JSON.parse(line));

describe("BuildJournal.record", () => {
	it.effect("creates each journal and its missing parents, and writes one build line and one line per issue", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			assert.strictEqual(fs.volume.bytes(BUILD_PATH), undefined);
			assert.strictEqual(fs.volume.bytes(ISSUE_PATH), undefined);

			const issues = issuesOf({
				buildOk: false,
				failure: { name: "Error", message: "boom" },
				warnings: [warning, warning],
				errors: [error],
				suppressed: [suppressed],
			});
			yield* BuildJournal.record(issues, "/repo/packages/a").pipe(
				Effect.provide(journalsAt),
				Effect.provide(idleWatcher),
				Effect.provide(fs.layer),
			);

			const buildLines = linesOf(fs, BUILD_PATH);
			assert.strictEqual(buildLines.length, 1);
			assert.strictEqual(buildLines[0].event, "build");
			assert.strictEqual(buildLines[0].scope, "@scope/a");
			assert.deepStrictEqual(buildLines[0].data, {
				package: "@scope/a",
				cwd: "/repo/packages/a",
				generatedAt: "2026-11-06T12:00:00.000Z",
				buildOk: false,
				failure: { name: "Error", message: "boom" },
				errors: 1,
				warnings: 2,
				suppressed: 1,
				issuesPath: "/repo/packages/a/dist/prod/issues.json",
			});

			const issueLines = linesOf(fs, ISSUE_PATH);
			assert.strictEqual(issueLines.length, 3);
			assert.deepStrictEqual(
				issueLines.map((line) => [line.event, line.scope, line.data.level]),
				[
					["issue", "@scope/a", "error"],
					["issue", "@scope/a", "warn"],
					["issue", "@scope/a", "warn"],
				],
			);
			assert.deepStrictEqual(issueLines[0].data, {
				package: "@scope/a",
				generatedAt: "2026-11-06T12:00:00.000Z",
				source: "meta",
				level: "error",
				text: "an error",
				file: "src/a.ts",
				line: 3,
				column: 7,
			});
		}),
	);

	it.effect("a clean build leaves an envelope with no failure key and an empty issue journal", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			yield* BuildJournal.record(issuesOf({ suppressed: [suppressed] }), "/repo/packages/a").pipe(
				Effect.provide(journalsAt),
				Effect.provide(idleWatcher),
				Effect.provide(fs.layer),
			);

			const [line] = linesOf(fs, BUILD_PATH);
			assert.strictEqual(line.data.buildOk, true);
			assert.isFalse("failure" in line.data);
			assert.strictEqual(line.data.suppressed, 1);
			// The file exists, so a reader can tell "no issues" from "never recorded".
			assert.strictEqual(textOf(fs, ISSUE_PATH), "");
		}),
	);

	it.effect("two concurrent records through independent journal instances both land, and query by package", () =>
		Effect.gen(function* () {
			// memfs completes without suspending, so hand over at every open: one writer alone would run to its end.
			const fs = yield* MemoryFileSystem.makeHandle(
				{},
				{ faults: (base) => ({ open: (path, options) => Effect.andThen(Effect.yieldNow, base.open(path, options)) }) },
			);
			const a = issuesOf({ package: "@scope/a", warnings: Array.from({ length: 5 }, () => warning) });
			const b = issuesOf({ package: "@scope/b", errors: Array.from({ length: 5 }, () => error) });
			const recordIn = (issues: BuildIssues, cwd: string) =>
				BuildJournal.record(issues, cwd).pipe(Effect.provide(journalsAt), Effect.provide(fs.layer));

			yield* Effect.all([recordIn(a, "/repo/packages/a"), recordIn(b, "/repo/packages/b")], {
				concurrency: "unbounded",
				discard: true,
			});

			const pick = <A extends { readonly data: { readonly package: string } }>(stream: Stream.Stream<A, unknown>) =>
				stream.pipe(
					Stream.runCollect,
					Effect.map((envelopes) => Array.from(envelopes, (envelope) => envelope.data.package)),
				);
			const reader = Effect.gen(function* () {
				const builds = yield* BuildJournal;
				const issues = yield* IssueJournal;
				return {
					buildsA: yield* pick(builds.query({ scopes: ["@scope/a"] })),
					buildsB: yield* pick(builds.query({ scopes: ["@scope/b"] })),
					issuesA: yield* pick(issues.query({ scopes: ["@scope/a"] })),
					issuesB: yield* pick(issues.query({ scopes: ["@scope/b"] })),
				};
			}).pipe(Effect.provide(journalsAt), Effect.provide(fs.layer));
			const seen = yield* reader;

			assert.deepStrictEqual(seen.buildsA, ["@scope/a"]);
			assert.deepStrictEqual(seen.buildsB, ["@scope/b"]);
			assert.deepStrictEqual(
				seen.issuesA,
				Array.from({ length: 5 }, () => "@scope/a"),
			);
			assert.deepStrictEqual(
				seen.issuesB,
				Array.from({ length: 5 }, () => "@scope/b"),
			);
			// The positive control: the two writers really overlapped in the one file, so this is not two sequential runs.
			const order = linesOf(fs, ISSUE_PATH).map((line) => line.scope as string);
			assert.isFalse(order.join() === [...order].sort().join() || order.join() === [...order].sort().reverse().join());
		}).pipe(Effect.provide(idleWatcher)),
	);
});

describe("BuildJournal sizes and action builds", () => {
	const sizes = [{ group: "npm", bytes: 84_200, gzip: 24_500 }];
	const provideAll =
		(fs: { readonly layer: Layer.Layer<never> | Layer.Layer<any> }) =>
		<A, E>(effect: Effect.Effect<A, E, BuildJournal | IssueJournal | any>) =>
			effect.pipe(Effect.provide(journalsAt), Effect.provide(idleWatcher), Effect.provide(fs.layer)) as Effect.Effect<
				A,
				unknown
			>;

	it.effect("record writes sizes on the build line when given them", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			yield* provideAll(fs)(BuildJournal.record(issuesOf(), "/repo/packages/a", sizes));
			assert.deepStrictEqual(linesOf(fs, BUILD_PATH)[0].data.sizes, sizes);
		}),
	);

	it.effect("record leaves sizes off the build line when given none", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			yield* provideAll(fs)(BuildJournal.record(issuesOf(), "/repo/packages/a"));
			assert.isFalse("sizes" in linesOf(fs, BUILD_PATH)[0].data);
		}),
	);

	it.effect("a build line written before sizes existed decodes, and previous returns none for it", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const previous = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.record(issuesOf(), "/repo/packages/a");
					return yield* BuildJournal.previous("@scope/a", "build");
				}),
			);
			assert.isTrue(Option.isNone(previous));
		}),
	);

	it.effect("previous skips a failed build and returns the last successful one's sizes", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const previous = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.record(issuesOf(), "/repo/packages/a", [{ group: "npm", bytes: 1, gzip: 1 }]);
					yield* BuildJournal.record(issuesOf(), "/repo/packages/a", sizes);
					yield* BuildJournal.record(issuesOf({ buildOk: false }), "/repo/packages/a", [
						{ group: "npm", bytes: 9, gzip: 9 },
					]);
					return yield* BuildJournal.previous("@scope/a", "build");
				}),
			);
			assert.deepStrictEqual(Option.getOrUndefined(previous), sizes);
		}),
	);

	it.effect("previous reads only the named package", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const previous = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.record(issuesOf({ package: "@scope/b" }), "/repo/packages/b", sizes);
					return yield* BuildJournal.previous("@scope/a", "build");
				}),
			);
			assert.isTrue(Option.isNone(previous));
		}),
	);

	it.effect("previous skips the lines of a damaged journal and returns the last successful build around them", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const later = [{ group: "npm", bytes: 90_000, gzip: 25_000 }];
			// Unparseable JSON, JSON that is no envelope, an event the registry lacks, and a build line whose data is wrong.
			const damage = [
				'{"not":"an envelope"',
				'{"not":"an envelope"}',
				'{"at":"2026-11-06T12:00:00.000Z","event":"other","scope":"@scope/a","data":{}}',
				'{"at":"2026-11-06T12:00:00.000Z","event":"build","scope":"@scope/a","data":{"buildOk":true,"sizes":"big"}}',
			]
				.map((line) => `${line}\n`)
				.join("");
			const [damaged, after] = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.record(issuesOf(), "/repo/packages/a", sizes);
					const files = yield* FileSystem.FileSystem;
					yield* files.writeFileString(BUILD_PATH, `${textOf(fs, BUILD_PATH)}${damage}`);
					const damaged = yield* BuildJournal.previous("@scope/a", "build");
					// The damage is a hole, not an end: a line appended after it is still read.
					yield* BuildJournal.record(issuesOf(), "/repo/packages/a", later);
					return [damaged, yield* BuildJournal.previous("@scope/a", "build")] as const;
				}),
			);
			assert.deepStrictEqual(Option.getOrUndefined(damaged), sizes);
			assert.deepStrictEqual(Option.getOrUndefined(after), later);
		}),
	);

	it.effect("previous over a journal holding nothing but damage returns none", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const previous = yield* provideAll(fs)(
				Effect.gen(function* () {
					const files = yield* FileSystem.FileSystem;
					yield* files.writeFileString(BUILD_PATH, '{"not":"an envelope"\nnot json at all\n');
					return yield* BuildJournal.previous("@scope/a", "build");
				}),
			);
			assert.isTrue(Option.isNone(previous));
		}),
	);

	it.effect("previous over a journal that cannot be read returns none", () =>
		Effect.gen(function* () {
			let denied = false;
			const fs = yield* MemoryFileSystem.makeHandle(
				{ [`${ROOT}/package.json`]: "{}" },
				{
					faults: {
						open: (path) =>
							denied && path === BUILD_PATH
								? Effect.fail(
										PlatformError.systemError({
											_tag: "PermissionDenied",
											module: "FileSystem",
											method: "open",
											pathOrDescriptor: path,
										}),
									)
								: undefined,
					},
				},
			);
			const [readable, unreadable] = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.record(issuesOf(), "/repo/packages/a", sizes);
					// The control: the same journal answers its sizes until the read is refused.
					const readable = yield* BuildJournal.previous("@scope/a", "build");
					denied = true;
					return [readable, yield* BuildJournal.previous("@scope/a", "build")] as const;
				}),
			);
			assert.deepStrictEqual(Option.getOrUndefined(readable), sizes);
			assert.isTrue(Option.isNone(unreadable));
		}),
	);

	it.effect("recordAction round-trips, and previous reads it as an action", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const entries = [
				{ group: "main", bytes: 412_000, gzip: 98_100 },
				{ group: "post", bytes: 88_300, gzip: 21_000 },
			];
			const previous = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.recordAction({
						package: "@scope/a",
						cwd: "/repo/packages/a",
						at: "2026-12-03T14:02:11.000Z",
						verdict: "ok",
						sizes: entries,
					});
					return yield* BuildJournal.previous("@scope/a", "action");
				}),
			);
			assert.deepStrictEqual(Option.getOrUndefined(previous), entries);
			const line = linesOf(fs, BUILD_PATH)[0];
			assert.strictEqual(line.event, "action");
			assert.strictEqual(line.scope, "@scope/a");
		}),
	);

	it.effect("previous for an action skips a failed action build", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const previous = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.recordAction({
						package: "@scope/a",
						cwd: "/repo/packages/a",
						at: "2026-12-03T14:02:11.000Z",
						verdict: "failed",
						sizes: [],
					});
					return yield* BuildJournal.previous("@scope/a", "action");
				}),
			);
			assert.isTrue(Option.isNone(previous));
		}),
	);

	it.effect("previous for a build ignores action lines, and the reverse", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const [build, action] = yield* provideAll(fs)(
				Effect.gen(function* () {
					yield* BuildJournal.record(issuesOf(), "/repo/packages/a", sizes);
					const action = yield* BuildJournal.previous("@scope/a", "action");
					yield* BuildJournal.recordAction({
						package: "@scope/a",
						cwd: "/repo/packages/a",
						at: "2026-12-03T14:02:11.000Z",
						verdict: "ok",
						sizes: [{ group: "main", bytes: 5, gzip: 2 }],
					});
					return [yield* BuildJournal.previous("@scope/a", "build"), action] as const;
				}),
			);
			assert.deepStrictEqual(Option.getOrUndefined(build), sizes);
			assert.isTrue(Option.isNone(action));
		}),
	);
});

describe("BuildJournal.layerReadAt", () => {
	const sizes = [{ group: "npm", bytes: 84_200, gzip: 24_500 }];
	const readAt = BuildJournal.layerReadAt(ROOT);

	it.effect("with no journal, previous answers none and neither the file nor its directory is created", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const before = fs.volume.paths();
			const previous = yield* BuildJournal.previous("@scope/a", "build").pipe(
				Effect.provide(readAt),
				Effect.provide(idleWatcher),
				Effect.provide(fs.layer),
			);
			assert.isTrue(Option.isNone(previous));
			assert.deepStrictEqual(fs.volume.paths(), before);
			assert.isFalse(fs.volume.has(`${ROOT}/.cache`));
		}),
	);

	it.effect("the control: layerAt over the same tree creates the directory and the file", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			yield* BuildJournal.previous("@scope/a", "build").pipe(
				Effect.provide(BuildJournal.layerAt(ROOT)),
				Effect.provide(idleWatcher),
				Effect.provide(fs.layer),
			);
			assert.isTrue(fs.volume.has(`${ROOT}/.cache/effected`));
			assert.strictEqual(fs.volume.text(BUILD_PATH), "");
		}),
	);

	it.effect("with no journal, an append fails JournalNotFoundError and still creates nothing", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			const error = yield* BuildJournal.recordAction({
				package: "@scope/a",
				cwd: "/repo/packages/a",
				at: "2026-12-03T14:02:11.000Z",
				verdict: "ok",
				sizes,
			}).pipe(Effect.flip, Effect.provide(readAt), Effect.provide(idleWatcher), Effect.provide(fs.layer));
			assert.strictEqual(error._tag, "JournalNotFoundError");
			assert.isFalse(fs.volume.has(`${ROOT}/.cache`));
		}),
	);

	it.effect("reads the sizes a writer recorded, and leaves the journal's bytes as they were", () =>
		Effect.gen(function* () {
			const fs = yield* volume();
			yield* BuildJournal.record(issuesOf(), "/repo/packages/a", sizes).pipe(
				Effect.provide(journalsAt),
				Effect.provide(idleWatcher),
				Effect.provide(fs.layer),
			);
			const written = textOf(fs, BUILD_PATH);
			const previous = yield* BuildJournal.previous("@scope/a", "build").pipe(
				Effect.provide(readAt),
				Effect.provide(idleWatcher),
				Effect.provide(fs.layer),
			);
			assert.deepStrictEqual(Option.getOrUndefined(previous), sizes);
			assert.strictEqual(textOf(fs, BUILD_PATH), written);
		}),
	);
});
