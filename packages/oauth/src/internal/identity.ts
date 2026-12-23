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

/**
 * A symbol and not a table by the object, so that a copy such as `{ ...store }` keeps it. A registered one, so that two
 * installed copies of this package read each other's: what it carries is a contract between their versions, and another
 * shape takes another number.
 */
const identity = Symbol.for("@effected/oauth/identity/1");

/** What may have an identity: the caller's own store has none. */
interface Identified {
	readonly [identity]?: unknown;
}

/** `target` itself, marked as the one for `named`. Redacted, since an issuer may hold a user name and a password. */
export const identify = <A extends object>(target: A, named: Named): A =>
	Object.assign(target, { [identity]: Redacted.make(identityOf(named)) });

const isText = (value: unknown): value is string => typeof value === "string";

const isIdentity = (value: unknown): value is Identity =>
	Array.isArray(value) &&
	value.length === FIELDS.length &&
	isText(value[0]) &&
	isText(value[1]) &&
	(value[2] === null || isText(value[2]));

/** The identity of `target`. Another version may have put it there, so one of another shape counts as none. */
const read = (target: Identified): Identity | undefined => {
	const marked = target[identity];
	if (!Redacted.isRedacted(marked)) return undefined;
	try {
		const value = Redacted.value(marked);
		return isIdentity(value) ? value : undefined;
	} catch {
		// Wiped, or made by another copy of `effect`, whose values this one does not have.
		return undefined;
	}
};

/** The fields in which `one` and `other` are for different sign-ins: none where either has no identity. */
export const differences = (one: object, other: object): ReadonlyArray<string> => {
	const [a, b] = [read(one), read(other)];
	if (a === undefined || b === undefined) return [];
	return FIELDS.filter((_, index) => a[index] !== b[index]);
};
