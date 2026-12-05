// @module-tag property
// Properties of TomlFormat.insertTable over generated documents: a document
// is a stringified random value with comment and blank lines sprinkled
// between its lines, so the attached-comment rule is exercised too. For a new
// table under a random existing table (or the root), optionally placed
// `after` a random existing table:
//
// 1. Fidelity — the result minus the inserted text is the input, byte for byte.
// 2. Validity — the result parses.
// 3. Placement — the decoded table at `path` is the decoded `entries`.
// 4. Preservation — removing the new key from the decoded result gives back
//    the decoded input: nothing else moved.

import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Effect, Result, Schema } from "effect";
import { Toml } from "../src/Toml.js";
import { TomlEdit } from "../src/TomlEdit.js";
import { TomlFormat, TomlInsertTableOptions } from "../src/TomlFormat.js";

// ── Generators (the shapes of oracle.property.test.ts, no datetimes, no NaN) ──

const int = (minimum: number, maximum: number) =>
	Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum, maximum })));

function weighted<A>(...branches: ReadonlyArray<readonly [number, Arbitrary.Arbitrary<A>]>): Arbitrary.Arbitrary<A> {
	const total = branches.reduce((sum, [weight]) => sum + weight, 0);
	return int(0, total - 1).pipe(
		Arbitrary.flatMap((ticket) => {
			let remaining = ticket;
			for (const [weight, arbitrary] of branches) {
				if (remaining < weight) return arbitrary;
				remaining -= weight;
			}
			return branches[0][1];
		}),
	);
}

function arrayOf<A>(item: Arbitrary.Arbitrary<A>, maxLength: number): Arbitrary.Arbitrary<Array<A>> {
	return int(0, maxLength).pipe(Arbitrary.flatMap((length) => Arbitrary.all(Array.from({ length }, () => item))));
}

const charArb = int(0x20, 0x10ffff).pipe(
	Arbitrary.filter((codePoint) => codePoint < 0xd800 || codePoint > 0xdfff),
	Arbitrary.map((codePoint) => String.fromCodePoint(codePoint)),
);

const stringArb = arrayOf(charArb, 8).pipe(Arbitrary.map((chars) => chars.join("")));

const keyArb = weighted<string>(
	[3, Arbitrary.schema(Schema.String.check(Schema.isPattern(/^[abzAZ_\-019]{1,6}$/)))],
	[1, Arbitrary.schema(Schema.Literals(["", "a.b", "a b", 'q"t', "é中"]))],
	[1, stringArb],
);

const leafArb: Arbitrary.Arbitrary<unknown> = weighted<unknown>(
	[3, stringArb],
	[2, int(-1_000_000, 1_000_000)],
	[1, Arbitrary.schema(Schema.Boolean)],
);

function valueArb(depth: number): Arbitrary.Arbitrary<unknown> {
	if (depth <= 0) return leafArb;
	return weighted<unknown>(
		[4, leafArb],
		[1, arrayOf(leafArb, 3)],
		[2, tableArb(depth - 1)],
		[1, arrayOf(tableArb(depth - 1), 2)],
	);
}

function tableArb(depth: number): Arbitrary.Arbitrary<Record<string, unknown>> {
	return arrayOf(Arbitrary.all([keyArb, valueArb(depth)]), 4).pipe(
		Arbitrary.map((entries) => Object.fromEntries(entries)),
	);
}

/** Lines to inject before a stringified line: nothing, a comment, or a blank line. */
const triviaArb = arrayOf(Arbitrary.schema(Schema.Literals(["", "", "# note", "#", "\t# indented", " "])), 12);

// ── Helpers ─────────────────────────────────────────────────────────────────

const isPlainTable = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Every table path reachable through plain objects only (arrays never entered). */
const tablePaths = (value: Record<string, unknown>, prefix: ReadonlyArray<string> = []): Array<Array<string>> => {
	const out: Array<Array<string>> = [];
	for (const [key, child] of Object.entries(value)) {
		if (isPlainTable(child)) {
			out.push([...prefix, key], ...tablePaths(child, [...prefix, key]));
		}
	}
	return out;
};

const at = (value: unknown, path: ReadonlyArray<string>): unknown =>
	path.reduce<unknown>((current, segment) => (current as Record<string, unknown>)[segment], value);

/** Stringify, then inject trivia lines before stringified lines. */
const sprinkle = (text: string, trivia: ReadonlyArray<string>): string => {
	const lines = text.split("\n");
	const out: Array<string> = [];
	lines.forEach((line, index) => {
		const extra = trivia[index];
		if (extra !== undefined && extra !== "" && index < lines.length - 1) out.push(extra);
		out.push(line);
	});
	return out.join("\n");
};

const CHECK: Arbitrary.CheckOptions = { runs: Depth.pick({ sample: 200, full: 2_000 }), seed: 20261129 };

describe("TomlFormat.insertTable properties", () => {
	it.effect.prop(
		"keeps every byte, reparses, lands the table at its path and moves nothing else",
		[tableArb(2), triviaArb, tableArb(1), keyArb, int(0, 1_000), int(0, 3)],
		([document, trivia, entries, name, parentTicket, afterTicket]) =>
			Effect.gen(function* () {
				const text = sprinkle(yield* Toml.stringify(document), trivia);
				const before = (yield* Toml.parse(text)) as Record<string, unknown>;
				const parents = [[], ...tablePaths(before)];
				const parentPath = parents[parentTicket % parents.length];
				const parent = parentPath.length === 0 ? before : (at(before, parentPath) as Record<string, unknown>);
				const tableName = `new-${name}`;
				if (Object.hasOwn(parent, tableName)) return;
				const path = [...parentPath, tableName];
				// One run in four places the table `after` a random existing table.
				const candidates = tablePaths(before);
				const options =
					afterTicket === 0 && candidates.length > 0
						? TomlInsertTableOptions.make({ after: candidates[parentTicket % candidates.length] })
						: undefined;

				const result = TomlFormat.insertTableResult(text, path, entries, options);
				if (Result.isFailure(result)) {
					assert.fail(`${result.failure.message}\n--- text ---\n${text}\n--- path --- ${JSON.stringify(path)}`);
				}
				const edits = result.success;
				assert.lengthOf(edits, 1);
				const [edit] = edits;
				const out = TomlEdit.applyAll(text, edits);

				// 1. Fidelity.
				assert.strictEqual(edit.length, 0);
				assert.strictEqual(out.slice(0, edit.offset) + out.slice(edit.offset + edit.content.length), text);

				// 2. Validity.
				const after = (yield* Toml.parse(out)) as Record<string, unknown>;

				// 3. Placement.
				assert.deepStrictEqual(at(after, path), yield* Toml.parse(yield* Toml.stringify(entries)), out);

				// 4. Preservation.
				const parentAfter = parentPath.length === 0 ? after : (at(after, parentPath) as Record<string, unknown>);
				delete parentAfter[tableName];
				assert.deepStrictEqual(after, before, out);
			}),
		{ arbitrary: CHECK },
	);

	it.effect.prop(
		"the inserted text adds at most one blank line on each side",
		[tableArb(2), triviaArb, keyArb],
		([document, trivia, name]) =>
			Effect.gen(function* () {
				const text = sprinkle(yield* Toml.stringify(document), trivia);
				const result = TomlFormat.insertTableResult(text, [`new-${name}`], { k: 1 });
				if (Result.isFailure(result)) return;
				const [edit] = result.success;
				// The inserted text never holds two consecutive blank lines.
				assert.notMatch(edit.content, /\n\n\n/, JSON.stringify(edit.content));
			}),
		{ arbitrary: CHECK },
	);
});
