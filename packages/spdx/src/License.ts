/**
 * A validated SPDX license identifier or `LicenseRef-` reference, its catalog metadata, and the error every SPDX
 * parser in this package fails with.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { DEPRECATED_LICENSE_IDS, LICENSE_IDS } from "./internal/licenseIds.js";
import { LICENSE_META, META_FLAG_FSF_LIBRE, META_FLAG_OSI_APPROVED } from "./internal/licenseMeta.js";

/**
 * Indicates that a string is not a valid SPDX expression fragment: an
 * unrecognized license or exception identifier, or a malformed
 * `LicenseRef-`/`DocumentRef-` reference.
 *
 * This is the package's single typed error. Both malformed grammar and an
 * unknown identifier fail through it on the `E` channel — never as a defect.
 * {@link License.parse} and
 * `LicenseException.parse` raise it, and the recursive expression parser reuses
 * it for the whole grammar.
 *
 * @see {@link https://spdx.github.io/spdx-spec/v2.3/SPDX-license-expressions/ | SPDX License Expressions}
 * @public
 */
export class InvalidSpdxExpressionError extends Schema.TaggedError<InvalidSpdxExpressionError>()(
	"InvalidSpdxExpressionError",
	{
		/** The raw input string that failed to validate. */
		input: Schema.String,
	},
) {
	override get message(): string {
		return `Invalid SPDX expression: "${this.input}"`;
	}
}

// A LicenseRef / DocumentRef reference is valid without catalog membership.
// SPDX Appendix IV grammar:
//   license-ref = ["DocumentRef-"idstring":"]"LicenseRef-"idstring
//   idstring    = 1*(ALPHA / DIGIT / "-" / "." )
// The pattern is anchored and lookahead-free so it stays cheap and its inverse
// (a malformed ref) fails to match and surfaces as a typed error, not a throw.
const LICENSE_REF_PATTERN = /^(?:DocumentRef-[A-Za-z0-9.-]+:)?LicenseRef-[A-Za-z0-9.-]+$/;

/**
 * A validated SPDX license identifier: an Effect `Schema.Class` whose `id` is
 * either a member of the SPDX License List or a well-formed
 * `LicenseRef-`/`DocumentRef-` reference. The class doubles as its own schema —
 * there is no `*Schema` suffix.
 *
 * This is the catalog-level model: it validates and resolves an identifier. It
 * is deliberately distinct from the expression AST's simple-license leaf
 * ({@link SpdxExpression.LicenseNode}): the trailing `+` ("or later") marker is
 * an expression-level operator and does not live here, and a `LicenseRef` is
 * accepted whole as an `id` rather than decomposed.
 *
 * Construction of a resolved identifier goes through {@link License.parse}
 * (Effect) or {@link License.parseResult} (the synchronous `Result` primitive);
 * {@link License.make} builds one from parts without validating.
 *
 * @example
 * ```ts
 * import { License } from "@effected/spdx";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const mit = yield* License.parse("MIT");
 *   return [mit.id, mit.deprecated] as const;
 * });
 *
 * console.log(Effect.runSync(program));
 * // => ["MIT", false]
 * ```
 *
 * @see {@link https://spdx.org/licenses/ | SPDX License List}
 * @public
 */
export class License extends Schema.Class<License>("License")({
	/**
	 * The SPDX short identifier (e.g. `"MIT"`) or a `LicenseRef-`/`DocumentRef-`
	 * reference string.
	 */
	id: Schema.String,
	/**
	 * Whether `id` is a deprecated SPDX identifier. Always `false` for a
	 * `LicenseRef`/`DocumentRef` reference.
	 */
	deprecated: Schema.Boolean,
}) {
	// ── Catalog metadata ────────────────────────────────────────────────

	/**
	 * The canonical SPDX web page for this license — for example
	 * `https://spdx.org/licenses/MIT.html` — or `Option.none()` when `id` is not
	 * a catalog member.
	 *
	 * A `LicenseRef-`/`DocumentRef-` reference names a license that lives in the
	 * consuming document, not on spdx.org, and so has no page; the same holds
	 * for an id this catalog does not know. `None` is the honest answer there —
	 * templating the URL anyway would hand callers a confidently broken link.
	 *
	 * @example
	 * ```ts
	 * import { License } from "@effected/spdx";
	 * import { Option } from "effect";
	 *
	 * console.log(Option.getOrNull(License.make("MIT").referenceUrl));
	 * // => "https://spdx.org/licenses/MIT.html"
	 * console.log(Option.getOrNull(License.make("LicenseRef-Acme").referenceUrl));
	 * // => null
	 * ```
	 */
	get referenceUrl(): Option.Option<string> {
		// Templated rather than vendored: every upstream entry's `reference` is
		// exactly this form, and lib/scripts/generate-data.ts asserts that for every
		// id on regeneration, so the template is a checked invariant.
		return LICENSE_META.has(this.id) ? Option.some(`https://spdx.org/licenses/${this.id}.html`) : Option.none();
	}

	/**
	 * The license's full title from the SPDX License List — `"MIT License"` for
	 * `MIT` — or `Option.none()` when `id` is not a catalog member, including
	 * every `LicenseRef-`/`DocumentRef-` reference.
	 */
	get name(): Option.Option<string> {
		const meta = LICENSE_META.get(this.id);
		return meta === undefined ? Option.none() : Option.some(meta[1]);
	}

	/**
	 * Whether the OSI has approved this license. `false` for a reference and for
	 * any uncataloged id — the flag is an assertion about a known license, so
	 * the absence of a catalog entry is never "approved".
	 */
	get osiApproved(): boolean {
		return ((LICENSE_META.get(this.id)?.[2] ?? 0) & META_FLAG_OSI_APPROVED) !== 0;
	}

	/**
	 * Whether the FSF lists this license as libre. `false` for a reference and
	 * for any uncataloged id.
	 *
	 * @remarks
	 * The FSF's list is much shorter than the OSI's and the two disagree in both
	 * directions: `0BSD` is OSI-approved and not FSF-libre, `Apache-1.0` is
	 * FSF-libre and not OSI-approved. Never derive one flag from the other.
	 */
	get fsfLibre(): boolean {
		return ((LICENSE_META.get(this.id)?.[2] ?? 0) & META_FLAG_FSF_LIBRE) !== 0;
	}

	// ── Display ─────────────────────────────────────────────────────────

	/** The identifier string. */
	override toString(): string {
		return this.id;
	}
}

// ── Catalog ─────────────────────────────────────────────────────────

/**
 * The full SPDX license catalog keyed by identifier, holding resolved
 * {@link License.License} domain objects for every active and deprecated id. Built
 * once from the vendored datasets at module load; references are not
 * catalog members.
 *
 * @public
 */
export const catalog: ReadonlyMap<string, License> = (() => {
	const map = new Map<string, License>();
	for (const id of LICENSE_IDS) map.set(id, License.make({ id, deprecated: false }));
	for (const id of DEPRECATED_LICENSE_IDS) map.set(id, License.make({ id, deprecated: true }));
	return map;
})();

/**
 * Whether `id` is a recognized SPDX license identifier — active or
 * deprecated. A grammatically valid `LicenseRef`/`DocumentRef` is not a
 * catalog member and returns `false`.
 *
 * @public
 */
export function isKnownId(id: string): boolean {
	return catalog.has(id);
}

/**
 * Whether `id` is specifically a deprecated SPDX license identifier.
 *
 * @public
 */
export function isDeprecatedId(id: string): boolean {
	return DEPRECATED_LICENSE_IDS.has(id);
}

/**
 * Whether `id` matches the `LicenseRef-`/`DocumentRef-` reference grammar.
 * A reference is valid without catalog membership; this is the grammar
 * predicate the expression parser consults.
 *
 * @public
 */
export function isLicenseRef(id: string): boolean {
	return LICENSE_REF_PATTERN.test(id);
}

// ── Construction ────────────────────────────────────────────────────

/**
 * Options of {@link License.make}.
 *
 * @public
 */
export interface MakeOptions {
	/** Whether the identifier is deprecated. Defaults to `false`. */
	readonly deprecated?: boolean;
}

/**
 * Validate a license identifier synchronously, returning a `Result`. The
 * `id` is accepted when it is a catalog member (active or deprecated) or a
 * well-formed `LicenseRef`/`DocumentRef` reference; anything else fails with
 * {@link InvalidSpdxExpressionError}.
 *
 * @remarks
 * {@link License.parse} is defined in terms of this function; the two never
 * diverge. Reach for the `Effect` variant inside Effect code — it carries
 * the `License.parse` tracing span — and for this one at synchronous
 * boundaries.
 *
 * @param id - the license identifier to validate
 * @returns a `Result` succeeding with the resolved {@link License.License}, or
 * failing with {@link InvalidSpdxExpressionError}.
 *
 * @public
 */
export function parseResult(id: string): Result.Result<License, InvalidSpdxExpressionError> {
	const known = catalog.get(id);
	if (known !== undefined) return Result.succeed(known);
	if (LICENSE_REF_PATTERN.test(id)) return Result.succeed(License.make({ id, deprecated: false }));
	return Result.fail(new InvalidSpdxExpressionError({ input: id }));
}

/**
 * Validate a license identifier. Defined in terms of
 * {@link License.parseResult} — synchronous callers can use that variant
 * directly.
 *
 * @param id - the license identifier to validate
 * @returns the resolved {@link License.License}. Fails with
 * {@link InvalidSpdxExpressionError} when `id` is neither a catalog member
 * nor a valid reference.
 *
 * @public
 */
export const parse = Effect.fn("effected.spdx.License.parse")(
	(id: string) => Effect.fromResult(parseResult(id)),
	SpanSeal.seal,
);

/**
 * Construct a {@link License.License} directly from already-typed parts:
 * `License.make("MIT")`. This is the field-level convenience constructor, a thin
 * wrapper over `License.License.make` — it does **not** consult the catalog and
 * does **not** validate that `id` is a known identifier or a well-formed
 * reference. Reach for {@link License.parse} or {@link License.parseResult}
 * when the `id` is untrusted and must be validated.
 *
 * @param id - the SPDX short identifier or `LicenseRef`/`DocumentRef` reference
 * @param options - whether `id` is deprecated
 * @returns the constructed {@link License.License}
 *
 * @public
 */
export function make(id: string, options?: MakeOptions): License {
	return License.make({ id, deprecated: options?.deprecated ?? false });
}
