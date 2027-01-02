import * as Schema from "effect/Schema";
import type * as SchemaAST from "effect/SchemaAST";
import type * as Types from "effect/Types";
import { undeclaredKeysPattern } from "./internal/additionalKeys.js";

/**
 * One side of a {@link StructWithAdditional.(StructWithAdditional:interface)}: the declared keys with their own types, and an index
 * signature for the others.
 *
 * @remarks
 * A TypeScript index signature covers the declared keys too, so its value type is the union of the additional type and
 * every declared key's type. A declared key still reads as its own type. An undeclared key reads as the union, so narrow
 * it, even though a decoded value only ever holds the additional type there.
 *
 * @public
 */
export type WithAdditional<Declared, Additional> = Types.Simplify<
	Declared & { readonly [key: string]: Declared[keyof Declared] | Additional }
>;

/**
 * The schema {@link StructWithAdditional.(StructWithAdditional:function)} returns.
 *
 * @public
 */
export interface StructWithAdditional<
	S extends Schema.Struct<Schema.Struct.Fields>,
	Additional extends Schema.Constraint,
> extends Schema.BottomLazy<SchemaAST.Objects, StructWithAdditional<S, Additional>> {
	readonly Type: WithAdditional<S["Type"], Additional["Type"]>;
	readonly Encoded: WithAdditional<S["Encoded"], Additional["Encoded"]>;
	readonly DecodingServices: S["DecodingServices"] | Additional["DecodingServices"];
	readonly EncodingServices: S["EncodingServices"] | Additional["EncodingServices"];
	readonly "~type.make.in": WithAdditional<S["~type.make"], Additional["~type.make"]>;
	readonly "~type.make": WithAdditional<S["~type.make"], Additional["~type.make"]>;
	readonly Iso: WithAdditional<S["Iso"], Additional["Iso"]>;
	/** The struct that declares the named keys. */
	readonly schema: S;
}

/**
 * A struct whose undeclared keys have a schema of their own: "these keys, plus any other key that holds a table".
 *
 * @remarks
 * This is what `additionalProperties: <schema>` means in JSON Schema. `Schema.StructWithRest` with a
 * `Schema.Record(Schema.String, …)` means something else: there the record judges every key, the declared ones
 * included. Here each key has exactly one judge.
 *
 * - **Decode and encode.** A declared key goes through its own schema, any other key through `additional`. A misspelt
 *   declared key is an undeclared one, so it fails at its own path unless its value happens to fit `additional`. Decode
 *   with `{ errors: "all" }` to get every path at once.
 * - **Excess keys.** This struct has none, because `additional` judges what the struct does not declare. Nested structs
 *   keep their own: `onExcessProperty: "error"` reports an unknown key inside them.
 *   An undeclared key whose value does not fit `additional` is a type issue at that key's path, not an excess key, so
 *   a walk over the excess keys does not list it.
 * - **The emitted document.** {@link StoreDocument.fromSchema} writes `properties` and `additionalProperties`. Core's own
 *   `Schema.toJsonSchemaDocument` writes the same rule as a `patternProperties` key that no declared key matches. The
 *   `effected schema` command writes the document with the copy of this package inside `@effected/plugin`, so move the
 *   two together: an older plugin still writes the pattern form.
 *
 * As with `Schema.StructWithRest`, the struct's checks are kept and its annotations are not: annotate the result. For
 * undeclared keys that share a prefix, `Schema.StructWithRest` with a template literal key says more, and rejects the
 * other keys under `onExcessProperty: "error"`.
 *
 * @param struct - The declared keys.
 * @param additional - The schema of every other key's value.
 *
 * @example
 * ```ts
 * import { StoreDocument, StructWithAdditional } from "@effected/schemastore";
 * import { Effect, Schema } from "effect";
 *
 * const Level = Schema.Literals(["off", "warn"]);
 * const Lint = StructWithAdditional.StructWithAdditional(
 *   Schema.Struct({ broken_links: Schema.optionalKey(Level) }),
 *   Schema.Record(Schema.String, Level),
 * );
 *
 * Schema.decodeUnknownSync(Lint)({ broken_links: "off", recipes: { missing_photo: "warn" } });
 * // `{ brokn_links: "off" }` fails at ["brokn_links"]: Expected object
 *
 * const document = Effect.runSync(StoreDocument.fromSchema(Lint, { $id: "https://example.com/lint.json" }));
 * console.log(document.root.additionalProperties);
 * // => { type: "object", additionalProperties: { type: "string", enum: ["off", "warn"] } }
 * ```
 *
 * @public
 */
export function StructWithAdditional<
	const S extends Schema.Struct<Schema.Struct.Fields>,
	const Additional extends Schema.Constraint,
>(struct: S, additional: Additional): StructWithAdditional<S, Additional> {
	const names = Object.keys(struct.fields);
	const declared: ReadonlySet<string> = new Set(names);
	const key =
		names.length === 0
			? Schema.String
			: Schema.String.check(
					Schema.makeFilter((name: string) => !declared.has(name), {
						toJsonSchema: () => ({ pattern: undeclaredKeysPattern(names) }),
					}),
				);
	// The value is core's; only its type differs, because core's intersection types a declared key as the rest too.
	return Schema.StructWithRest(struct, [Schema.Record(key, additional)]) as unknown as StructWithAdditional<
		S,
		Additional
	>;
}
