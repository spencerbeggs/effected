import { callbackIssuer, make } from "@effected/oauth/OAuthClient";
import { discover } from "@effected/oauth/OAuthMetadata";
import * as Pkce from "@effected/oauth/Pkce";
import { FromStored } from "@effected/oauth/TokenSet";
import { Effect, Schema } from "effect";

// No namespace of the root is in scope here, so the emitted declaration has to reach the types by the subpaths.
export const client = make({
	issuer: "https://issuer.example.com",
	clientId: "example-client",
	scopes: ["profile"],
});
export const issuer = Effect.map(client, callbackIssuer);
export const endpoints = discover("https://issuer.example.com");
export const pair = Effect.map(Pkce.make, (made) => made);
export const exchange = Effect.flatMap(client, ({ exchange }) =>
	Effect.flatMap(Pkce.make, ({ verifier }) =>
		exchange({ code: verifier, verifier, redirectUri: "http://127.0.0.1/callback" }),
	),
);
export const decodeStored = Schema.decodeUnknownEffect(FromStored);
