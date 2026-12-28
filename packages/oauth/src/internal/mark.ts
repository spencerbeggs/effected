// What one of this package's objects says of itself to the rest of the package, and to nobody else.
import * as Redacted from "effect/Redacted";

/**
 * A mark under a symbol and not in a table by the object, so that a copy such as `{ ...store }` keeps it. The symbol is a
 * registered one, so that two installed copies of this package read each other's: what it carries is a contract between
 * their versions, and another shape takes a `key` with another number. Redacted, since an issuer may hold a user name and
 * a password.
 */
export const markOf = <A>(key: string, isShape: (value: unknown) => value is A) => {
	const symbol = Symbol.for(key);
	return {
		/** `target` itself, marked with `value`. */
		set: <T extends object>(target: T, value: A): T => Object.assign(target, { [symbol]: Redacted.make(value) }),
		/**
		 * The mark of `target`. Another version may have put it there, so one of another shape counts as none. `target`
		 * itself is the program's own store or client and is trusted: a getter or proxy of it that throws is a defect.
		 */
		get: (target: object): A | undefined => {
			const marked = (target as { readonly [symbol]?: unknown })[symbol];
			if (!Redacted.isRedacted(marked)) return undefined;
			try {
				const value = Redacted.value(marked);
				return isShape(value) ? value : undefined;
			} catch {
				// Wiped, or made by another copy of `effect`, whose values this one does not have.
				return undefined;
			}
		},
	};
};
