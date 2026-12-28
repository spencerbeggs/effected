// Reading what a token endpoint answers.
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { TokenSet } from "../TokenSet.js";

/** The last millisecond a `Date` can hold. */
const LAST_TIME = 8_640_000_000_000_000;

/**
 * Only the access token is required. The issuer has spent the old refresh token by the time it answers, so new tokens
 * are not thrown away for another field: one that is not what it should be counts as absent.
 */
const Grant = Schema.fromJsonString(
	Schema.Struct({
		access_token: Schema.NonEmptyString,
		refresh_token: Schema.optionalKey(Schema.Unknown),
		expires_in: Schema.optionalKey(Schema.Unknown),
		scope: Schema.optionalKey(Schema.Unknown),
	}),
);

/** `expires_in` in whole seconds, from a number or a decimal string: none left is 0, and anything else `undefined`. */
const secondsOf = (value: unknown): number | undefined => {
	const seconds = typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
	return typeof seconds === "number" ? Math.max(0, Math.floor(seconds)) : undefined;
};

/** When a grant of `expires_in` asked for at `sentAt` ends, or `undefined` where that is not said or no date can hold it. */
const expiryOf = (expiresIn: unknown, sentAt: number): number | undefined => {
	const seconds = secondsOf(expiresIn);
	const expiresAt = seconds === undefined ? undefined : sentAt + seconds * 1_000;
	return expiresAt !== undefined && expiresAt <= LAST_TIME ? expiresAt : undefined;
};

/** Only what looks like an OAuth error code is kept, never text that could repeat a secret. */
export const ERROR_CODE = /^[a-z_]{1,64}$/u;

const Refusal = Schema.fromJsonString(Schema.Struct({ error: Schema.String.check(Schema.isPattern(ERROR_CODE)) }));

/**
 * The token set in an answer to a request sent at `sentAt`, or `undefined` for text that holds none. A refresh passes
 * the set it spent as `previous`, whose refresh token and scope still hold where the answer names no other.
 */
export const tokensOf = (text: string, sentAt: number, previous?: TokenSet): Effect.Effect<TokenSet | undefined> =>
	Schema.decodeUnknownEffect(Grant)(text).pipe(
		Effect.map((grant) => {
			const refreshToken =
				typeof grant.refresh_token === "string" && grant.refresh_token !== ""
					? Redacted.make(grant.refresh_token)
					: previous?.refreshToken;
			const expiresAt = expiryOf(grant.expires_in, sentAt);
			const scope = typeof grant.scope === "string" ? grant.scope : previous?.scope;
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
