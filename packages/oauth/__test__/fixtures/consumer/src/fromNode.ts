import { OAuthClient, type OAuthMetadata, type TokenSet } from "@effected/oauth";
import { Browser, type LoopbackCallback, Session, type TokenStore } from "@effected/oauth/node";
import { Console, Effect, type Redacted } from "effect";
import type { Digest, SecureRandom } from "effect/crypto";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

// Each export is annotated, because its inferred type cannot be named here: see `unannotated/fromNode.ts`.
const client = OAuthClient.make({
	issuer: "https://issuer.example.com",
	clientId: "example-client",
	scopes: ["profile", "offline_access"],
});

export const session: Effect.Effect<
	Session.Session<OAuthClient.OAuthRequestFailedError>,
	OAuthMetadata.OAuthMetadataError,
	HttpClient.HttpClient | TokenStore.TokenStore
> = Effect.flatMap(client, (client) => Session.make({ client }));

export const signIn: Effect.Effect<
	Redacted.Redacted<string>,
	| LoopbackCallback.CallbackError
	| OAuthClient.OAuthRequestFailedError
	| OAuthMetadata.OAuthMetadataError
	| Session.SignInRequiredError
	| TokenStore.TokenStoreError,
	| ChildProcessSpawner.ChildProcessSpawner
	| Digest.Digest
	| HttpClient.HttpClient
	| SecureRandom.SecureRandom
	| TokenStore.TokenStore
> = Effect.gen(function* () {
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

export const signInWithBrowser: Effect.Effect<
	TokenSet.TokenSet,
	| Browser.BrowserError
	| LoopbackCallback.CallbackError
	| OAuthClient.OAuthRequestFailedError
	| OAuthMetadata.OAuthMetadataError
	| TokenStore.TokenStoreError,
	| ChildProcessSpawner.ChildProcessSpawner
	| Digest.Digest
	| HttpClient.HttpClient
	| SecureRandom.SecureRandom
	| TokenStore.TokenStore
> = Effect.gen(function* () {
	const session = yield* Session.make({ client: yield* client });
	return yield* session.signIn();
});
