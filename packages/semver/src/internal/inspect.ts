// How Node prints this package's values: `util.inspect` and `console.log` show
// the string form instead of the fields.
//
// The method lives here, and not in each class body, because its key is
// computed: esbuild keeps an unused class that has a computed member key,
// with everything the class uses.

/** The key Node's `util.inspect` looks a custom printer up by. */
const customInspect = Symbol.for("nodejs.util.inspect.custom");

/**
 * Give the instances of `Base`, and of every class that extends it, an inspect
 * method that answers their `toString()`. Mark the call `@__PURE__`: it only
 * touches the class it is handed, so it can go when that class is unused.
 */
export const inspectAsString = <C extends { readonly prototype: object }>(Base: C): C => {
	Object.defineProperty(Base.prototype, customInspect, {
		value(this: object): string {
			return this.toString();
		},
		writable: true,
		configurable: true,
	});
	return Base;
};
