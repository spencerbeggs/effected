// The client every suite signs in with, its secrets, and the ways a secret can be found in something printed.
import { inspect } from "node:util";
import { assert } from "@effect/vitest";
import { Cause, Effect, Exit, Redacted, Tracer } from "effect";
import * as OAuthClient from "../../src/OAuthClient.js";
import * as TokenSet from "../../src/TokenSet.js";

export const ISSUER = "https://issuer.example.com";
export const ENDPOINTS = {
	authorization: `${ISSUER}/oauth/authorize`,
	token: `${ISSUER}/oauth/token`,
	revocation: `${ISSUER}/oauth/revoke`,
} as const;
export const CLIENT_ID = "example-client";
export const REDIRECT_URI = "http://127.0.0.1:50123/callback";
export const RESOURCE = "https://api.example.com";

export const options = {
	issuer: ISSUER,
	clientId: CLIENT_ID,
	scopes: ["read", "offline_access"],
	resource: RESOURCE,
	endpoints: ENDPOINTS,
} satisfies OAuthClient.Options<never, never>;

/** The client with nothing but what every sign-in needs. */
export const plain = OAuthClient.make(options);

export const answer = (over: Record<string, unknown> = {}) => ({
	access_token: "secret-new-access",
	refresh_token: "secret-new-refresh",
	expires_in: 3_600,
	token_type: "Bearer",
	...over,
});

export const held = TokenSet.TokenSet.make({
	accessToken: Redacted.make("secret-old-access"),
	refreshToken: Redacted.make("secret-old-refresh"),
	expiresAt: 1_000,
	scope: "read",
});

export const exchangeOptions = {
	code: Redacted.make("secret-code"),
	verifier: Redacted.make("secret-verifier"),
	redirectUri: REDIRECT_URI,
};

/** The three steps that send a request, each by its operation's name. */
export const exchange = <E>(client: OAuthClient.OAuthClient<E>) => client.exchange(exchangeOptions);
export const refresh = <E>(client: OAuthClient.OAuthClient<E>) => client.refresh({ tokens: held });
export const revoke = <E>(client: OAuthClient.OAuthClient<E>) => client.revoke({ tokens: held });

const SECRETS = [
	"secret-new-access",
	"secret-new-refresh",
	"secret-old-access",
	"secret-old-refresh",
	"secret-code",
	"secret-verifier",
	"secret-client",
];

/** Whether `text` holds a secret, form-encoded or not. */
export const holdsSecret = (text: string): boolean => SECRETS.some((secret) => text.includes(secret));

export const assertNoSecret = (text: string) => {
	for (const secret of SECRETS) assert.notInclude(text, secret);
};

/** Every text reachable from `value` through own data properties, prototypes' getters left out and bytes decoded. */
const reachable = (value: unknown, seen = new Set<unknown>()): ReadonlyArray<string> => {
	if (typeof value === "string") return [value];
	if (value === null || (typeof value !== "object" && typeof value !== "function") || seen.has(value)) return [];
	seen.add(value);
	if (value instanceof Uint8Array) return [new TextDecoder().decode(value)];
	const entries = value instanceof Map ? [...value.entries()].flat() : [];
	return [
		...entries.flatMap((entry) => reachable(entry, seen)),
		...Reflect.ownKeys(value).flatMap((key) => {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			return descriptor !== undefined && "value" in descriptor ? reachable(descriptor.value, seen) : [];
		}),
	];
};

/** Everything a value can be printed as, and every text a reader of the object itself can reach. */
export const everyText = (value: unknown): string =>
	[
		String(value),
		JSON.stringify(value) ?? "",
		inspect(value, { depth: null, showHidden: true }),
		...reachable(value),
		...(Exit.isExit(value) && Exit.isFailure(value) ? [Cause.pretty(value.cause)] : []),
	].join("\n");

/** Runs `effect` under a tracer that keeps core's own spans, exits included, which `SpanCapture` does not answer. */
export const recordSpans = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const spans: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (spanOptions) => {
				const span = new Tracer.NativeSpan(spanOptions);
				spans.push(span);
				return span;
			},
		});
		const exit = yield* Effect.exit(effect).pipe(Effect.withTracer(tracer));
		return { exit, spans };
	});

/** Everything a reader of `span` can find in it: its attributes, its events and what it ended with. */
export const spanText = (span: Tracer.NativeSpan): string =>
	[
		everyText([...span.attributes]),
		...span.events.flatMap(([name, , attributes]) => [name, everyText(attributes)]),
		...(span.status._tag === "Ended" ? [everyText(span.status.exit)] : []),
	].join("\n");
