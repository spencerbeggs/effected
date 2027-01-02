import { OAuthClient } from "@effected/oauth";
import { Browser, Session } from "@effected/oauth/node";
import { Console, Effect } from "effect";

// Fails with TS2883 on each export, which needs a type of `./node` that this file does not import: `session` needs
// `TokenStore`, and the two sign-ins `TokenStore` and the `CallbackError` of `LoopbackCallback`. `../fromNode.ts` and
// `../fromNodeNamespace.ts` hold the same program in forms that compile.
const client = OAuthClient.make({
	issuer: "https://issuer.example.com",
	clientId: "example-client",
	scopes: ["profile", "offline_access"],
});

export const session = Effect.flatMap(client, (client) => Session.make({ client }));

export const signIn = Effect.gen(function* () {
	const session = yield* Session.make({ client: yield* client });
	yield* session.signIn({
		open: (url) =>
			Console.error(`Sign in at ${url}`).pipe(
				Effect.andThen(Browser.open(url)),
				Effect.catchTag("BrowserError", () => Effect.void),
			),
	});
	return yield* session.accessToken;
});

export const signInWithBrowser = Effect.gen(function* () {
	const session = yield* Session.make({ client: yield* client });
	return yield* session.signIn();
});
