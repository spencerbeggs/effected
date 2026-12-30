/**
 * SPDX license identifiers, exceptions and license expressions as Effect
 * schemas.
 *
 * `License` and `LicenseException` validate an identifier against the vendored
 * SPDX catalogs (or, for a license, the `LicenseRef-`/`DocumentRef-` reference
 * grammar); the class in each doubles as its own schema. `SpdxExpression`
 * parses a full license expression into a tagged-union AST — `LicenseNode`,
 * `LicenseRefNode`, `WithExceptionNode`, `AndNode`, `OrNode` — over a hardened,
 * depth-capped parser, and its `FromString` codec re-serializes the AST to the
 * canonical, fully-parenthesized SPDX string. Malformed or unknown input fails
 * through the single typed `License.InvalidSpdxExpressionError`, never as a
 * defect.
 *
 * @example
 * ```ts
 * import { SpdxExpression } from "@effected/spdx";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const expr = yield* SpdxExpression.parse("(MIT OR Apache-2.0+)");
 *   return [expr._tag, expr.toString()] as const;
 * });
 *
 * console.log(Effect.runSync(program));
 * // => ["Or", "(MIT OR Apache-2.0+)"]
 * console.log(SpdxExpression.isValid("MIT AND"));
 * // => false
 * ```
 *
 * @see {@link https://spdx.github.io/spdx-spec/v2.3/SPDX-license-expressions/ | SPDX License Expressions}
 * @see {@link https://effect.website | Effect}
 *
 * @packageDocumentation
 */

/** Validate a license identifier and read its catalog metadata. */
export * as License from "./License.js";
/** Validate a license-exception identifier. */
export * as LicenseException from "./LicenseException.js";
/** Parse, validate and read an SPDX license expression. */
export * as SpdxExpression from "./SpdxExpression.js";
