import { OAuthClient } from "@effected/oauth";
import * as OAuthNode from "@effected/oauth/node";
import { Console, Effect } from "effect";

// No annotation: with the entry imported as one namespace, every type of `./node` has a name in this file.
const client = OAuthClient.make({
	issuer: "https://issuer.example.com",
	clientId: "example-client",
	scopes: ["profile", "offline_access"],
});

export const session = Effect.flatMap(client, (client) => OAuthNode.Session.make({ client }));

export const validated = Effect.flatMap(
	OAuthClient.make({
		issuer: "https://issuer.example.com",
		clientId: "example-client",
		scopes: ["profile"],
		validate: () => Effect.fail("wrong account" as const),
	}),
	(client) => OAuthNode.Session.make({ client }),
);

export const signIn = Effect.gen(function* () {
	const session = yield* OAuthNode.Session.make({ client: yield* client });
	yield* session.signIn({ open: (url) => Console.error(`Sign in at ${url}`) });
	return yield* session.accessToken;
});

export const signInWithBrowser = Effect.gen(function* () {
	const session = yield* OAuthNode.Session.make({ client: yield* client });
	return yield* session.signIn();
});
