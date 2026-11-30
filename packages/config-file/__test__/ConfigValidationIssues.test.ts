import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Path, Schema, SchemaIssue } from "effect";
import type { ConfigValidationError } from "../src/ConfigFile.js";
import { ConfigFile } from "../src/ConfigFile.js";
import { MergeStrategy } from "../src/MergeStrategy.js";
import { TomlCodec } from "../src/toml.js";
import { recordingFs } from "./helpers.js";

// okfit's shape: a branch name is a checked string, and the CLI wants `--branch: <message>`, not the prose message.
const Branch = Schema.String.check(Schema.isPattern(/^[\w./-]+$/u, { message: "not a valid branch name" }));
const Okfit = Schema.Struct({
	checkouts: Schema.Record(Schema.String, Schema.Struct({ repo: Schema.String, branch: Schema.optionalKey(Branch) })),
});
type Okfit = typeof Okfit.Type;

const BASE = "/repo/okfit.toml";
const LOCAL = "/repo/okfit.local.toml";

const fail = (files: Record<string, string>) =>
	Effect.flip(
		ConfigFile.readAll([LOCAL, BASE], {
			schema: Okfit,
			codec: TomlCodec,
			strategy: MergeStrategy.overlay<Okfit>(),
			parseOptions: { errors: "all" },
		}).pipe(Effect.provide(Layer.mergeAll(recordingFs(files).layer, Path.layer))),
	);

describe("ConfigValidationError.issue as structured { path, message } entries", () => {
	it.effect("core's Standard Schema formatter yields each failure's path and message, no regex over prose", () =>
		Effect.gen(function* () {
			const error = (yield* fail({
				[BASE]: `[checkouts.val]\nrepo = "a/b"\n`,
				[LOCAL]: `[checkouts.val]\nbranch = "bad branch"\n\n[checkouts.other]\nbranch = "ok"\n`,
			})) as ConfigValidationError;
			assert.strictEqual(error._tag, "ConfigValidationError");
			// `issue` is typed `unknown` (a caller's `validate` may put anything there): narrow it with core's guard.
			if (!SchemaIssue.isIssue(error.issue)) return assert.fail("a decode failure carries a SchemaIssue");
			const { issues } = SchemaIssue.makeFormatterStandardSchemaV1()(error.issue);
			const entries = issues.map((i) => ({ path: i.path, message: i.message }));
			assert.deepStrictEqual(entries, [
				{ path: ["checkouts", "val", "branch"], message: "not a valid branch name" },
				{ path: ["checkouts", "other", "repo"], message: "Missing key" },
			]);
			// The same paths, in the same order, are the ones `origins` attributes to a file.
			assert.deepStrictEqual(
				error.origins?.map((o) => [o.path, o.file]),
				[
					[["checkouts", "val", "branch"], LOCAL],
					[["checkouts", "other", "repo"], LOCAL],
				],
			);
		}),
	);
});

// The pairing contract: `origins[i]` is the origin of the i-th entry core's formatters report, for every issue
// shape, so a caller can zip the two lists. A struct-level check that reports several paths is the case that once
// broke it: the check's Filter node wraps a Composite of Pointers, which core's formatters expand per path.
const Pair = Schema.Struct({ low: Schema.Number, high: Schema.Number });
const Ranged = Schema.Struct({
	name: Schema.String,
	port: Schema.Number,
	range: Pair.check(
		Schema.makeFilter((pair) =>
			pair.low <= pair.high
				? undefined
				: [
						{ path: ["low"], issue: "low must not exceed high" },
						{ path: ["high"], issue: "high must not be below low" },
					],
		),
	),
	tags: Schema.Array(Schema.String),
});
type Ranged = typeof Ranged.Type;

const failRanged = (files: Record<string, string>) =>
	Effect.flip(
		ConfigFile.readAll([LOCAL, BASE], {
			schema: Ranged,
			codec: TomlCodec,
			strategy: MergeStrategy.overlay<Ranged>(),
			parseOptions: { errors: "all" },
		}).pipe(Effect.provide(Layer.mergeAll(recordingFs(files).layer, Path.layer))),
	);

describe("ConfigValidationError.origins pairs index for index with the formatted issues", () => {
	it.effect("several issues across files, a struct-level check reporting two paths, and array elements", () =>
		Effect.gen(function* () {
			const error = (yield* failRanged({
				[BASE]: `name = 1\ntags = ["a", 2]\n\n[range]\nlow = 1\nhigh = 2\n`,
				[LOCAL]: `port = "x"\n\n[range]\nlow = 9\n`,
			})) as ConfigValidationError;
			if (!SchemaIssue.isIssue(error.issue)) return assert.fail("a decode failure carries a SchemaIssue");
			const { issues } = SchemaIssue.makeFormatterStandardSchemaV1()(error.issue);
			const formatted = issues.map((i) => ({ path: i.path, message: i.message }));
			assert.deepStrictEqual(
				formatted.map((i) => i.path),
				[["name"], ["port"], ["range", "low"], ["range", "high"], ["tags", 1]],
			);
			// Zipped: the same path at every index, with the file that supplied it.
			assert.deepStrictEqual(
				error.origins?.map((o) => [o.path, o.file, o.missing]),
				[
					[["name"], BASE, false],
					[["port"], LOCAL, false],
					[["range", "low"], LOCAL, false],
					[["range", "high"], BASE, false],
					[["tags", 1], BASE, false],
				],
			);
			// The default formatter (an Issue's own toString) walks the same order.
			const lines = SchemaIssue.makeFormatterDefault()(error.issue)
				.split("\n")
				.filter((line) => line.startsWith("  at "));
			assert.deepStrictEqual(lines, [
				'  at ["name"]',
				'  at ["port"]',
				'  at ["range"]["low"]',
				'  at ["range"]["high"]',
				'  at ["tags"][1]',
			]);
			assert.strictEqual(error.path._tag === "Some" ? error.path.value : undefined, BASE);
		}),
	);
});
