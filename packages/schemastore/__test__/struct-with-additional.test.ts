import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema, SchemaIssue } from "effect";
import * as StoreDocument from "../src/StoreDocument.js";
import * as StructWithAdditional from "../src/StructWithAdditional.js";

const $id = "https://example.com/lint.schema.json";

const Level = Schema.Literals(["off", "warn"]);
const LintTable = Schema.Struct({
	broken_links: Schema.optionalKey(Level),
	limits: Schema.optionalKey(Schema.Struct({ depth: Schema.Number })),
	retries: Schema.optionalKey(Schema.NumberFromString),
});
const Namespace = Schema.Record(Schema.String, Level);
const Lint = StructWithAdditional.StructWithAdditional(LintTable, Namespace);

const issuesOf = (issue: SchemaIssue.Issue) =>
	SchemaIssue.makeFormatterStandardSchemaV1()(issue).issues.map(({ path, message }) => ({ path, message }));

const failuresOf = (input: unknown) =>
	Schema.decodeUnknownEffect(Lint)(input, { errors: "all", onExcessProperty: "error" }).pipe(
		Effect.flip,
		Effect.map((error) => issuesOf(error.issue)),
	);

describe("StructWithAdditional", () => {
	describe("decode", () => {
		it.effect("judges a declared key by its own schema and any other key by the additional one", () =>
			Effect.gen(function* () {
				const decoded = yield* Schema.decodeUnknownEffect(Lint)({
					broken_links: "off",
					retries: "3",
					recipes: { missing_photo: "warn" },
				});
				assert.deepStrictEqual<unknown>(decoded, {
					broken_links: "off",
					retries: 3,
					recipes: { missing_photo: "warn" },
				});
			}),
		);

		it.effect("is what core's StructWithRest is not: there the rest judges the declared keys as well", () =>
			Effect.gen(function* () {
				const bare = Schema.StructWithRest(LintTable, [Schema.Record(Schema.String, Namespace)]);
				const error = yield* Effect.flip(Schema.decodeUnknownEffect(bare)({ broken_links: "off" }));
				assert.deepStrictEqual(issuesOf(error.issue), [{ path: ["broken_links"], message: "Expected object" }]);
			}),
		);

		it.effect("reports a misspelt declared key at its path, because its value is not an additional one", () =>
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* failuresOf({ brokn_links: "off" }), [
					{ path: ["brokn_links"], message: "Expected object" },
				]);
			}),
		);

		it.effect("reports every level in one pass, an excess key of a nested struct included", () =>
			Effect.gen(function* () {
				const paths = (yield* failuresOf({
					broken_links: "loud",
					limits: { depth: 1, dpth: 2 },
					recipes: { missing_photo: "loud" },
				})).map(({ path }) => path);
				assert.sameDeepMembers(paths, [["broken_links"], ["limits", "dpth"], ["recipes", "missing_photo"]]);
			}),
		);

		it.effect("keeps the struct's own checks", () =>
			Effect.gen(function* () {
				const Checked = StructWithAdditional.StructWithAdditional(
					Schema.Struct({ min: Schema.Number, max: Schema.Number }).check(
						Schema.makeFilter(({ min, max }) => min <= max || "min is above max"),
					),
					Schema.Boolean,
				);
				const error = yield* Effect.flip(Schema.decodeUnknownEffect(Checked)({ min: 2, max: 1, extra: true }));
				assert.deepStrictEqual(issuesOf(error.issue), [{ path: [], message: "min is above max" }]);
			}),
		);

		it.effect("reads every key as additional when the struct declares none, the empty key included", () =>
			Effect.gen(function* () {
				const Open = StructWithAdditional.StructWithAdditional(Schema.Struct({}), Schema.Number);
				assert.deepStrictEqual<unknown>(yield* Schema.decodeUnknownEffect(Open)({ "": 1, a: 2 }), { "": 1, a: 2 });
				const error = yield* Effect.flip(Schema.decodeUnknownEffect(Open)({ "": "x" }));
				assert.deepStrictEqual(
					issuesOf(error.issue).map(({ path }) => path),
					[[""]],
				);
			}),
		);
	});

	it.effect("encodes declared and additional keys through their own schemas", () =>
		Effect.gen(function* () {
			const Sizes = StructWithAdditional.StructWithAdditional(
				Schema.Struct({ name: Schema.String }),
				Schema.NumberFromString,
			);
			const encoded = yield* Schema.encodeEffect(Sizes)({ name: "box", width: 2 });
			assert.deepStrictEqual<unknown>(encoded, { name: "box", width: "2" });
			assert.deepStrictEqual<unknown>(yield* Schema.decodeUnknownEffect(Sizes)(encoded), { name: "box", width: 2 });
		}),
	);

	it.effect.prop("round-trips whatever the schema generates", { value: Lint }, ({ value }) =>
		Effect.gen(function* () {
			const encoded = yield* Schema.encodeEffect(Lint)(value);
			assert.isTrue(Schema.toEquivalence(Lint)(yield* Schema.decodeUnknownEffect(Lint)(encoded), value));
		}),
	);

	it("keeps the declared keys' types beside an index signature that admits them all", () => {
		const value = Lint.make({ broken_links: "off", retries: 3, recipes: { missing_photo: "warn" } });
		const declared: "off" | "warn" | undefined = value.broken_links;
		// @ts-expect-error an undeclared key may be any declared key's type as far as TypeScript can tell
		const undeclared: typeof Namespace.Type | undefined = value.recipes;
		assert.strictEqual(declared, "off");
		assert.deepStrictEqual<unknown>(undeclared, { missing_photo: "warn" });
		assert.strictEqual(Lint.schema, LintTable);
	});

	describe("the emitted document", () => {
		const level = { type: "string", enum: ["off", "warn"] };
		const namespace = { type: "object", additionalProperties: level };

		it.effect("puts the additional schema under additionalProperties, with no pattern and no allOf", () =>
			Effect.gen(function* () {
				const document = yield* StoreDocument.fromSchema(Lint, { $id });
				const { properties, ...rest } = document.root;
				assert.deepStrictEqual<unknown>(Object.keys(properties as object), Object.keys(LintTable.fields));
				assert.deepStrictEqual<unknown>({ ...rest }, { type: "object", additionalProperties: namespace });
			}),
		);

		it.effect("keeps the additional schema when the document's objects are reopened", () =>
			Effect.gen(function* () {
				const document = yield* StoreDocument.fromSchema(Lint, { $id, jsonSchema: { onExcessProperty: "ignore" } });
				assert.deepStrictEqual<unknown>(document.root.additionalProperties, namespace);
				assert.notProperty(document.root, "patternProperties");
			}),
		);

		it.effect("does the same below the root, with names a pattern has to escape", () =>
			Effect.gen(function* () {
				const Nested = Schema.Struct({
					tables: Schema.Array(
						StructWithAdditional.StructWithAdditional(Schema.Struct({ "a.b": Level, "c|d": Level }), Schema.Boolean),
					),
				});
				const document = yield* StoreDocument.fromSchema(Nested, { $id });
				assert.deepStrictEqual<unknown>(JSON.parse(JSON.stringify(document.root)).properties.tables.items, {
					type: "object",
					properties: { "a.b": level, "c|d": level },
					required: ["a.b", "c|d"],
					additionalProperties: { type: "boolean" },
				});
			}),
		);

		it.effect("closes the object for a Never and leaves it open for an Unknown", () =>
			Effect.gen(function* () {
				const closed = yield* StoreDocument.fromSchema(
					StructWithAdditional.StructWithAdditional(LintTable, Schema.Never),
					{ $id },
				);
				assert.isFalse(closed.root.additionalProperties);
				const open = yield* StoreDocument.fromSchema(
					StructWithAdditional.StructWithAdditional(LintTable, Schema.Unknown),
					{ $id },
				);
				assert.notProperty(open.root, "additionalProperties");
				assert.notProperty(open.root, "patternProperties");
			}),
		);

		it.effect("leaves a pattern the caller wrote alone", () =>
			Effect.gen(function* () {
				const Prefixed = Schema.StructWithRest(Schema.Struct({ a: Level }), [
					Schema.Record(Schema.String.check(Schema.isPattern(/^x-/u)), Schema.Boolean),
				]);
				const document = yield* StoreDocument.fromSchema(Prefixed, { $id });
				assert.deepStrictEqual<unknown>(JSON.parse(JSON.stringify(document.root.patternProperties)), {
					"^x-": { type: "boolean" },
				});
				assert.isFalse(document.root.additionalProperties);
			}),
		);

		it("says the same through core's own generator, as a pattern no declared key matches", () => {
			const { schema } = Schema.toJsonSchemaDocument(Lint);
			const patterns = Object.entries(schema.patternProperties as Record<string, unknown>);
			assert.strictEqual(patterns.length, 1);
			const [pattern, value] = patterns[0] as [string, unknown];
			assert.deepStrictEqual<unknown>(value, namespace);
			const regExp = new RegExp(pattern, "u");
			for (const declared of Object.keys(LintTable.fields)) assert.isFalse(regExp.test(declared), declared);
			for (const other of ["", "recipes", "brokn_links", "broken_links2", "x_broken_links"]) {
				assert.isTrue(regExp.test(other), other);
			}
		});
	});
});
