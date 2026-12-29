import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { formatComparator, parseComparator } from "./internal/grammar.js";
import { inspectAsString } from "./internal/inspect.js";
import * as SemVer from "./SemVer.js";

/**
 * Indicates that a string could not be parsed as a single comparator.
 *
 * Raised by {@link Comparator.parse}. The decode direction of
 * {@link Comparator.FromString} reports the same failure through a generic
 * `Schema` parse error instead of this class, carrying the same message.
 *
 * @public
 */
export class InvalidComparatorError extends Schema.TaggedError<InvalidComparatorError>()("InvalidComparatorError", {
	/** The raw input string that failed to parse. */
	input: Schema.String,
	/** The character position where parsing failed, if available. */
	position: Schema.optionalKey(Schema.Number),
}) {
	override get message(): string {
		const base = `Invalid comparator: "${this.input}"`;
		return this.position !== undefined ? `${base} at position ${this.position}` : base;
	}
}

/**
 * A single version constraint: a comparison operator applied to a version.
 * Comparator strings accept an optional operator prefix (`=`, `>`, `>=`,
 * `<`, `<=`) followed by a complete version; a missing operator means `=`.
 * Wildcards and range sugar are not allowed — those belong to `Range`.
 *
 * @example
 * ```ts
 * import { Comparator, SemVer } from "@effected/semver";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const comparator = yield* Comparator.parse(">=1.2.3");
 *   const version = yield* SemVer.parse("2.0.0");
 *   return comparator.test(version);
 * });
 *
 * console.log(Effect.runSync(program));
 * // => true
 * ```
 *
 * @public
 */
export class Comparator extends /* @__PURE__ */ inspectAsString(
	Schema.Class<Comparator>("Comparator")({
		/** The relational operator applied to `version`; a missing prefix in the source string means `=`. */
		operator: Schema.Literals(["=", ">", ">=", "<", "<="]),
		/** The version the operator is applied against. */
		version: SemVer.SemVer,
	}),
) {
	/** Test whether a version satisfies this comparator. */
	test(version: SemVer.SemVer): boolean {
		const cmp = version.compare(this.version);
		switch (this.operator) {
			case "=":
				return cmp === 0;
			case ">":
				return cmp > 0;
			case ">=":
				return cmp >= 0;
			case "<":
				return cmp < 0;
			case "<=":
				return cmp <= 0;
		}
	}

	/** The comparator string; the `=` operator is implicit. */
	override toString(): string {
		return formatComparator(this);
	}
}

/**
 * Schema transformation between the comparator string (e.g. `">=1.2.3"`)
 * and {@link Comparator.Comparator}.
 *
 * @public
 */
export const FromString: Schema.Codec<Comparator, string> = Schema.String.pipe(
	Schema.decodeTo(
		Comparator,
		SchemaTransformation.transformEffect({
			decode: (input: string) => {
				const result = parseComparator(input);
				return result.ok
					? Effect.succeed(result.value)
					: Effect.fail(
							new SchemaIssue.InvalidValue(
								{ message: `Invalid comparator: "${result.input}" at position ${result.position}` },
								input,
							),
						);
			},
			encode: (parts) => Effect.succeed(formatComparator(parts)),
		}),
	),
);

/**
 * Parse a comparator string (e.g. `">=1.2.3"`), synchronously, returning a
 * `Result` instead of an `Effect`.
 *
 * @remarks
 * {@link Comparator.parse} is defined in terms of this function; the two
 * never diverge. Reach for the `Effect` variant inside Effect code — it
 * carries the `Comparator.parse` tracing span — and for this one at
 * synchronous boundaries.
 *
 * @example
 * ```ts
 * import { Comparator } from "@effected/semver";
 * import { Result } from "effect";
 *
 * const ok = Comparator.parseResult(">=1.2.3");
 * if (Result.isSuccess(ok)) {
 *   console.log(ok.success.operator); // => ">="
 * }
 * ```
 *
 * @param input - the comparator string to parse
 * @returns a `Result` succeeding with the parsed {@link Comparator.Comparator}, or
 * failing with {@link Comparator.InvalidComparatorError}.
 *
 * @public
 */
export function parseResult(input: string): Result.Result<Comparator, InvalidComparatorError> {
	const result = parseComparator(input);
	if (!result.ok) {
		return Result.fail(new InvalidComparatorError({ input: result.input, position: result.position }));
	}
	return Result.succeed(
		Comparator.make({ operator: result.value.operator, version: SemVer.SemVer.make(result.value.version) }),
	);
}

/**
 * Parse a comparator string (e.g. `">=1.2.3"`). Defined in terms of
 * {@link Comparator.parseResult} — synchronous callers can use that variant
 * directly.
 *
 * @param input - the comparator string to parse
 * @returns the parsed {@link Comparator.Comparator}. Fails with
 * {@link Comparator.InvalidComparatorError}.
 *
 * @public
 */
export const parse = Effect.fn("effected.semver.Comparator.parse")(
	(input: string) => Effect.fromResult(parseResult(input)),
	SpanSeal.seal,
);
