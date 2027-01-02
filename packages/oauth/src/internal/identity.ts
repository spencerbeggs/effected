// Which sign-in a store or a client is for, so that `Session` can tell two that do not belong together.
import * as Predicate from "effect/Predicate";
import { markOf } from "./mark.js";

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

const isIdentity = (value: unknown): value is Identity =>
	Array.isArray(value) &&
	value.length === FIELDS.length &&
	Predicate.isString(value[0]) &&
	Predicate.isString(value[1]) &&
	(value[2] === null || Predicate.isString(value[2]));

const identity = markOf("@effected/oauth/identity/1", isIdentity);

/** `target` itself, marked as the one for `named`. */
export const identify = <A extends object>(target: A, named: Named): A => identity.set(target, identityOf(named));

/** The fields in which `one` and `other` are for different sign-ins: none where either has no identity. */
export const differences = (one: object, other: object): ReadonlyArray<string> => {
	const [a, b] = [identity.get(one), identity.get(other)];
	if (a === undefined || b === undefined) return [];
	return FIELDS.filter((_, index) => a[index] !== b[index]);
};
