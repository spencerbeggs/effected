import type * as Effect from "effect/Effect";
import type { HttpClient } from "effect/http";
import { discover } from "./internal/discovery.js";
import { TIMEOUT } from "./internal/request.js";
import type { OAuthEndpoints } from "./OAuthClient.js";
import type { OAuthMetadataError } from "./OAuthError.js";

/**
 * Reads what an issuer publishes about itself.
 *
 * @public
 */
export class OAuthMetadata {
	private constructor() {}

	/**
	 * The endpoints in the issuer's metadata document.
	 *
	 * @remarks
	 * `OAuthClient.make` does this itself where it is given no endpoints. Use
	 * it alone to look at the addresses, or to keep them between runs and spare
	 * each one the request.
	 *
	 * The address of RFC 8414 is asked first, where
	 * `/.well-known/oauth-authorization-server` stands before the issuer's
	 * path. Only when that answers 404 is the one of OpenID Connect Discovery,
	 * where `/.well-known/openid-configuration` comes after the path. For the
	 * issuer `https://issuer.example.com/a` they are:
	 *
	 * - `https://issuer.example.com/.well-known/oauth-authorization-server/a`
	 * - `https://issuer.example.com/a/.well-known/openid-configuration`
	 *
	 * Give the issuer exactly as it names itself. The document's `issuer` must
	 * equal it as a string, or the read fails as `issuer_mismatch`. One slash
	 * that ends the issuer is left out of both addresses, but it counts in that
	 * comparison: `https://issuer.example.com/` and `https://issuer.example.com`
	 * have the same document, and it is good for one of them.
	 *
	 * An issuer has no query and no fragment. One given with either is asked at
	 * the addresses without them, and the document must still name it in full.
	 *
	 * Each endpoint is https, or http on a loopback host for an issuer that is
	 * itself http on one. A document that lists its challenge methods must list
	 * `S256`. One that lists none is accepted, although RFC 8414 reads that as an
	 * issuer without PKCE: one that has it may not say so.
	 *
	 * Each request is sent once, as those of `OAuthClient` are: with none of the
	 * caller's request steps or headers, no trace header and no redirect. An
	 * answer from another address, which a client with `followRedirects` may
	 * bring, is not used and the read fails as `refused`. Each may
	 * take 30 seconds, and its answer may be 64 KiB long.
	 *
	 * @example
	 * ```ts
	 * import { OAuthMetadata } from "@effected/oauth";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const { authorization, token } = yield* OAuthMetadata.discover("https://issuer.example.com");
	 *   return { authorization, token };
	 * });
	 * ```
	 */
	static readonly discover = (
		issuer: string,
	): Effect.Effect<OAuthEndpoints, OAuthMetadataError, HttpClient.HttpClient> => discover(issuer, TIMEOUT);
}
