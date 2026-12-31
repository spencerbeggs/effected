import * as Schema from "effect/Schema";

/**
 * Why a webhook delivery failed verification.
 *
 * @remarks
 * Route on this value, never on `message`. The set is closed:
 *
 * - `missing_signature` — the signature header is absent or empty.
 * - `malformed` — a header the scheme requires besides the signature is absent, or not the shape the scheme defines.
 * - `bad_signature` — the signature header does not parse, or no signature in it matches.
 * - `stale_timestamp` — the signature matches but its timestamp sits outside the tolerance of the receive time.
 *
 * A typical HTTP mapping is 401 for `missing_signature` and `bad_signature`, 400 for the other two.
 *
 * @public
 */
export const Reason = Schema.Literals(["missing_signature", "malformed", "bad_signature", "stale_timestamp"]);

/**
 * The reason union carried by {@link WebhookVerificationError}.
 *
 * @public
 */
export type Reason = typeof Reason.Type;

/**
 * The preset that produced a {@link WebhookVerificationError}.
 *
 * @public
 */
export const Preset = Schema.Literals(["StandardWebhooks", "GitHub", "Stripe", "Sanity", "HmacHeader", "SharedSecret"]);

/**
 * The preset union carried by {@link WebhookVerificationError}.
 *
 * @public
 */
export type Preset = typeof Preset.Type;

/**
 * The one error a webhook verifier fails with.
 *
 * @remarks
 * `reason` is the routing key and `preset` names the scheme. `detail` is human-readable and may change between
 * releases; it never carries the secret, a signature or the body.
 *
 * @public
 */
export class WebhookVerificationError extends Schema.TaggedError<WebhookVerificationError>()(
	"WebhookVerificationError",
	{
		/** Why verification failed; the routing key. */
		reason: Reason,
		/** The scheme that was being verified. */
		preset: Preset,
		/** Human-readable detail, when there is any. */
		detail: Schema.optionalKey(Schema.String),
	},
) {
	override get message(): string {
		return this.detail === undefined
			? `${this.preset} webhook ${this.reason}`
			: `${this.preset} webhook ${this.reason} (${this.detail})`;
	}
}

/**
 * Build a {@link WebhookVerificationError} from the scheme, the reason and an optional detail.
 *
 * @remarks
 * An absent `detail` leaves the field off the error.
 *
 * @public
 */
export const make = (preset: Preset, reason: Reason, detail?: string): WebhookVerificationError =>
	new WebhookVerificationError({ reason, preset, ...(detail !== undefined ? { detail } : {}) });
