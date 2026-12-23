// Finding an issuer's endpoints in the metadata it publishes.
import type { Duration } from "effect";
import { Effect, Schema } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import { checkEndpoints, checkIssuer, metadataError } from "./endpoints.js";
import { send } from "./request.js";

const Document = Schema.fromJsonString(
	Schema.Struct({
		issuer: Schema.String,
		authorization_endpoint: Schema.String,
		token_endpoint: Schema.String,
		revocation_endpoint: Schema.optionalKey(Schema.String),
		code_challenge_methods_supported: Schema.optionalKey(Schema.Array(Schema.String)),
	}),
);

/**
 * Where `issuer`'s document may be: RFC 8414 section 3.1 puts the well-known part before the issuer's path, and OpenID
 * Connect Discovery section 4.1 after it. Both leave out one slash that ends the path. Nothing else of the issuer is in
 * the address, so no user name, password or query of it is sent.
 */
const addressesOf = (issuer: string) => {
	const { origin, pathname } = new URL(issuer);
	const path = pathname.replace(/\/$/, "");
	return {
		oauth: `${origin}/.well-known/oauth-authorization-server${path}`,
		openid: `${origin}${path}/.well-known/openid-configuration`,
	};
};

/** The endpoints in `issuer`'s metadata. Each of its requests, one or two, may take as long as `timeout`. */
export const discover = Effect.fn("effected.oauth.OAuthMetadata.discover")(function* (
	issuer: string,
	timeout: Duration.Input,
) {
	yield* checkIssuer(issuer);
	const client = yield* HttpClient.HttpClient;
	yield* Effect.annotateCurrentSpan("server.address", new URL(issuer).hostname);

	const unreachable = () => metadataError(issuer, "unreachable", "the issuer's metadata got no answer");
	const read = (url: string) =>
		send(client, HttpClientRequest.get(url, { acceptJson: true }), timeout).pipe(
			Effect.mapError((reason) =>
				reason === "elsewhere"
					? metadataError(issuer, "refused", "the answer for the issuer's metadata came from another address")
					: unreachable(),
			),
			Effect.tap(({ status }) => Effect.annotateCurrentSpan("http.response.status_code", status)),
		);
	const { oauth, openid } = addressesOf(issuer);
	const first = yield* read(oauth);
	// Only a 404 says that there is no document here. Any other failure is the issuer's own, and is not papered over.
	const { status, text, cutShort } = first.status === 404 ? yield* read(openid) : first;
	if (status !== 200) {
		return yield* metadataError(issuer, "refused", `the issuer's metadata was refused with status ${status}`);
	}
	if (cutShort) return yield* unreachable();

	const document = yield* Schema.decodeUnknownEffect(Document)(text).pipe(
		Effect.mapError(() => metadataError(issuer, "malformed", "the issuer answered no usable metadata document")),
	);
	// As strings, as both specifications say: a document of another issuer must not be used.
	if (document.issuer !== issuer) {
		return yield* metadataError(
			issuer,
			"issuer_mismatch",
			"the metadata names another issuer than the one asked for (a slash at its end counts)",
		);
	}
	const endpoints = {
		authorization: document.authorization_endpoint,
		token: document.token_endpoint,
		...(document.revocation_endpoint === undefined ? {} : { revocation: document.revocation_endpoint }),
	};
	yield* checkEndpoints(issuer, endpoints);
	const methods = document.code_challenge_methods_supported;
	if (methods !== undefined && !methods.includes("S256")) {
		return yield* metadataError(issuer, "no_s256", "the issuer does not support the S256 code challenge");
	}
	return endpoints;
});
