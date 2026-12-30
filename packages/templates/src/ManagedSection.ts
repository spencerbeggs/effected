/**
 * The `FileSystem`-backed service that reads, checks, syncs and removes managed
 * sections in files, its layers and its test double.
 *
 * @packageDocumentation
 */

import * as AtomicFile from "@effected/files/AtomicFile";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import { Attr } from "./internal/telemetry.js";
import type { Id, Section } from "./Section.js";
import type { SectionDialect, SectionRenderError } from "./SectionDialect.js";
import { defaultDialect } from "./SectionDialect.js";
import type { SectionDocument, SectionParseError } from "./SectionDocument.js";
import { makeParseErrorAt, parseResult } from "./SectionDocument.js";
import type { CheckOutcome, SyncOutcome } from "./SectionOutcome.js";

/**
 * Raised when the file behind a managed-section operation could not be read or
 * written.
 *
 * @remarks
 * The underlying failure is preserved structurally in `cause` rather than
 * stringified: `@effected/files`' `AtomicFileReadError` for a read and
 * `AtomicFileWriteError` for a write, whose own `operation` names the step
 * inside it (`"decode"`, `"open"`, `"rename"`, `"confine"`, …) and whose own
 * `cause` is the `PlatformError`. `operation` here is what a bare platform
 * error cannot tell a caller: these operations are read-modify-write, so "it
 * failed" is ambiguous about whether the document was even seen.
 *
 * A **missing** file is not an error — it reads as a document with no
 * sections, and a sync creates it.
 *
 * A file that is not valid UTF-8 fails the read (`operation: "read"`), its
 * `cause` an `AtomicFileReadError` with `operation: "decode"` over a
 * `PlatformError` whose reason is tagged `InvalidData`, and nothing is
 * written. Decoding is strict so that every byte outside a managed span
 * survives a sync: a lenient decode would turn invalid bytes into `U+FFFD`
 * and the rewrite would put that on disk in their place. A leading UTF-8 byte
 * order mark is kept. A UTF-16 file is not valid UTF-8 and fails the same way.
 *
 * @public
 */
export class SectionFileError extends Schema.TaggedError<SectionFileError>()("SectionFileError", {
	/** The file the operation was against. */
	path: Schema.String,
	/** Which half of the read-modify-write failed. */
	operation: Schema.Literals(["read", "write"]),
	/** The underlying failure, preserved structurally: an `AtomicFileReadError` or `AtomicFileWriteError`. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to ${this.operation} managed sections in "${this.path}"`;
	}
}

/**
 * The {@link ManagedSection.ManagedSection} service shape.
 *
 * @remarks
 * Exported so a consumer can type a function against the shape without naming
 * the service class, and so the surface is a reviewable declaration rather
 * than whatever the implementation happened to return.
 *
 * Every member is **data-first**: the path comes first and nothing is dual,
 * so a member can be stubbed with a one-line override in
 * {@link layerTest}.
 *
 * @public
 */
export interface Shape {
	/** The section with this identity, if the file has one. */
	readonly read: (path: string, id: Id) => Effect.Effect<Option.Option<Section>, SectionParseError | SectionFileError>;

	/** Every managed section in the file, in document order. */
	readonly readAll: (path: string) => Effect.Effect<ReadonlyArray<Section>, SectionParseError | SectionFileError>;

	/** Whether the file carries a section with this identity. */
	readonly isManaged: (path: string, id: Id) => Effect.Effect<boolean, SectionParseError | SectionFileError>;

	/** Make one section say what it should, writing only if that changes the file. */
	readonly sync: (
		path: string,
		section: Section,
	) => Effect.Effect<SyncOutcome, SectionParseError | SectionRenderError | SectionFileError>;

	/**
	 * Make a whole set of sections say what they should, in declared order.
	 *
	 * @remarks
	 * The declared order is written into the file — see
	 * {@link SectionDocument.SectionDocument.reconcileResult}. Writes only if the text changes.
	 */
	readonly syncAll: (
		path: string,
		sections: ReadonlyArray<Section>,
	) => Effect.Effect<ReadonlyArray<SyncOutcome>, SectionParseError | SectionRenderError | SectionFileError>;

	/** Compare one section against the file, changing nothing. */
	readonly check: (path: string, section: Section) => Effect.Effect<CheckOutcome, SectionParseError | SectionFileError>;

	/** Compare a set of sections against the file from a single read. */
	readonly checkAll: (
		path: string,
		sections: ReadonlyArray<Section>,
	) => Effect.Effect<ReadonlyArray<CheckOutcome>, SectionParseError | SectionFileError>;

	/** Remove a section. `false` when it was not there. */
	readonly remove: (path: string, id: Id) => Effect.Effect<boolean, SectionParseError | SectionFileError>;
}

/**
 * How a `ManagedSection` layer reads and writes markers.
 *
 * @public
 */
export interface Options {
	/** Defaults to `SectionDialect.defaultDialect`. */
	readonly dialect?: SectionDialect;
	/**
	 * What a symbolic link at the synced file means, as on `AtomicFile.write`.
	 * Defaults to `"follow"`.
	 *
	 * @remarks
	 * `"follow"` writes the file behind the link and keeps the link;
	 * `"replace"` replaces the link itself with a regular file and never touches
	 * what it pointed to: choose it when the file may live in a checkout nobody
	 * has reviewed.
	 */
	readonly links?: "follow" | "replace";
	/**
	 * A directory every synced file must stay inside, as
	 * `AtomicFile.WriteOptions.confineTo` on `AtomicFile.write`. Unset, writes are
	 * not confined.
	 *
	 * @remarks
	 * A symbolic link at the file, or at any directory between the root and
	 * the file, refuses the write with the `AtomicFileWriteError`
	 * `AtomicFile.write` fails with (`operation: "confine"`, its own `cause` a
	 * `PermissionDenied` `PlatformError`), carried as the write
	 * {@link SectionFileError}'s `cause`. Under `confineTo`, an unset `links`
	 * refuses a link at the file, `"replace"` replaces it, and `"follow"` is a
	 * defect. The read before the write is not confined: a sync of a linked
	 * file reads it, then refuses to write it. `AtomicFile.checkConfined`
	 * answers the same check ahead of the sync.
	 */
	readonly confineTo?: string;
}

const notFound = (error: PlatformError.PlatformError): boolean => error.reason._tag === "NotFound";

const make = (options: Options = {}): Effect.Effect<Shape, never, FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const dialect = options.dialect ?? defaultDialect;

		/**
		 * Read and parse, degrading a missing file to an empty document.
		 *
		 * One read, not an `exists` probe followed by a read: two syscalls with a
		 * race between them, where the file can appear or vanish in the gap.
		 *
		 * `AtomicFile.readText`, not `readFileString`: it keeps a leading BOM in
		 * the text, so the mark survives in the leading span like any other byte,
		 * and it decodes strictly, so invalid UTF-8 fails the read instead of
		 * becoming `U+FFFD` that the write would put on disk in place of the
		 * original bytes. `readFileString` strips the mark and substitutes.
		 */
		const load = (file: string): Effect.Effect<SectionDocument, SectionParseError | SectionFileError> =>
			AtomicFile.readText(file).pipe(
				Effect.provideService(FileSystem.FileSystem, fs),
				Effect.provideService(Path.Path, path),
				Effect.map((read) => read.text),
				Effect.catchTag("AtomicFileReadError", (error) =>
					notFound(error.cause)
						? Effect.succeed("")
						: Effect.fail(new SectionFileError({ path: file, operation: "read", cause: error })),
				),
				Effect.flatMap((text) =>
					Effect.fromResult(parseResult(text, dialect)).pipe(Effect.mapError((error) => makeParseErrorAt(file, error))),
				),
			);

		const store = (file: string, text: string): Effect.Effect<void, SectionFileError> =>
			AtomicFile.write(file, text, {
				...(options.links !== undefined && { links: options.links }),
				...(options.confineTo !== undefined && { confineTo: options.confineTo }),
			}).pipe(
				Effect.provideService(FileSystem.FileSystem, fs),
				Effect.provideService(Path.Path, path),
				Effect.catchTag("AtomicFileWriteError", (error) =>
					Effect.fail(new SectionFileError({ path: file, operation: "write", cause: error })),
				),
			);

		const syncAll: Shape["syncAll"] = Effect.fn("effected.templates.ManagedSection.syncAll")(function* (
			path: string,
			sections: ReadonlyArray<Section>,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.sectionCount]: sections.length });
			const document = yield* load(path);
			const reconciled = yield* Effect.fromResult(document.reconcileResult(sections));
			// Writing an identical file churns mtimes and makes every sync look
			// like a change to anything watching.
			if (reconciled.changed) {
				yield* store(path, reconciled.text);
			}
			return reconciled.outcomes;
		}, SpanSeal.seal);

		return {
			read: Effect.fn("effected.templates.ManagedSection.read")(function* (path: string, id: Id) {
				yield* Effect.annotateCurrentSpan({ [Attr.sectionKey]: id.key });
				return (yield* load(path)).read(id);
			}, SpanSeal.seal),

			readAll: Effect.fn("effected.templates.ManagedSection.readAll")(function* (path: string) {
				return (yield* load(path)).sections.map((placed) => placed.section);
			}, SpanSeal.seal),

			isManaged: Effect.fn("effected.templates.ManagedSection.isManaged")(function* (path: string, id: Id) {
				yield* Effect.annotateCurrentSpan({ [Attr.sectionKey]: id.key });
				return (yield* load(path)).has(id);
			}, SpanSeal.seal),

			// `sync` IS `syncAll` with one element: with a single declared section
			// there is nothing to reorder, so the two agree exactly. A second
			// implementation would be a second ordering rule waiting to drift.
			sync: Effect.fn("effected.templates.ManagedSection.sync")(function* (path: string, section: Section) {
				yield* Effect.annotateCurrentSpan({ [Attr.sectionKey]: section.key });
				const outcomes = yield* syncAll(path, [section]);
				// syncAll returns one outcome per declared section.
				return outcomes[0] as SyncOutcome;
			}, SpanSeal.seal),

			syncAll,

			check: Effect.fn("effected.templates.ManagedSection.check")(function* (path: string, section: Section) {
				yield* Effect.annotateCurrentSpan({ [Attr.sectionKey]: section.key });
				return (yield* load(path)).check(section);
			}, SpanSeal.seal),

			checkAll: Effect.fn("effected.templates.ManagedSection.checkAll")(function* (
				path: string,
				sections: ReadonlyArray<Section>,
			) {
				yield* Effect.annotateCurrentSpan({ [Attr.sectionCount]: sections.length });
				const document = yield* load(path);
				return sections.map((section) => document.check(section));
			}, SpanSeal.seal),

			remove: Effect.fn("effected.templates.ManagedSection.remove")(function* (path: string, id: Id) {
				yield* Effect.annotateCurrentSpan({ [Attr.sectionKey]: id.key });
				const document = yield* load(path);
				const next = document.remove(id);
				if (next._tag === "None") {
					return false;
				}
				yield* store(path, next.value);
				return true;
			}, SpanSeal.seal),
		} satisfies Shape;
	});

/**
 * An unstubbed `makeTest` member: dies when its effect runs, never when it is
 * called, so building the effect outside a generator cannot throw.
 */
const unstubbed = (member: string) => (): Effect.Effect<never> =>
	Effect.die(
		new Error(`ManagedSection.makeTest: ${member}() was called but not stubbed — pass a \`${member}\` override.`),
	);

/**
 * Managed sections in files: read, compare, sync and remove delimited blocks
 * whose surrounding content belongs to the user.
 *
 * @remarks
 * A thin shell over {@link SectionDocument.SectionDocument}: every member reads the file, runs
 * the pure core, and writes back only when the text actually changed. All the
 * interesting behavior — and all the interesting tests — live in the pure core.
 *
 * `FileSystem` and `Path` are required in `R` and discharged by the consumer's
 * platform layer at the edge. A sync replaces the file through a temp file
 * beside it and a rename, so a crash leaves the old text or the new text and
 * never a truncated file.
 *
 * @example
 * ```ts
 * import { CommentStyle, ManagedSection, Section } from "@effected/templates";
 * import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
 * import * as NodePath from "@effect/platform-node/NodePath";
 * import { Effect, Layer } from "effect";
 *
 * const Base = Section.Id.make({ key: "base", commentStyle: CommentStyle.hash });
 * const Tool = Section.Id.make({ key: "tool", commentStyle: CommentStyle.hash });
 *
 * const program = Effect.gen(function* () {
 *   const sections = yield* ManagedSection.ManagedSection;
 *   // Declared order is written into the file, so `base` precedes `tool`.
 *   return yield* sections.syncAll(".husky/pre-commit", [
 *     Base.section("preamble"),
 *     Tool.section("run-the-tool"),
 *   ]);
 * });
 *
 * // `FileSystem` and `Path` come from a platform layer at the edge.
 * const live = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer);
 * Effect.runPromise(program.pipe(Effect.provide(ManagedSection.layer), Effect.provide(live)));
 * ```
 *
 * @public
 */
export class ManagedSection extends Context.Service<ManagedSection, Shape>()("@effected/templates/ManagedSection") {}

/**
 * The default layer, reading and writing `SectionDialect.defaultDialect`
 * markers.
 *
 * @remarks
 * A bound `const`, not a function, so it memoizes by reference.
 *
 * @public
 */
export const layer: Layer.Layer<ManagedSection, never, FileSystem.FileSystem | Path.Path> = Layer.effect(
	ManagedSection,
	make(),
);

/**
 * A layer with a custom marker dialect.
 *
 * @remarks
 * A parameterized layer factory mints a **fresh reference per call**, and
 * layers memoize by reference — bind the result to a `const` and reuse it
 * rather than calling `layerWith(...)` at each composition site.
 *
 * @public
 */
export const layerWith = (options: Options): Layer.Layer<ManagedSection, never, FileSystem.FileSystem | Path.Path> =>
	Layer.effect(ManagedSection, make(options));

/**
 * A test double. Members a suite does not stub **die when run** (calling
 * one only builds the effect), rather than returning a plausible-looking
 * answer that makes a wrong test pass.
 *
 * @public
 */
export const makeTest = (overrides: Partial<Shape> = {}): Shape => ({
	read: unstubbed("read"),
	readAll: unstubbed("readAll"),
	isManaged: unstubbed("isManaged"),
	sync: unstubbed("sync"),
	syncAll: unstubbed("syncAll"),
	check: unstubbed("check"),
	checkAll: unstubbed("checkAll"),
	remove: unstubbed("remove"),
	...overrides,
});

/**
 * The test layer: {@link makeTest} behind `Layer.succeed`, so a suite provides
 * only the members it exercises.
 *
 * @remarks
 * A parameterized layer factory mints a fresh reference per call — bind it
 * to a `const` rather than calling it at each composition site.
 *
 * @public
 */
export const layerTest = (overrides: Partial<Shape> = {}): Layer.Layer<ManagedSection> =>
	Layer.succeed(ManagedSection, makeTest(overrides));
