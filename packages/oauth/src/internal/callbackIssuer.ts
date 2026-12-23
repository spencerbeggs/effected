// Which issuer a client's callback must come from, for whoever receives it.
import { markOf } from "./mark.js";

type Expected = readonly [issuer: string, required: boolean];

/** The issuer of a client, and whether that issuer names itself in each callback. */
export const callbackIssuer = markOf(
	"@effected/oauth/callback-issuer/1",
	(value): value is Expected =>
		Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && typeof value[1] === "boolean",
);
