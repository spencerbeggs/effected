import { Effect } from "effect";
import { session, signIn, signInWithBrowser } from "../fromNode.js";

// Fails with TS2883 on each export, although what it derives from is annotated: this file imports nothing of `./node`.
export const shared = Effect.map(session, (session) => session);
export const signedIn = Effect.asVoid(signIn);
export const signedInWithBrowser = Effect.asVoid(signInWithBrowser);
