import * as Schema from "effect/Schema";

/**
 * Why a JWS or JWT operation failed.
 *
 * @remarks
 * Route on this value, never on `message`. The set is closed:
 *
 * - `malformed` — the token is not three canonical base64url segments of a JSON
 *   header, a JSON payload and a signature, or its header names an algorithm
 *   core does not know (`none` is never accepted) or carries `crit` or `b64`.
 * - `unsupportedAlgorithm` — the algorithm is HMAC (`HS256`, ...), which a public key never verifies.
 * - `algorithmMismatch` — the header's `alg` differs from the key's algorithm.
 * - `badSignature` — the signature does not verify.
 * - `unknownKid` — no key in the key set carries the token's `kid`.
 * - `expired` / `notYetValid` — `exp` / `nbf` fall outside the clock tolerance.
 * - `wrongIssuer` / `wrongAudience` — `iss` / `aud` do not match what was required.
 * - `claims` — the claims are not the expected shape.
 * - `key` — key material could not be imported or generated.
 * - `jwksFetch` — the key set could not be discovered or fetched.
 *
 * Every signature, key import and claim check runs in core `effect/jose`;
 * the core `JoseError`, when there is one, is kept as `cause`.
 *
 * @public
 */
export const Reason = Schema.Literals([
	"malformed",
	"unsupportedAlgorithm",
	"algorithmMismatch",
	"badSignature",
	"unknownKid",
	"expired",
	"notYetValid",
	"wrongIssuer",
	"wrongAudience",
	"claims",
	"key",
	"jwksFetch",
]);

/**
 * The reason union carried by {@link JwtError}.
 *
 * @public
 */
export type Reason = typeof Reason.Type;

/**
 * The one error `@effected/jwt` fails with.
 *
 * @remarks
 * `reason` is the routing key; `detail` is human-readable and may change
 * between releases. `kid` is set when the failure concerns a specific key.
 *
 * @public
 */
export class JwtError extends Schema.TaggedError<JwtError>()("JwtError", {
	/** Why the operation failed; the routing key. */
	reason: Reason,
	/** Human-readable detail. */
	detail: Schema.String,
	/** The key id the failure concerns, when there is one. */
	kid: Schema.optionalKey(Schema.String),
	/** The underlying failure, when there is one. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return `JWT ${this.reason}: ${this.detail}`;
	}
}

/**
 * Build a {@link JwtError} from the reason, the detail and what else is known.
 *
 * @remarks
 * An absent `kid` or `cause` leaves the field off the error.
 *
 * @public
 */
export const make = (
	reason: Reason,
	detail: string,
	extra?: { readonly kid?: string; readonly cause?: unknown },
): JwtError =>
	new JwtError({
		reason,
		detail,
		...(extra?.kid !== undefined ? { kid: extra.kid } : {}),
		...(extra?.cause !== undefined ? { cause: extra.cause } : {}),
	});
