import { assert, describe, it } from "@effect/vitest";
import type { Types } from "effect";
import { Effect, JsonSchema, Schema } from "effect";
import * as DocumentLint from "../src/DocumentLint.js";
import * as EncodedKey from "../src/EncodedKey.js";
import * as KeywordFamilies from "../src/KeywordFamilies.js";
import * as StoreDocument from "../src/StoreDocument.js";

const $id = "https://example.com/annotated.schema.json";

const record = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;

// The evidence half of these tests: what core's Draft-07 lowering does on
// its own, with no help from this package. Since rc.112 ("Make JSON Schema
// dialect conversions preserve custom keywords") the lowering copies unknown
// and custom keywords through as opaque values, which is why the package no
// longer re-grafts them after lowering.
const loweredNodes = (source: Schema.Constraint) => {
	const document = Schema.toJsonSchemaDocument(source, {
		includeAnnotationKey: (key) => KeywordFamilies.isDeclared(key),
	});
	return JsonSchema.toDocumentDraft07(document);
};

class Inner extends Schema.Class<Inner>("Inner")({ a: Schema.String }) {}

const Named = Schema.Struct({ b: Schema.String }).annotate({ identifier: "Named" });

const described = { description: "D" };

// The properties and required list a built document holds.
const built = (source: Schema.Constraint) =>
	Effect.map(StoreDocument.fromSchema(source, { $id }), (document) => ({
		document,
		properties: record(document.root.properties),
		required: (document.root.required ?? []) as ReadonlyArray<string>,
	}));

describe("annotation carrying", () => {
	describe("core's Draft-07 lowering preserves declared-family keys unaided", () => {
		it("keeps a field-level annotation on the property node", () => {
			const lowered = loweredNodes(Schema.Struct({ a: Schema.String.annotate({ "x-taplo": { hidden: true } }) }));
			const a = record(record(record(lowered.schema).properties).a);
			assert.deepStrictEqual(a["x-taplo"], { hidden: true });
		});

		it("keeps a root-level annotation on the root node", () => {
			const lowered = loweredNodes(
				Schema.Struct({ a: Schema.String }).annotate({ "x-tombi-table-keys-order": "ascending" }),
			);
			assert.strictEqual(record(lowered.schema)["x-tombi-table-keys-order"], "ascending");
		});

		it("keeps an annotation inside a $defs pool entry reached through suspend", () => {
			interface Node {
				readonly value: string;
				readonly children: ReadonlyArray<Node>;
			}
			const Node = Schema.Struct({
				value: Schema.String.annotate({ "x-intellij-html-description": "<b>v</b>" }),
				children: Schema.Array(Schema.suspend((): Schema.Schema<Node> => Node)),
			}).annotate({ identifier: "Node" });
			const lowered = loweredNodes(Node);
			const value = record(record(record(lowered.definitions.Node).properties).value);
			assert.strictEqual(value["x-intellij-html-description"], "<b>v</b>");
		});

		it("moves the annotation with the tuple coordinate move: prefixItems[i] -> items[i]", () => {
			const lowered = loweredNodes(
				Schema.Tuple([Schema.String.annotate({ "x-taplo": { hidden: true } }), Schema.Boolean]),
			);
			const schema = record(lowered.schema);
			assert.isUndefined(schema.prefixItems);
			const items = schema.items as ReadonlyArray<Record<string, unknown>>;
			assert.deepStrictEqual(items[0]?.["x-taplo"], { hidden: true });
			assert.isUndefined(items[1]?.["x-taplo"]);
		});

		it("moves the annotation with the rest-element move: trailing items -> additionalItems", () => {
			const lowered = loweredNodes(
				Schema.TupleWithRest(Schema.Tuple([Schema.String]), [Schema.Boolean.annotate({ "x-taplo": { r: true } })]),
			);
			const schema = record(lowered.schema);
			assert.deepStrictEqual(record(schema.additionalItems)["x-taplo"], { r: true });
		});

		it("keeps an annotation that lands in an allOf position on a check-carrying schema", () => {
			const lowered = loweredNodes(
				Schema.Struct({ name: Schema.String.check(Schema.isMinLength(1)).annotate({ "x-taplo": { hidden: true } }) }),
			);
			const name = record(record(record(lowered.schema).properties).name);
			const allOf = name.allOf as ReadonlyArray<Record<string, unknown>>;
			assert.deepStrictEqual(allOf[0]?.["x-taplo"], { hidden: true });
			assert.strictEqual(allOf[0]?.minLength, 1);
		});
	});

	describe("through StoreDocument.fromSchema", () => {
		it.effect("carries a field-level annotation onto the built document's property node", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({
					name: Schema.String.annotate({ "x-taplo": { hidden: true }, markdownDescription: "**name**" }),
				});
				const document = yield* StoreDocument.fromSchema(source, { $id });
				const name = record(record(document.root.properties).name);
				assert.deepStrictEqual(name["x-taplo"], { hidden: true });
				assert.strictEqual(name.markdownDescription, "**name**");
				assert.strictEqual(name.type, "string");
			}),
		);

		it.effect("carries a root-level annotation into the flat publication shape", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({ a: Schema.String }).annotate({
					"x-tombi-table-keys-order": "ascending",
					allowTrailingCommas: true,
				});
				const document = yield* StoreDocument.fromSchema(source, { $id });
				const json = document.toJson();
				assert.strictEqual(json["x-tombi-table-keys-order"], "ascending");
				assert.strictEqual(json.allowTrailingCommas, true);
			}),
		);

		it.effect("carries annotations on hoisted schemas into the $defs pool entry", () =>
			Effect.gen(function* () {
				interface Node {
					readonly value: string;
					readonly children: ReadonlyArray<Node>;
				}
				const Node = Schema.Struct({
					value: Schema.String.annotate({ "x-intellij-html-description": "<b>v</b>" }),
					children: Schema.Array(Schema.suspend((): Schema.Schema<Node> => Node)),
				}).annotate({ identifier: "Node" });
				const document = yield* StoreDocument.fromSchema(Node, { $id });
				const value = record(record(record(document.defs.Node).properties).value);
				assert.strictEqual(value["x-intellij-html-description"], "<b>v</b>");
				// The pool's refs were still rewritten to #/$defs.
				assert.notInclude(JSON.stringify(document.toJson()), "#/definitions/");
			}),
		);

		it.effect("maps the tuple coordinate move: 2020-12 prefixItems[i] lands on Draft-07 items[i]", () =>
			Effect.gen(function* () {
				const source = Schema.Tuple([Schema.String.annotate({ "x-taplo": { hidden: true } }), Schema.Boolean]);
				const document = yield* StoreDocument.fromSchema(source, { $id });
				assert.isUndefined(document.root.prefixItems);
				const items = document.root.items as ReadonlyArray<Record<string, unknown>>;
				assert.deepStrictEqual(items[0]?.["x-taplo"], { hidden: true });
				assert.strictEqual(items[0]?.type, "string");
				assert.isUndefined(items[1]?.["x-taplo"]);
			}),
		);

		it.effect("maps the rest-element move: a trailing items schema lands on additionalItems", () =>
			Effect.gen(function* () {
				const source = Schema.TupleWithRest(Schema.Tuple([Schema.String]), [
					Schema.Boolean.annotate({ "x-taplo": { r: true } }),
				]);
				const document = yield* StoreDocument.fromSchema(source, { $id });
				assert.deepStrictEqual(record(document.root.additionalItems)["x-taplo"], { r: true });
			}),
		);

		it.effect("follows a check-carrying schema's annotation into its allOf position", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({
					name: Schema.String.check(Schema.isMinLength(1)).annotate({ "x-taplo": { hidden: true } }),
				});
				const document = yield* StoreDocument.fromSchema(source, { $id });
				const name = record(record(document.root.properties).name);
				const allOf = name.allOf as ReadonlyArray<Record<string, unknown>>;
				assert.deepStrictEqual(allOf[0]?.["x-taplo"], { hidden: true });
				assert.strictEqual(allOf[0]?.minLength, 1);
			}),
		);

		it.effect("passes a declared-family payload through the $ref rewrite verbatim", () =>
			Effect.gen(function* () {
				// The payload is opaque advice to a language server, not a schema
				// position: a $ref-shaped string inside it must not be rewritten.
				const payload = { $ref: "#/definitions/Thing", nested: { $ref: "#/definitions/Other" } };
				const source = Schema.Struct({ a: Schema.String.annotate({ "x-ai-hint": payload }) });
				const document = yield* StoreDocument.fromSchema(source, { $id });
				const a = record(record(document.root.properties).a);
				assert.deepStrictEqual(a["x-ai-hint"], payload);
			}),
		);

		it.effect("admits the declared families even when the caller's includeAnnotationKey rejects everything", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({ a: Schema.String.annotate({ "x-taplo": { hidden: true } }) });
				const document = yield* StoreDocument.fromSchema(source, {
					$id,
					jsonSchema: { includeAnnotationKey: () => false },
				});
				assert.deepStrictEqual(record(record(document.root.properties).a)["x-taplo"], { hidden: true });
			}),
		);

		it.effect("a carried document passes DocumentLint's UnknownKeyword check — one shared registry", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({
					name: Schema.String.annotate({ "x-taplo": { hidden: true }, markdownDescription: "**name**" }),
				}).annotate({ "x-tombi-table-keys-order": "ascending" });
				const document = yield* StoreDocument.fromSchema(source, { $id });
				const findings = DocumentLint.lint(document);
				assert.deepStrictEqual(
					findings.filter((finding) => finding.check === "UnknownKeyword"),
					[],
				);
			}),
		);
	});

	describe("the undeclared-key gate", () => {
		it.effect("fails typed when the caller's includeAnnotationKey admits an undeclared key", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({ a: Schema.String.annotate({ "x-custom": 1 }) });
				const error = yield* Effect.flip(
					StoreDocument.fromSchema(source, {
						$id,
						jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
					}),
				);
				assert.instanceOf(error, StoreDocument.UndeclaredAnnotationKeyError);
				assert.deepStrictEqual([...error.keys], ["x-custom"]);
				assert.strictEqual(error.$id, $id);
				assert.include(error.message, '"x-custom"');
			}),
		);

		it.effect("names every offending key once, sorted, rather than only the first", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({
					a: Schema.String.annotate({ zeta: 1, "x-custom": 2 }),
					b: Schema.String.annotate({ "x-custom": 3 }),
				});
				const error = yield* Effect.flip(
					StoreDocument.fromSchema(source, { $id, jsonSchema: { includeAnnotationKey: () => true } }),
				);
				assert.instanceOf(error, StoreDocument.UndeclaredAnnotationKeyError);
				assert.deepStrictEqual([...error.keys], ["x-custom", "zeta"]);
			}),
		);

		it.effect("stays silent when the caller admits a key the schema never annotates", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({ a: Schema.String });
				const document = yield* StoreDocument.fromSchema(source, {
					$id,
					jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
				});
				assert.strictEqual(record(record(document.root.properties).a).type, "string");
			}),
		);

		it.effect("does not fire for a declared family the caller also admits", () =>
			Effect.gen(function* () {
				const source = Schema.Struct({ a: Schema.String.annotate({ "x-taplo": { hidden: true } }) });
				const document = yield* StoreDocument.fromSchema(source, {
					$id,
					jsonSchema: { includeAnnotationKey: () => true },
				});
				assert.deepStrictEqual(record(record(document.root.properties).a)["x-taplo"], { hidden: true });
			}),
		);
	});

	// A key annotation reaches the document only from the encoded side's key.
	describe("key annotations on a schema with an encoding", () => {
		const referenced = (name: string) => ({ allOf: [{ $ref: `#/$defs/${name}` }, described] });

		it.effect("EncodedKey.annotate describes a required Schema.Class key", () =>
			Effect.gen(function* () {
				const { properties, required } = yield* built(Schema.Struct({ k: Inner.pipe(EncodedKey.annotate(described)) }));
				assert.deepStrictEqual(properties.k, referenced("InnerEncoded"));
				assert.deepStrictEqual(required, ["k"]);
			}),
		);

		it.effect("EncodedKey.annotate keeps an optionalKey Schema.Class key exactly optional, in either order", () =>
			Effect.gen(function* () {
				const sources = [
					Schema.Struct({ k: Schema.optionalKey(Inner.pipe(EncodedKey.annotate(described))) }),
					Schema.Struct({ k: Schema.optionalKey(Inner).pipe(EncodedKey.annotate(described)) }),
				];
				for (const source of sources) {
					const { properties, required } = yield* built(source);
					// The whole node: no `anyOf` and no `null` beside the reference.
					assert.deepStrictEqual(properties.k, referenced("InnerEncoded"));
					assert.deepStrictEqual(required, []);
				}
			}),
		);

		it.effect("EncodedKey.annotate describes NumberFromString, a plain string and an identified struct", () =>
			Effect.gen(function* () {
				const { properties, required } = yield* built(
					Schema.Struct({
						number: Schema.NumberFromString.pipe(EncodedKey.annotate(described)),
						text: Schema.String.pipe(EncodedKey.annotate(described)),
						named: Named.pipe(EncodedKey.annotate(described)),
					}),
				);
				assert.deepStrictEqual(properties.number, { type: "string", allOf: [described] });
				assert.deepStrictEqual(properties.text, { type: "string", allOf: [described] });
				assert.deepStrictEqual(properties.named, referenced("Named"));
				assert.deepStrictEqual(required, ["number", "text", "named"]);
			}),
		);

		it.effect("EncodedKey.annotate describes a tuple element", () =>
			Effect.gen(function* () {
				const source = Schema.Tuple([Schema.NumberFromString.pipe(EncodedKey.annotate(described))]);
				const document = yield* StoreDocument.fromSchema(source, { $id });
				assert.deepStrictEqual(document.root.items, [{ type: "string", allOf: [described] }]);
			}),
		);

		it.effect("EncodedKey.annotate leaves annotateKey's decode message in place, in either order", () =>
			Effect.gen(function* () {
				const type = { messageMissingKey: "retries is required", description: "decoded side" };
				const keys = [
					Schema.NumberFromString.pipe(EncodedKey.annotate(described)).annotateKey(type),
					Schema.NumberFromString.annotateKey(type).pipe(EncodedKey.annotate(described)),
				];
				for (const k of keys) {
					const source = Schema.Struct({ k });
					const error = yield* Effect.flip(Schema.decodeUnknownEffect(source)({}));
					assert.include(error.message, "retries is required");
					const { properties } = yield* built(source);
					assert.deepStrictEqual(properties.k, { type: "string", allOf: [described] });
				}
			}),
		);

		it("EncodedKey.annotate keeps the schema's type", () => {
			const optional = Schema.optionalKey(Inner);
			const annotated = optional.pipe(EncodedKey.annotate(described));
			const same: Types.Equals<typeof annotated, (typeof optional)["Rebuild"]> = true;
			const number = Schema.NumberFromString.pipe(EncodedKey.annotate(described));
			const sameNumber: Types.Equals<typeof number, typeof Schema.NumberFromString> = true;
			assert.isTrue(same && sameNumber);
		});

		// The reason `EncodedKey.annotate` exists. If this fails, core has started
		// to carry a type-side key annotation into the document, and the helper
		// may be retired.
		it.effect("core's annotateKey alone describes neither a Schema.Class key nor NumberFromString", () =>
			Effect.gen(function* () {
				const { properties } = yield* built(
					Schema.Struct({
						k: Inner.annotateKey(described),
						number: Schema.NumberFromString.annotateKey(described),
					}),
				);
				assert.deepStrictEqual(properties.k, { $ref: "#/$defs/InnerEncoded" });
				assert.deepStrictEqual(properties.number, { type: "string" });
			}),
		);

		// The other spelling: it describes the shared value, not the key.
		it.effect("core's annotateEncoded puts the description inside a definition of its own", () =>
			Effect.gen(function* () {
				const { document, properties } = yield* built(
					Schema.Struct({ k: Inner.pipe(Schema.annotateEncoded(described)), plain: Inner }),
				);
				assert.deepStrictEqual(properties.k, { $ref: "#/$defs/InnerEncoded" });
				assert.deepStrictEqual(properties.plain, { $ref: "#/$defs/InnerEncoded_1" });
				assert.strictEqual(record(document.defs.InnerEncoded).description, "D");
				assert.isUndefined(record(document.defs.InnerEncoded_1).description);
			}),
		);
	});
});
