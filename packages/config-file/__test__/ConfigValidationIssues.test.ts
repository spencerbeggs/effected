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
