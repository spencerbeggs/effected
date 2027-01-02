import type { OAuthClient, OAuthMetadata } from "@effected/oauth";
import type { Session, TokenStore } from "@effected/oauth/node";
import { Effect } from "effect";
import type { HttpClient } from "effect/http";
import { session, signIn, signInWithBrowser } from "./fromNode.js";

// What derives from a session is annotated too: see `unannotated/throughNode.ts`. The types may be written out.
export const shared: Effect.Effect<
	Session.Session<OAuthClient.OAuthRequestFailedError>,
	OAuthMetadata.OAuthMetadataError,
	HttpClient.HttpClient | TokenStore.TokenStore
> = Effect.map(session, (session) => session);

// Or taken from the annotated export, which needs no import of `./node`.
export const signedIn: Effect.Effect<void, Effect.Error<typeof signIn>, Effect.Services<typeof signIn>> =
	Effect.asVoid(signIn);
export const signedInWithBrowser: Effect.Effect<
	void,
	Effect.Error<typeof signInWithBrowser>,
	Effect.Services<typeof signInWithBrowser>
> = Effect.asVoid(signInWithBrowser);
