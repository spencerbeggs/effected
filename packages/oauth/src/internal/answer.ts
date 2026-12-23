// Reading what a token endpoint answers.
import { Effect, Redacted, Schema } from "effect";
import { TokenSet } from "../TokenSet.js";

/** The last millisecond a `Date` can hold. */
const LAST_TIME = 8_640_000_000_000_000;

const Grant = Schema.fromJsonString(
	Schema.Struct({
		access_token: Schema.NonEmptyString,
		refresh_token: Schema.optionalKey(Schema.NonEmptyString),
		expires_in: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
		scope: Schema.optionalKey(Schema.String),
	}),
);

/** Only what looks like an OAuth error code is kept, never text that could repeat a secret. */
const Refusal = Schema.fromJsonString(
	Schema.Struct({ error: Schema.String.check(Schema.isPattern(/^[a-z_]{1,64}$/u)) }),
);

/**
 * The token set in an answer to a request sent at `sentAt`, or `undefined` for text that holds none. A refresh passes
 * the set it spent as `previous`, whose refresh token and scope still hold where the answer names no other.
 */
export const tokensOf = (text: string, sentAt: number, previous?: TokenSet): Effect.Effect<TokenSet | undefined> =>
	Schema.decodeUnknownEffect(Grant)(text).pipe(
		Effect.map((grant) => {
			const refreshToken =
				grant.refresh_token === undefined ? previous?.refreshToken : Redacted.make(grant.refresh_token);
			const expiresAt = grant.expires_in === undefined ? undefined : sentAt + grant.expires_in * 1_000;
			const scope = grant.scope ?? previous?.scope;
			if (expiresAt !== undefined && expiresAt > LAST_TIME) return undefined;
			return TokenSet.make({
				accessToken: Redacted.make(grant.access_token),
				...(refreshToken === undefined ? {} : { refreshToken }),
				...(expiresAt === undefined ? {} : { expiresAt }),
				...(scope === undefined ? {} : { scope }),
			});
		}),
		Effect.orElseSucceed(() => undefined),
	);

/** The OAuth error code in a refusal, or `undefined` for text that holds none. */
export const errorCodeOf = (text: string): Effect.Effect<string | undefined> =>
	Schema.decodeUnknownEffect(Refusal)(text).pipe(
		Effect.map(({ error }) => error),
		Effect.orElseSucceed(() => undefined),
	);
