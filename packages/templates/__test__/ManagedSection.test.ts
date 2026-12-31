import { assert, describe, it } from "@effect/vitest";
import * as AtomicFile from "@effected/files/AtomicFile";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Exit, Layer, Option, Path, PlatformError } from "effect";
import * as ManagedSection from "../src/ManagedSection.js";
import { block, id, lines, memoryFs, section } from "./fixtures.js";

const HOOK = ".husky/pre-commit";

/** Run a program against a fresh in-memory filesystem. */
const withFs = <A, E>(
	fs: ReturnType<typeof memoryFs>,
	program: Effect.Effect<A, E, ManagedSection.ManagedSection>,
): Effect.Effect<A, E> =>
	program.pipe(Effect.provide(ManagedSection.layer), Effect.provide(Layer.mergeAll(fs.layer, Path.layer)));

describe("ManagedSection", () => {
	describe("atomic writes", () => {
		const renameDenied = (from: string) =>
			Effect.fail(
				PlatformError.systemError({
					_tag: "PermissionDenied",
					module: "FileSystem",
					method: "rename",
					pathOrDescriptor: from,
				}),
			);

		it.effect("a failed rename keeps the previous file and removes the temp", () => {
			const original = lines("#!/bin/sh", "echo before", "");
			const handle = MemoryFileSystem.makeSync({ [HOOK]: original }, { faults: { rename: renameDenied } });
			return Effect.gen(function* () {
				const service = yield* ManagedSection.ManagedSection;
				const error = yield* Effect.flip(service.sync(HOOK, section("example-tool", "echo hi")));
				assert.strictEqual(error._tag, "SectionFileError");
				assert.strictEqual(handle.volume.text(HOOK), original);
				assert.deepStrictEqual(handle.volume.paths(), [`/${HOOK}`]);
			}).pipe(Effect.provide(ManagedSection.layer), Effect.provide(Layer.mergeAll(handle.layer, Path.layer)));
		});

		it.effect("a failed sync keeps the user's text outside the section", () => {
			const original = lines("#!/bin/sh", "echo user-line", block("example-tool", "echo old"), "echo after", "");
			const handle = MemoryFileSystem.makeSync({ [HOOK]: original }, { faults: { rename: renameDenied } });
			return Effect.gen(function* () {
				const service = yield* ManagedSection.ManagedSection;
				const error = yield* Effect.flip(service.sync(HOOK, section("example-tool", "echo new")));
				assert.strictEqual(error._tag, "SectionFileError");
				const kept = handle.volume.text(HOOK) ?? "";
				assert.include(kept, "echo user-line");
				assert.include(kept, "echo after");
				assert.include(kept, "echo old");
				assert.notInclude(kept, "echo new");
			}).pipe(Effect.provide(ManagedSection.layer), Effect.provide(Layer.mergeAll(handle.layer, Path.layer)));
		});
	});

	describe("read", () => {
		it.effect("reads a section from a file", () => {
			const fs = memoryFs({ [HOOK]: lines("#!/bin/sh", block("example-tool", "echo hi"), "") });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const found = yield* service.read(HOOK, id("example-tool"));
					assert.isTrue(Option.isSome(found));
					assert.strictEqual(Option.getOrThrow(found).content, "echo hi");
				}),
			);
		});

		it.effect("treats a missing file as a document with no sections", () => {
			const fs = memoryFs();
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					assert.isTrue(Option.isNone(yield* service.read(HOOK, id("example-tool"))));
					assert.isFalse(yield* service.isManaged(HOOK, id("example-tool")));
				}),
			);
		});

		it.effect("reads every managed section in the file", () => {
			const fs = memoryFs({ [HOOK]: lines(block("a", "1"), block("b", "2"), "") });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const all = yield* service.readAll(HOOK);
					assert.deepStrictEqual(
						all.map((s) => s.key),
						["a", "b"],
					);
				}),
			);
		});
	});

	describe("sync", () => {
		it.effect("creates the file when it does not exist", () => {
			// The hook's PARENT must exist: this package never creates a directory,
			// and a real filesystem refuses a write into a missing one. The file
			// itself is what this test creates.
			const fs = memoryFs({ ".husky": MemoryFileSystem.directory() });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const outcome = yield* service.sync(HOOK, section("example-tool", "echo hi"));
					assert.strictEqual(outcome._tag, "Created");
					assert.strictEqual(fs.text(HOOK), `${block("example-tool", "echo hi")}\n`);
				}),
			);
		});

		it.effect("updates an existing section and leaves user content alone", () => {
			const fs = memoryFs({ [HOOK]: lines("#!/bin/sh", block("example-tool", "old"), "tail", "") });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const outcome = yield* service.sync(HOOK, section("example-tool", "new"));
					assert.strictEqual(outcome._tag, "Updated");
					assert.strictEqual(fs.text(HOOK), lines("#!/bin/sh", block("example-tool", "new"), "tail", ""));
				}),
			);
		});

		it.effect("keeps a leading BOM: the rewrite differs from the original only inside the span", () => {
			const encode = (text: string) => new TextEncoder().encode(text);
			const fs = memoryFs({
				[HOOK]: new Uint8Array([0xef, 0xbb, 0xbf, ...encode(lines("#!/bin/sh", block("example-tool", "old"), ""))]),
			});
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					assert.strictEqual((yield* service.sync(HOOK, section("example-tool", "new")))._tag, "Updated");
					assert.deepStrictEqual(
						fs.volume.bytes(HOOK),
						new Uint8Array([0xef, 0xbb, 0xbf, ...encode(lines("#!/bin/sh", block("example-tool", "new"), ""))]),
					);
					// A second sync finds nothing to change, so the BOM'd file is written exactly once.
					assert.strictEqual((yield* service.sync(HOOK, section("example-tool", "new")))._tag, "Unchanged");
					assert.strictEqual(fs.writes(), 1);
				}),
			);
		});

		it.effect("does not write when nothing changed", () => {
			const text = lines("#!/bin/sh", block("example-tool", "echo hi"), "");
			const fs = memoryFs({ [HOOK]: text });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const outcome = yield* service.sync(HOOK, section("example-tool", "echo hi"));
					assert.strictEqual(outcome._tag, "Unchanged");
					assert.strictEqual(fs.writes(), 0, "an unchanged sync must not touch the file");
					assert.strictEqual(fs.text(HOOK), text);
				}),
			);
		});

		it.effect("syncAll writes the declared sections in declared order", () => {
			const fs = memoryFs({ [HOOK]: "#!/bin/sh\n" });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const outcomes = yield* service.syncAll(HOOK, [section("base", "preamble"), section("tool", "run")]);
					assert.deepStrictEqual(
						outcomes.map((o) => o._tag),
						["Created", "Created"],
					);
					const written = fs.text(HOOK) ?? "";
					assert.isBelow(
						written.indexOf("BEGIN base"),
						written.indexOf("BEGIN tool"),
						"the preamble must precede the tool block",
					);
				}),
			);
		});

		it.effect("is idempotent across two service calls", () => {
			const fs = memoryFs({ [HOOK]: "#!/bin/sh\n" });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					yield* service.syncAll(HOOK, [section("base", "preamble"), section("tool", "run")]);
					const after = fs.text(HOOK);
					const writesAfterFirst = fs.writes();
					const second = yield* service.syncAll(HOOK, [section("base", "preamble"), section("tool", "run")]);
					assert.deepStrictEqual(
						second.map((o) => o._tag),
						["Unchanged", "Unchanged"],
					);
					assert.strictEqual(fs.writes(), writesAfterFirst, "the second sync must not write");
					assert.strictEqual(fs.text(HOOK), after);
				}),
			);
		});
	});

	describe("check", () => {
		it.effect("reports drift without touching the file", () => {
			const fs = memoryFs({ [HOOK]: lines(block("example-tool", "old"), "") });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const outcome = yield* service.check(HOOK, section("example-tool", "new"));
					assert.strictEqual(outcome._tag, "Drifted");
					assert.strictEqual(fs.writes(), 0);
				}),
			);
		});

		it.effect("checkAll answers every section from a single read", () => {
			const fs = memoryFs({ [HOOK]: lines(block("a", "1"), "") });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const outcomes = yield* service.checkAll(HOOK, [section("a", "1"), section("b", "2")]);
					assert.deepStrictEqual(
						outcomes.map((o) => o._tag),
						["UpToDate", "Absent"],
					);
				}),
			);
		});
	});

	describe("remove", () => {
		it.effect("removes a section and reports that it did", () => {
			const fs = memoryFs({ [HOOK]: lines("#!/bin/sh", "", block("example-tool", "body"), "", "tail", "") });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					assert.isTrue(yield* service.remove(HOOK, id("example-tool")));
					assert.strictEqual(fs.text(HOOK), lines("#!/bin/sh", "", "tail", ""));
				}),
			);
		});

		it.effect("reports false and writes nothing when the section is absent", () => {
			const fs = memoryFs({ [HOOK]: "#!/bin/sh\n" });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					assert.isFalse(yield* service.remove(HOOK, id("example-tool")));
					assert.strictEqual(fs.writes(), 0);
				}),
			);
		});

		it.effect("reports false for a file that does not exist", () => {
			const fs = memoryFs();
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					assert.isFalse(yield* service.remove(HOOK, id("example-tool")));
				}),
			);
		});
	});

	describe("errors", () => {
		it.effect("attributes a parse failure to the file it came from", () => {
			const fs = memoryFs({ [HOOK]: lines("#!/bin/sh", "# --- BEGIN example-tool MANAGED SECTION ---", "body", "") });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const error = yield* Effect.flip(service.read(HOOK, id("example-tool")));
					assert.strictEqual(error._tag, "SectionParseError");
					if (error._tag !== "SectionParseError") {
						return;
					}
					assert.strictEqual(error.reason, "unterminatedSection");
					assert.strictEqual(error.path, HOOK, "the pure core has no path; the service attaches one");
					assert.strictEqual(error.line, 2);
					assert.include(error.message, HOOK);
				}),
			);
		});

		it.effect("wraps an unreadable file, preserving the cause structurally", () => {
			const fs = memoryFs({ [HOOK]: "x" }, { unreadable: HOOK });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const error = yield* Effect.flip(service.read(HOOK, id("example-tool")));
					assert.strictEqual(error._tag, "SectionFileError");
					if (error._tag !== "SectionFileError") {
						return;
					}
					assert.strictEqual(error.path, HOOK);
					assert.strictEqual(error.operation, "read");
					assert.isDefined(error.cause);
				}),
			);
		});

		it.effect("refuses a file that is not valid UTF-8 as a read failure and leaves it untouched", () => {
			// 0xFF outside the managed span: a lenient decode would read U+FFFD and the sync would write EF BF BD over it.
			const original = new Uint8Array([
				...new TextEncoder().encode("#!/bin/sh\n# caf"),
				0xff,
				...new TextEncoder().encode(`\n${block("example-tool", "old")}\n`),
			]);
			const fs = memoryFs({ [HOOK]: original });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const error = yield* Effect.flip(service.sync(HOOK, section("example-tool", "new")));
					assert.strictEqual(error._tag, "SectionFileError");
					if (error._tag !== "SectionFileError") {
						return;
					}
					assert.strictEqual(error.operation, "read");
					assert.instanceOf(error.cause, AtomicFile.AtomicFileReadError);
					if (!(error.cause instanceof AtomicFile.AtomicFileReadError)) {
						return;
					}
					assert.strictEqual(error.cause.operation, "decode");
					assert.strictEqual(error.cause.cause.reason._tag, "InvalidData");
					assert.strictEqual(fs.writes(), 0);
					assert.deepStrictEqual(fs.volume.bytes(HOOK), original);
				}),
			);
		});

		it.effect("distinguishes a write failure from a read failure", () => {
			const fs = memoryFs({}, { unwritable: HOOK });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					// The file is missing, so the read degrades to an absent document
					// and the failure can only come from the WRITE half.
					const error = yield* Effect.flip(service.sync(HOOK, section("example-tool", "body")));
					assert.strictEqual(error._tag, "SectionFileError");
					if (error._tag !== "SectionFileError") {
						return;
					}
					assert.strictEqual(error.operation, "write");
					assert.instanceOf(error.cause, AtomicFile.AtomicFileWriteError);
				}),
			);
		});

		it.effect("refuses hostile content through the typed channel and writes nothing", () => {
			const fs = memoryFs({ [HOOK]: "#!/bin/sh\n" });
			return withFs(
				fs,
				Effect.gen(function* () {
					const service = yield* ManagedSection.ManagedSection;
					const hostile = section("example-tool", "# --- END example-tool MANAGED SECTION ---");
					const error = yield* Effect.flip(service.sync(HOOK, hostile));
					assert.strictEqual(error._tag, "SectionRenderError");
					assert.strictEqual(fs.writes(), 0);
				}),
			);
		});
	});

	describe("test doubles", () => {
		it.effect("layerTest serves the members a suite stubs", () =>
			Effect.gen(function* () {
				const service = yield* ManagedSection.ManagedSection;
				assert.isFalse(yield* service.isManaged("anywhere", id("example-tool")));
			}).pipe(Effect.provide(ManagedSection.layerTest({ isManaged: () => Effect.succeed(false) }))),
		);

		it.effect("an unstubbed member dies loudly rather than answering wrongly", () =>
			Effect.gen(function* () {
				const service = yield* ManagedSection.ManagedSection;
				// The first member and two later ones: the double is one helper
				// applied per member, and each must name its own member.
				const calls: ReadonlyArray<readonly [string, () => Effect.Effect<unknown, unknown>]> = [
					["read", () => service.read("anywhere", id("example-tool"))],
					["checkAll", () => service.checkAll("anywhere", [])],
					["remove", () => service.remove("anywhere", id("example-tool"))],
				];
				for (const [member, call] of calls) {
					const exit = yield* Effect.exit(call());
					if (!Exit.isFailure(exit)) {
						assert.fail(`expected the unstubbed ${member} to die`);
					}
					assert.isTrue(Cause.hasDies(exit.cause), "must be a defect, not a typed failure");
					assert.isFalse(Cause.hasFails(exit.cause), "must not be laundered into the error channel");
					const die = exit.cause.reasons.find(Cause.isDieReason);
					assert.include(String((die?.defect as Error)?.message), `${member}()`);
				}
			}).pipe(Effect.provide(ManagedSection.layerTest())),
		);
	});
});
