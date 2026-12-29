import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, FileSystem, PlatformError, Result } from "effect";
import type { ChangesetFileInput, ParsedChangeset } from "../src/ChangesetFile.js";
import { ChangesetFile } from "../src/ChangesetFile.js";
import { frontMatterCorpus } from "./support/frontMatterCorpus.js";
import { loadParse } from "./support/oracle.js";

const render = (changeset: ChangesetFileInput): string => {
	const rendered = ChangesetFile.renderResult(changeset);
	if (Result.isFailure(rendered)) throw new Error(rendered.failure.message);
	return rendered.success;
};

const parsed = (text: string): ParsedChangeset => {
	const read = ChangesetFile.parseResult(text);
	if (Result.isFailure(read)) throw new Error(read.failure.message);
	return read.success;
};

/** A parsed changeset as plain data, so two can be compared key for key. */
const plain = (changeset: ParsedChangeset) => ({
	releases: [...changeset.releases],
	summary: changeset.summary,
	...(changeset.metadata === undefined ? {} : { metadata: changeset.metadata }),
});

const refusal = (changeset: ChangesetFileInput): string => {
	const rendered = ChangesetFile.renderResult(changeset);
	assert.isTrue(Result.isFailure(rendered), "expected the changeset to be refused");
	return Result.isFailure(rendered) ? rendered.failure.reason : "";
};

describe("ChangesetFile.renderResult", () => {
	it("writes what @changesets/write writes: quoted keys, a blank line, the summary", () => {
		const text = render({
			releases: new Map([
				["@effected/a", "minor"],
				["@effected/b", "patch"],
			]),
			summary: "## Features\n\nText.",
		});
		assert.strictEqual(text, '---\n"@effected/a": minor\n"@effected/b": patch\n---\n\n## Features\n\nText.\n');
	});

	it("writes the breaking-floor files byte for byte, so the catalog sync's renderer can move onto it", () => {
		// The text `renderFloorChangeset` in lib/scripts/breaking-floors.ts writes for one cause.
		const summary =
			"## Breaking Changes\n\n- Requires `@effected/npm` 0.34.0 (`peerDependencies`: `^0.34.0`), a breaking release from 0.33.2. A consumer still on 0.33.2 cannot install this version beside it, so this release leaves its own version line too.\n\nTo upgrade, move `@effected/npm` to 0.34.0 in the same install as this release.";
		const floorFile = `---\n"@effected/lockfiles": minor\n---\n\n${summary}\n`;
		assert.strictEqual(render({ releases: { "@effected/lockfiles": "minor" }, summary }), floorFile);
	});

	it("writes an empty changeset as changeset add --empty does, and no body for an empty summary", () => {
		assert.strictEqual(render({ releases: new Map(), summary: "" }), "---\n---\n");
		assert.strictEqual(render({ releases: {}, summary: "Nothing released." }), "---\n---\n\nNothing released.\n");
		assert.strictEqual(render({ releases: { a: "none" }, summary: "  \n" }), '---\n"a": none\n---\n');
	});

	it("writes the summary trimmed, as the parser reads it", () => {
		assert.strictEqual(parsed(render({ releases: { a: "patch" }, summary: "\n\n  X.  \n\n" })).summary, "X.");
	});

	it("writes the _ block after the releases, and reads it back", () => {
		const metadata = { pr: 1337, author: "someone", tags: ["a", "b"], nested: { big: 9007199254740993n } };
		const text = render({ releases: { a: "minor" }, summary: "X.", metadata });
		assert.match(text, /^---\n"a": minor\n_:\n/);
		assert.deepStrictEqual(plain(parsed(text)), { releases: [["a", "minor"]], summary: "X.", metadata });
		assert.deepStrictEqual(parsed(render({ releases: {}, summary: "", metadata: {} })).metadata, {});
	});

	it("keeps a name on its line whatever it holds", () => {
		const names = ['a"b', "a\\b", "a\nb", "a b", "a\u0085b", "﻿a", " ", "---", "a: b", "#a", "@s/a"];
		const releases = new Map(names.map((name) => [name, "patch" as const]));
		assert.deepStrictEqual([...parsed(render({ releases, summary: "X." })).releases], [...releases]);
	});

	it("writes a record's releases in the order the parser reads them back", () => {
		const text = render({ releases: { b: "patch", "1": "minor", a: "major" }, summary: "" });
		assert.deepStrictEqual(
			[...parsed(text).releases],
			[
				["1", "minor"],
				["b", "patch"],
				["a", "major"],
			],
		);
	});

	it("refuses a release the parser would not read as a package", () => {
		assert.include(refusal({ releases: { _: "patch" }, summary: "" }), "metadata block");
		for (const name of ["__proto__", "prototype", "constructor"]) {
			assert.include(refusal({ releases: new Map([[name, "patch"]]), summary: "" }), "passes this key over");
		}
		assert.include(refusal({ releases: { "": "patch" }, summary: "" }), "empty");
		assert.include(refusal({ releases: { ["b".repeat(215)]: "patch" }, summary: "" }), "214");
		const longest = "b".repeat(214);
		assert.deepStrictEqual(
			[...parsed(render({ releases: { [longest]: "patch" }, summary: "" })).releases],
			[[longest, "patch"]],
		);
	});

	it("refuses a release type outside patch, minor, major and none", () => {
		const releases = new Map([["a", "huge"]]) as unknown as ChangesetFileInput["releases"];
		assert.include(refusal({ releases, summary: "" }), "huge is not patch, minor, major or none");
	});

	it("refuses metadata that would not read back, and metadata YAML cannot write", () => {
		// A string whose block text holds a `---` line: written, it would end the front matter early.
		assert.include(
			refusal({ releases: { a: "patch" }, summary: "", metadata: { note: "one\n---\ntwo" } }),
			"would not read back",
		);
		assert.include(
			refusal({ releases: { a: "patch" }, summary: "", metadata: { run: Symbol("x") } }),
			"the metadata block",
		);
	});

	it("is the Effect form's engine", () =>
		Effect.gen(function* () {
			const text = yield* ChangesetFile.render({ releases: { a: "minor" }, summary: "X." });
			assert.strictEqual(text, '---\n"a": minor\n---\n\nX.\n');
			const error = yield* Effect.flip(ChangesetFile.render({ releases: { _: "minor" }, summary: "" }));
			assert.strictEqual(error._tag, "ChangesetRenderError");
		}).pipe(Effect.runSync));
});

describe("ChangesetFile.renderResult over the parser's corpus", async () => {
	const oracle = await loadParse();
	const read = (text: string) => {
		try {
			return oracle(text);
		} catch {
			return undefined;
		}
	};

	// Every corpus file the parser accepts, parsed, rendered and parsed again, reads the same; and the
	// oracle reads the rendered text as it reads the original.
	for (const [label, text] of frontMatterCorpus) {
		const first = ChangesetFile.parseResult(text);
		if (Result.isFailure(first)) continue;
		it(`round-trips ${label}`, () => {
			const rendered = render(first.success);
			assert.deepStrictEqual(plain(parsed(rendered)), plain(first.success));
			const theirs = read(rendered);
			const original = read(text);
			assert.isDefined(theirs);
			assert.deepStrictEqual(theirs?.releases, original?.releases);
			assert.strictEqual(theirs?.summary, original?.summary);
		});
	}
});

const denied = (path: string): PlatformError.PlatformError =>
	PlatformError.systemError({
		_tag: "PermissionDenied",
		module: "FileSystem",
		method: "writeFileString",
		pathOrDescriptor: path,
	});

describe("ChangesetFile.write", () => {
	const changeset = { releases: { "@effected/a": "minor" }, summary: "A change." } as const;

	it.effect("writes the rendered text to <dir>/<name>.md and returns the path", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* ChangesetFile.write("/repo/.changeset", "brave-lions-dance", changeset);
			assert.strictEqual(path, "/repo/.changeset/brave-lions-dance.md");
			assert.strictEqual(yield* fs.readFileString(path), render(changeset));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/repo/.changeset/config.json": "{}" }))),
	);

	it.effect("takes a name with its .md, creates a missing directory, and replaces a file already there", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* ChangesetFile.write("/repo/.changeset", "floor.md", changeset);
			assert.strictEqual(path, "/repo/.changeset/floor.md");
			yield* ChangesetFile.write("/repo/.changeset", "floor", { releases: { b: "patch" }, summary: "" });
			assert.strictEqual(yield* fs.readFileString(path), '---\n"b": patch\n---\n');
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({}))),
	);

	it.effect("refuses a name that is not one file in the directory, and writes nothing", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			for (const name of ["", ".md", ".", "..", "../escape", "pre/x", "a\\b", "a\0b"]) {
				const error = yield* Effect.flip(ChangesetFile.write("/repo/.changeset", name, changeset));
				assert.strictEqual(error._tag, "ChangesetRenderError");
			}
			assert.deepStrictEqual(yield* fs.readDirectory("/repo"), [".keep"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/repo/.keep": "" }))),
	);

	it.effect("writes nothing when the changeset does not render", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* Effect.flip(
				ChangesetFile.write("/repo/.changeset", "x", { releases: { _: "patch" }, summary: "" }),
			);
			assert.strictEqual(error._tag, "ChangesetRenderError");
			assert.isFalse(yield* fs.exists("/repo/.changeset"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({}))),
	);

	it.effect("fails with the filesystem's error when the write is refused", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(ChangesetFile.write("/repo/.changeset", "x", changeset));
			assert.strictEqual(error._tag, "PlatformError");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{},
					{ faults: { writeFileString: (path) => Effect.fail(denied(String(path))) } },
				),
			),
		),
	);
});
