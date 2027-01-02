// Which issuer a client's callback must come from, for whoever receives it.
import * as Option from "effect/Option";
import type { CallbackIssuer } from "../OAuthClient.js";
import { markOf } from "./mark.js";

type Expected = readonly [issuer: string, required: boolean];

const mark = markOf(
	"@effected/oauth/callback-issuer/1",
	(value): value is Expected =>
		Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && typeof value[1] === "boolean",
);

/** `client` itself, marked with its issuer and whether that issuer names itself in each callback. */
export const expectIssuer = <A extends object>(client: A, issuer: string, required: boolean): A =>
	mark.set(client, [issuer, required]);

/** What `client`'s callback is checked against: none where the client has no mark that can be read. */
export const callbackIssuerOf = (client: object): Option.Option<CallbackIssuer> =>
	Option.map(Option.fromUndefinedOr(mark.get(client)), ([issuer, issuerRequired]) => ({ issuer, issuerRequired }));
