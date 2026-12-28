// The value schemas the catalog areas share, and the helper that builds an
// entry. Not exported from the `./settings` entry: an entry's `schema` is the
// public surface, these are how the areas spell it.

import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { booleanFromValue, integerFromValue, unsignedFromValue } from "../../internal/coerce.js";
import type { PnpmSetting, PnpmSettingEnvFormat, PnpmSettingKind, PnpmSettingLocation } from "../PnpmSetting.js";
import { deprecationOf } from "./deprecations.js";
import { hookOf } from "./hooks.js";
import { majorsOf } from "./majors.js";

/**
 * A boolean, or a word pnpm 12 coerces to one in a settings file:
 * `true`/`yes`/`y`/`on` and `false`/`no`/`n`/`off`, trimmed, in any case.
 */
export const Bool = Schema.Union([Schema.Boolean, Schema.String]).pipe(
	Schema.decodeTo(
		Schema.Boolean,
		SchemaTransformation.transformEffect<boolean, boolean | string>({
			decode: (value) => {
				const decoded = booleanFromValue(value);
				return decoded === undefined
					? Effect.fail(new SchemaIssue.InvalidValue({ message: "Expected a boolean" }, value))
					: Effect.succeed(decoded);
			},
			encode: (value) => Effect.succeed(value),
		}),
	),
);

const integer = (read: (value: unknown) => number | undefined, message: string) =>
	Schema.Union([Schema.Number, Schema.String]).pipe(
		Schema.decodeTo(
			Schema.Number.check(Schema.isInt()),
			SchemaTransformation.transformEffect<number, number | string>({
				decode: (value) => {
					const decoded = read(value);
					return decoded === undefined
						? Effect.fail(new SchemaIssue.InvalidValue({ message }, value))
						: Effect.succeed(decoded);
				},
				encode: (value) => Effect.succeed(value),
			}),
		),
	);

/**
 * A non-negative integer (pnpm's `u32`/`u64`/`usize`), or its canonical digits.
 * `-0` is refused, as pnpm 12 refuses it.
 */
export const Unsigned = integer(unsignedFromValue, "Expected a non-negative integer");

/** A signed integer (pnpm's `i32`), or its canonical digits; `-0` reads as `0`. */
export const Integer = integer(integerFromValue, "Expected an integer");

/** A string. */
export const Str = Schema.String;

/** A list of strings. */
export const StringArray = Schema.Array(Schema.String);

/** A mapping of strings to strings. */
export const StringRecord = Schema.Record(Schema.String, Schema.String);

/** Any mapping: the outer shape of a section the catalog does not model further. */
export const UnknownRecord = Schema.Record(Schema.String, Schema.Unknown);

/** What an area writes for one entry; `name` comes from its key. */
interface EntryInput<A> {
	readonly schema: Schema.Codec<A, unknown>;
	readonly kind: PnpmSettingKind;
	readonly description: string;
	readonly summary: string;
	readonly locations: ReadonlyArray<PnpmSettingLocation>;
	readonly envFormat?: PnpmSettingEnvFormat;
	readonly default?: unknown;
	readonly anchor?: string;
	/** The first pnpm 12 that reads the object form, for a setting that has another. */
	readonly objectFormSince?: string;
}

/** Build one catalog entry. */
export const entry = <A>(name: string, input: EntryInput<A>): PnpmSetting<A> => {
	const fallback = Object.hasOwn(input, "default") ? Option.some(input.default) : Option.none();
	return {
		name,
		schema: input.schema,
		kind: input.kind,
		description: input.description,
		summary: input.summary,
		locations: input.locations,
		...(input.envFormat === undefined ? {} : { envFormat: input.envFormat }),
		default: fallback,
		anchor: Option.fromUndefinedOr(input.anchor),
		objectFormSince: Option.fromUndefinedOr(input.objectFormSince),
		majors: majorsOf(name),
		deprecation: deprecationOf(name),
		hook: hookOf(name, input.schema, fallback, 12),
	};
};
