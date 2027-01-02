import { OAuthClient, OAuthMetadata, Pkce, TokenSet } from "@effected/oauth";
import { Effect } from "effect";

// No annotation: the emitted declaration has to name the types itself.
export const client = OAuthClient.make({
	issuer: "https://issuer.example.com",
	clientId: "example-client",
	scopes: ["profile", "offline_access"],
});
export const endpoints = OAuthMetadata.discover("https://issuer.example.com");
export const pair = Effect.map(Pkce.make, (made) => made);
export const issuer = Effect.map(client, OAuthClient.callbackIssuer);
export const refresh = <E>(client: OAuthClient.OAuthClient<E>, tokens: TokenSet.TokenSet) =>
	client.refresh({ tokens, save: () => Effect.fail("disk full" as const) });
export const isExpired = (tokens: TokenSet.TokenSet) => TokenSet.isExpired(tokens, 0);

// What the declarations of `./node` and `./testing` name of the root, each written by its name there.
export type Named =
	| OAuthClient.CallbackIssuer
	| OAuthClient.OAuthExpiredError
	| OAuthClient.OAuthRequestFailedError
	| OAuthClient.OAuthSaveFailedError<Error>
	| OAuthMetadata.Endpoints
	| OAuthMetadata.OAuthMetadataError
	| TokenSet.TokenSet;
