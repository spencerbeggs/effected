import * as Duration from "effect/Duration";
import * as Schema from "effect/Schema";

/** A secret that the set's own JSON encoding refuses to write. */
const Secret = Schema.Redacted(Schema.String, { disallowJsonEncode: true });

/** How long before its end a token counts as expired: time for a request that carries it, and for a clock that is off. */
const SKEW: Duration.Input = "60 seconds";

/**
 * A token set as {@link TokenSet.Stored} writes it, secrets in the clear.
 *
 * @public
 */
export interface StoredTokenSet {
	/** The access token. */
	readonly accessToken: string;
	/** The refresh token, where the issuer gave one. */
	readonly refreshToken?: string;
	/** When the access token ends, in milliseconds since the epoch. */
	readonly expiresAt?: number;
	/** The scopes granted, separated by spaces. */
	readonly scope?: string;
}

/**
 * What an exchange or a refresh answers. Read a token with `Redacted.value`
 * where it is sent, and nowhere else.
 *
 * @remarks
 * The tokens print as `<redacted>`, and encoding the class to JSON fails
 * rather than writes them. {@link TokenSet.Stored} is the codec that writes
 * them, for a store.
 *
 * @public
 */
export class TokenSet extends Schema.Class<TokenSet>("@effected/oauth/TokenSet")({
	/** The token a request to the API carries. */
	accessToken: Secret,
	/** The token a refresh spends. Many issuers accept it once. An issuer may give none. */
	refreshToken: Schema.optionalKey(Secret),
	/** When the access token ends, in milliseconds since the epoch. Absent where the issuer did not say. */
	expiresAt: Schema.optionalKey(Schema.Int),
	/** The scopes the issuer says it granted, separated by spaces. Issuers leave it out when they granted what was asked. */
	scope: Schema.optionalKey(Schema.String),
}) {
	/**
	 * The codec for a store: a plain object with the secrets in the clear, back
	 * to a {@link TokenSet}. Write what it encodes only where no one else can
	 * read it.
	 */
	static readonly Stored: Schema.Codec<TokenSet, StoredTokenSet> = Schema.Struct({
		accessToken: Schema.RedactedFromValue(Schema.String),
		refreshToken: Schema.optionalKey(Schema.RedactedFromValue(Schema.String)),
		expiresAt: Schema.optionalKey(Schema.Int),
		scope: Schema.optionalKey(Schema.String),
	}).pipe(Schema.decodeTo(TokenSet));

	/**
	 * Whether the access token has ended at `now`, or will within `skew`.
	 *
	 * @remarks
	 * A set with no `expiresAt` is never expired: only the API can say so.
	 *
	 * @param tokens - The set to look at.
	 * @param now - The time, in milliseconds since the epoch, such as `Clock.currentTimeMillis` answers.
	 * @param skew - How long before its end a token counts as expired, 60 seconds by default.
	 */
	static readonly isExpired = (tokens: TokenSet, now: number, skew: Duration.Input = SKEW): boolean =>
		tokens.expiresAt !== undefined && now >= tokens.expiresAt - Duration.toMillis(skew);
}
