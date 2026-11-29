import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { ChangesetFile } from "../src/ChangesetFile.js";
import { frontMatterCorpus } from "./support/frontMatterCorpus.js";
import { loadParse } from "./support/oracle.js";

const TEXT = '---\n"@effected/a": minor\n"@effected/b": patch\n---\n\n## Features\n\nText.\n';

it.effect("parses front matter releases and the summary", () =>
	Effect.gen(function* () {
		const parsed = yield* ChangesetFile.parse(TEXT);
		assert.deepStrictEqual(
			[...parsed.releases],
			[
				["@effected/a", "minor"],
				["@effected/b", "patch"],
			],
		);
		assert.strictEqual(parsed.summary, "## Features\n\nText.");
	}),
);

it.effect("accepts none, which names a package and moves no version", () =>
	Effect.gen(function* () {
		const parsed = yield* ChangesetFile.parse('---\n"@effected/a": none\n"@effected/b": patch\n---\n');
		assert.deepStrictEqual(
			[...parsed.releases],
			[
				["@effected/a", "none"],
				["@effected/b", "patch"],
			],
		);
	}),
);

it.effect("rejects a release type outside patch|minor|major|none", () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(ChangesetFile.parse('---\n"@effected/a": huge\n---\n'));
		assert.strictEqual(error._tag, "ChangesetParseError");
	}),
);

it.effect("rejects a file with no front matter", () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(ChangesetFile.parse("just text\n"));
		assert.strictEqual(error._tag, "ChangesetParseError");
		assert.include(error.reason, "front matter");
	}),
);

it.effect("rejects an unterminated front matter block", () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(ChangesetFile.parse('---\n"@effected/a": minor\n'));
		assert.include(error.reason, "front matter");
	}),
);

it.effect("an empty release map is a valid empty changeset", () =>
	Effect.gen(function* () {
		const parsed = yield* ChangesetFile.parse("---\n---\n");
		assert.strictEqual(parsed.releases.size, 0);
		assert.strictEqual(parsed.summary, "");
	}),
);

it.effect("tolerates CRLF line endings", () =>
	Effect.gen(function* () {
		const parsed = yield* ChangesetFile.parse('---\r\n"@effected/a": major\r\n---\r\n\r\nText.\r\n');
		assert.deepStrictEqual([...parsed.releases], [["@effected/a", "major"]]);
	}),
);

it("parseResult agrees with parse on the same text", () => {
	const sync = ChangesetFile.parseResult(TEXT);
	assert.isTrue(Result.isSuccess(sync));
	if (Result.isSuccess(sync)) {
		assert.strictEqual(sync.success.summary, "## Features\n\nText.");
		assert.strictEqual(sync.success.releases.get("@effected/a"), "minor");
	}
	const bad = ChangesetFile.parseResult("nope");
	assert.isTrue(Result.isFailure(bad));
});

it("parseSync, the deprecated alias, answers as parseResult does", () => {
	assert.deepStrictEqual(ChangesetFile.parseSync(TEXT), ChangesetFile.parseResult(TEXT));
	assert.deepStrictEqual(ChangesetFile.parseSync("nope"), ChangesetFile.parseResult("nope"));
});

describe("the summary against @changesets/parse", async () => {
	const parse = await loadParse();
	// Whitespace around the summary in every place a hand-written or generated file puts it.
	const corpus: ReadonlyArray<readonly [string, string]> = [
		["blank line, trailing newline", '---\n"a": patch\n---\n\nFixed.\n'],
		["no blank line", '---\n"a": patch\n---\nFixed.'],
		["several blank lines and trailing blanks", '---\n"a": patch\n---\n\n\n\nFixed.\n\n\n'],
		["indented first line and trailing spaces", '---\n"a": patch\n---\n\n   Fixed.   \n'],
		["CRLF line endings", '---\r\n"a": patch\r\n---\r\n\r\nFixed.\r\n'],
		["inner blank lines kept", '---\n"a": minor\n---\n\n## Features\n\nText.\n\n- one\n'],
		["tabs around the text", '---\n"a": patch\n---\n\t\nFixed.\t\n'],
		["empty summary", '---\n"a": patch\n---\n'],
		["whitespace-only summary", '---\n"a": patch\n---\n\n  \n\n'],
	];
	for (const [label, text] of corpus) {
		it(`${label}: the summary is the oracle's`, () => {
			const ours = ChangesetFile.parseResult(text);
			assert.isTrue(Result.isSuccess(ours));
			if (Result.isSuccess(ours)) assert.strictEqual(ours.success.summary, parse(text).summary);
		});
	}
});

it.effect("keeps a pnpm directory key verbatim", () =>
	Effect.gen(function* () {
		const parsed = yield* ChangesetFile.parse('---\n"./packages/b": patch\n"@p/a": minor\n---\n\nText.\n');
		assert.deepStrictEqual(
			[...parsed.releases],
			[
				["./packages/b", "patch"],
				["@p/a", "minor"],
			],
		);
	}),
);

describe("the reader against @changesets/parse", async () => {
	const parse = await loadParse();
	const oracle = (text: string) => {
		try {
			return parse(text);
		} catch {
			return undefined;
		}
	};
	/**
	 * Ruled differences, each stated on `ChangesetMetadata`: `@effected/yaml`
	 * keeps an integer past 2^53 as a `bigint`, where the oracle's `yaml`
	 * rounds it to a `number`. Every other case must agree exactly.
	 */
	const bigintMetadata = "---\n_: { n: 9007199254740993 }\n---\n\nX.\n";

	for (const [label, text] of frontMatterCorpus) {
		it(`${label}: accepted or refused, and read, as the oracle reads it`, () => {
			const theirs = oracle(text);
			const ours = ChangesetFile.parseResult(text);
			if (theirs === undefined) {
				assert.isTrue(Result.isFailure(ours), "a file the oracle refuses is a ChangesetParseError");
				if (Result.isFailure(ours)) assert.strictEqual(ours.failure._tag, "ChangesetParseError");
				return;
			}
			assert.isTrue(Result.isSuccess(ours), "a file the oracle parses is read");
			if (Result.isFailure(ours)) return;
			assert.deepStrictEqual(
				[...ours.success.releases].map(([name, type]) => ({ name, type })),
				theirs.releases.map(({ name, type }) => ({ name, type })),
			);
			assert.strictEqual(ours.success.summary, theirs.summary);
			assert.deepStrictEqual(ours.success.metadata, theirs.metadata);
			assert.strictEqual(
				"metadata" in ours.success,
				"metadata" in theirs,
				"metadata is present exactly when the oracle's is",
			);
		});
	}

	it("the corpus reaches both verdicts, and some files carry metadata", () => {
		const read = frontMatterCorpus.map(([, text]) => oracle(text));
		assert.isTrue(read.includes(undefined));
		assert.isTrue(read.some((c) => c !== undefined && c.metadata !== undefined));
	});

	it("keeps an integer past 2^53 in metadata as a bigint, where the oracle rounds it", () => {
		assert.deepStrictEqual(oracle(bigintMetadata)?.metadata, { n: 9007199254740992 });
		const ours = ChangesetFile.parseResult(bigintMetadata);
		assert.isTrue(Result.isSuccess(ours));
		if (Result.isSuccess(ours)) assert.deepStrictEqual(ours.success.metadata, { n: 9007199254740993n });
	});
});

it.effect("carries the _ block as metadata and never as a release", () =>
	Effect.gen(function* () {
		const parsed = yield* ChangesetFile.parse("---\na: minor\n_:\n  pr: 1337\n  author: someone\n---\n\nX.\n");
		assert.deepStrictEqual([...parsed.releases], [["a", "minor"]]);
		assert.deepStrictEqual(parsed.metadata, { pr: 1337, author: "someone" });
		const bare = yield* ChangesetFile.parse("---\na: minor\n---\n");
		assert.notProperty(bare, "metadata");
	}),
);

it.effect("refuses a _ block that is not a mapping, on its line", () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(ChangesetFile.parse("---\na: minor\n_: hi\n---\n\nX.\n"));
		assert.include(error.reason, "metadata");
		assert.strictEqual(error.line, 3);
	}),
);

it.effect("refuses a key past 214 characters, on its line", () =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(ChangesetFile.parse(`---\na: patch\n${"b".repeat(215)}: patch\n---\n`));
		assert.include(error.reason, "214");
		assert.strictEqual(error.line, 3);
	}),
);
