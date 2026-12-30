// The two workspace journals every package build appends to. The per-package issues.json stays what a reader
// trusts for one package; these are the view a watcher reads, at one guessable path under the workspace root.

import * as Journal from "@effected/jsonl/Journal";
import type * as JournalWatcher from "@effected/jsonl/JournalWatcher";
import * as JsonlEvent from "@effected/jsonl/JsonlEvent";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { BuildIssuesSchema, PlainDiagnosticSchema } from "../report/issues-artifact.js";

/** Each journal's place under the workspace root. */
const BUILD_JOURNAL_PATH = ".cache/effected/build.jsonl";
const ISSUE_JOURNAL_PATH = ".cache/effected/issues.jsonl";

/**
 * The journal at `relative` under `root`, with its directory made first: appending never creates the directory, and
 * the journal itself is created through its own `create`.
 */
const journalPathAt = (
	root: string,
	relative: string,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const file = path.join(root, relative);
		yield* fs.makeDirectory(path.dirname(file), { recursive: true });
		return file;
	});

/**
 * How big one target group's output was, or under an `action` event one entry's bundle.
 *
 * @public
 */
export const GroupSize = Schema.Struct({
	/** The target group's id, or the entry's name. */
	group: Schema.String,
	bytes: Schema.Number,
	gzip: Schema.Number,
});

/** @public */
export type GroupSize = typeof GroupSize.Type;

/**
 * The per-diagnostic journal: one line per error and warning of a build, in that order, scoped by package name.
 * Suppressed diagnostics stay in `issues.json` and are counted on the build's line.
 *
 * @public
 */
export class IssueJournal extends Journal.Service<IssueJournal>()("effected/IssueJournal", {
	events: [
		JsonlEvent.make("issue", {
			data: Schema.Struct({
				package: Schema.String,
				generatedAt: Schema.String,
				...PlainDiagnosticSchema.fields,
			}),
		}),
	],
	config: { path: ISSUE_JOURNAL_PATH },
}) {
	/**
	 * The journal at `<root>/.cache/effected/issues.jsonl`, with its directory and file created.
	 *
	 * @remarks
	 * Every call is a fresh layer, and every build of one an independent journal: bind it to one const.
	 *
	 * @param root - The workspace root.
	 */
	static readonly layerAt = (
		root: string,
	): Layer.Layer<
		IssueJournal,
		PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path | JournalWatcher.JournalWatcher
	> =>
		Layer.effect(
			IssueJournal,
			journalPathAt(root, ISSUE_JOURNAL_PATH).pipe(
				Effect.flatMap((path) => IssueJournal.make({ path })),
				Effect.tap((journal) => journal.create),
			),
		);
}

/**
 * The per-build journal: one line per finished package build or action build, scoped by package name.
 *
 * @public
 */
export class BuildJournal extends Journal.Service<BuildJournal>()("effected/BuildJournal", {
	events: [
		JsonlEvent.make("build", {
			data: Schema.Struct({
				package: Schema.String,
				cwd: Schema.String,
				generatedAt: Schema.String,
				buildOk: Schema.Boolean,
				failure: BuildIssuesSchema.fields.failure,
				errors: Schema.Number,
				warnings: Schema.Number,
				suppressed: Schema.Number,
				issuesPath: Schema.String,
				/** Each target group's output size. Absent on a line written before sizes were recorded. */
				sizes: Schema.optionalKey(Schema.Array(GroupSize)),
			}),
		}),
		JsonlEvent.make("action", {
			data: Schema.Struct({
				package: Schema.String,
				cwd: Schema.String,
				/** When the build started, as an ISO timestamp. */
				at: Schema.String,
				verdict: Schema.Literals(["ok", "failed"]),
				/** Each entry's bundle size, `group` holding the entry's name. */
				sizes: Schema.Array(GroupSize),
			}),
		}),
	],
	config: { path: BUILD_JOURNAL_PATH },
}) {
	/**
	 * The journal at `<root>/.cache/effected/build.jsonl`, with its directory and file created.
	 *
	 * @remarks
	 * Every call is a fresh layer, and every build of one an independent journal: bind it to one const.
	 *
	 * @param root - The workspace root.
	 */
	static readonly layerAt = (
		root: string,
	): Layer.Layer<
		BuildJournal,
		PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path | JournalWatcher.JournalWatcher
	> =>
		Layer.effect(
			BuildJournal,
			journalPathAt(root, BUILD_JOURNAL_PATH).pipe(
				Effect.flatMap((path) => BuildJournal.make({ path })),
				Effect.tap((journal) => journal.create),
			),
		);

	/**
	 * The journal at `<root>/.cache/effected/build.jsonl` as it is, creating neither the file nor its directory: the
	 * layer of a reader that must write nothing.
	 *
	 * @remarks
	 * With no journal there, {@link BuildJournal.previous} answers none, and {@link BuildJournal.record} and
	 * {@link BuildJournal.recordAction} fail `JournalNotFoundError`. Nothing stops an append to a journal that exists: use
	 * {@link BuildJournal.layerAt} to write. Every call is a fresh layer: bind it to one const.
	 *
	 * @param root - The workspace root.
	 */
	static readonly layerReadAt = (
		root: string,
	): Layer.Layer<
		BuildJournal,
		PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path | JournalWatcher.JournalWatcher
	> =>
		Layer.effect(
			BuildJournal,
			Effect.flatMap(Effect.service(Path.Path), (path) =>
				BuildJournal.make({ path: path.join(root, BUILD_JOURNAL_PATH) }),
			),
		);

	/**
	 * Appends one finished build: a line per error and warning, then the build's own line.
	 *
	 * @remarks
	 * The build's line goes last, so a watcher that sees it finds that build's issues already written. Each line's
	 * `scope` is the package name, which is what a read filters on. Parallel builds may record at once: each line is
	 * one `O_APPEND` write.
	 *
	 * @param issues - The build's `issues.json`.
	 * @param cwd - The package directory the artifact sits under.
	 * @param sizes - Each target group's output size, which a later build reads through {@link BuildJournal.previous}.
	 */
	static readonly record: (
		issues: typeof BuildIssuesSchema.Type,
		cwd: string,
		sizes?: ReadonlyArray<GroupSize>,
	) => Effect.Effect<void, Journal.AppendError, BuildJournal | IssueJournal | Path.Path> = Effect.fn(
		"effected.bundler.BuildJournal.record",
	)(function* (issues: typeof BuildIssuesSchema.Type, cwd: string, sizes?: ReadonlyArray<GroupSize>) {
		const path = yield* Path.Path;
		const builds = yield* BuildJournal;
		const journal = yield* IssueJournal;
		const scope = { scope: issues.package };
		for (const diagnostic of [...issues.errors, ...issues.warnings]) {
			yield* journal.append(
				"issue",
				{ package: issues.package, generatedAt: issues.generatedAt, ...diagnostic },
				scope,
			);
		}
		yield* builds.append(
			"build",
			{
				package: issues.package,
				cwd,
				generatedAt: issues.generatedAt,
				buildOk: issues.buildOk,
				...(issues.failure !== undefined ? { failure: issues.failure } : {}),
				errors: issues.errors.length,
				warnings: issues.warnings.length,
				suppressed: issues.suppressed.length,
				issuesPath: path.join(cwd, "dist", issues.target, "issues.json"),
				...(sizes !== undefined ? { sizes } : {}),
			},
			scope,
		);
	}, SpanSeal.seal);

	/**
	 * Appends one finished action build.
	 *
	 * @param input - The package, its directory, when the build started, how it ended and each entry's size.
	 */
	static readonly recordAction: (input: {
		readonly package: string;
		readonly cwd: string;
		readonly at: string;
		readonly verdict: "ok" | "failed";
		readonly sizes: ReadonlyArray<GroupSize>;
	}) => Effect.Effect<void, Journal.AppendError, BuildJournal> = Effect.fn(
		"effected.bundler.BuildJournal.recordAction",
	)(function* (input) {
		const builds = yield* BuildJournal;
		yield* builds.append("action", input, { scope: input.package });
	}, SpanSeal.seal);

	/**
	 * The sizes of the package's last successful build of one kind: the last `build` line with `buildOk` and sizes,
	 * or the last `action` line whose verdict is `ok`.
	 *
	 * @remarks
	 * It never fails. A line that does not decode is skipped, and a journal that is missing or cannot be read answers
	 * none: a size comparison is not worth a build. Over {@link BuildJournal.layerReadAt} the read creates nothing.
	 *
	 * @param packageName - The package the lines are scoped by.
	 * @param kind - Which event to read.
	 */
	static readonly previous: (
		packageName: string,
		kind: "build" | "action",
	) => Effect.Effect<Option.Option<ReadonlyArray<GroupSize>>, never, BuildJournal> = Effect.fn(
		"effected.bundler.BuildJournal.previous",
	)(function* (packageName: string, kind: "build" | "action") {
		const builds = yield* BuildJournal;
		return yield* builds.query({ events: [kind], scopes: [packageName] }).pipe(
			Stream.runFold(
				() => Option.none<ReadonlyArray<GroupSize>>(),
				(last, envelope) => {
					const data = envelope.data;
					if ("verdict" in data) return data.verdict === "ok" ? Option.some(data.sizes) : last;
					return data.buildOk && data.sizes !== undefined ? Option.some(data.sizes) : last;
				},
			),
			Effect.catchCause(() => Effect.succeed(Option.none<ReadonlyArray<GroupSize>>())),
		);
	}, SpanSeal.seal);
}
