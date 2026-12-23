// Which sign-in a store or a client is for, so that `Session` can tell two that do not belong together.
import { Redacted } from "effect";

/** What one sign-in is known by. The `resource` is absent where none is asked for. */
interface Named {
	readonly issuer: string;
	readonly clientId: string;
	readonly resource?: string | undefined;
}

const FIELDS = ["issuer", "clientId", "resource"] as const;

/** The three values in the order of {@link FIELDS}. A store's file is named after them, and two are compared by them. */
export const identityOf = ({ issuer, clientId, resource }: Named) => [issuer, clientId, resource ?? null] as const;

type Identity = ReturnType<typeof identityOf>;

/** A symbol and not a table by the object, so that a copy such as `{ ...store }` keeps it. */
const identity = Symbol("@effected/oauth/identity");

/** What may have an identity: the caller's own store has none. */
interface Identified {
	readonly [identity]?: Redacted.Redacted<Identity>;
}

/** `target` itself, marked as the one for `named`. Redacted, since an issuer may hold a user name and a password. */
export const identify = <A extends object>(target: A, named: Named): A =>
	Object.assign(target, { [identity]: Redacted.make(identityOf(named)) });

/** The fields in which `one` and `other` are for different sign-ins: none where either has no identity. */
export const differences = (one: object, other: object): ReadonlyArray<string> => {
	const [a, b] = [one, other].map((each: Identified) => each[identity]);
	if (a === undefined || b === undefined) return [];
	return FIELDS.filter((_, index) => Redacted.value(a)[index] !== Redacted.value(b)[index]);
};
