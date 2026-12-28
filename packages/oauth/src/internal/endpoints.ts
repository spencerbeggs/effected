// Which addresses a secret may be sent to, and where an issuer publishes its own.
import * as Effect from "effect/Effect";
import { OAuthMetadataError } from "../OAuthError.js";

const LOOPBACK: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);

const isLoopbackHttp = (url: URL): boolean => url.protocol === "http:" && LOOPBACK.has(url.hostname);

const parse = (text: string): URL | undefined => (URL.canParse(text) ? new URL(text) : undefined);

/** Whether `address` is https, or http on a loopback host. */
export const isSecure = (address: string): boolean => {
	const url = parse(address);
	return url !== undefined && (url.protocol === "https:" || isLoopbackHttp(url));
};

/** Whether `endpoint` is https, or http on a loopback host for an issuer that is itself http on one. */
export const isSecureEndpoint = (issuer: string, endpoint: string): boolean => {
	const from = parse(issuer);
	const url = parse(endpoint);
	return (
		url !== undefined &&
		(url.protocol === "https:" || (isLoopbackHttp(url) && from !== undefined && isLoopbackHttp(from)))
	);
};

/**
 * Where `issuer`'s document may be: RFC 8414 section 3.1 puts the well-known part before the issuer's path, and OpenID
 * Connect Discovery section 4.1 after it. Both leave out one slash that ends the path. Nothing else of the issuer is in
 * the address, so no user name, password or query of it is sent.
 */
export const addressesOf = (issuer: string) => {
	const { origin, pathname } = new URL(issuer);
	const path = pathname.replace(/\/$/, "");
	return {
		oauth: `${origin}/.well-known/oauth-authorization-server${path}`,
		openid: `${origin}${path}/.well-known/openid-configuration`,
	};
};

/** The issuer as an error may show it: its origin and path, with nothing in it that could be a credential. */
const shownIssuer = (issuer: string): string => {
	const url = parse(issuer);
	return url === undefined || url.host === "" ? "(unparsable)" : `${url.protocol}//${url.host}${url.pathname}`;
};

/** An {@link OAuthMetadataError} about `issuer`. The message holds no text of an answer. */
export const metadataError = (
	issuer: string,
	reason: OAuthMetadataError["reason"],
	message: string,
): OAuthMetadataError => OAuthMetadataError.make({ issuer: shownIssuer(issuer), reason, message });

const insecure = (issuer: string, what: string) =>
	metadataError(issuer, "insecure", `${what} is not https, and http is good only between addresses on this machine`);

/** Fails as `insecure` unless secrets may be sent to `issuer`. */
export const checkIssuer = (issuer: string): Effect.Effect<void, OAuthMetadataError> =>
	isSecure(issuer) ? Effect.void : Effect.fail(insecure(issuer, "the issuer"));

/** Fails as `insecure` unless secrets may be sent to each of the endpoints of `issuer`. */
export const checkEndpoints = (
	issuer: string,
	endpoints: { readonly authorization: string; readonly token: string; readonly revocation?: string },
): Effect.Effect<void, OAuthMetadataError> => {
	for (const name of ["authorization", "token", "revocation"] as const) {
		const endpoint = endpoints[name];
		if (endpoint !== undefined && !isSecureEndpoint(issuer, endpoint)) {
			return Effect.fail(insecure(issuer, `the issuer's ${name} endpoint`));
		}
	}
	return Effect.void;
};
