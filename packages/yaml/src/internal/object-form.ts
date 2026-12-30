// Which JavaScript objects have a YAML form. Shared by the two routes a value
// takes into the writer, the value stringifier and `modify`'s lowering, so
// they answer the same for the same object.

/** Whether `value` is a Date that names a moment, and so has an ISO 8601 string. A `Proxy` of a Date has none. */
export function isValidDate(value: object): value is Date {
	if (!(value instanceof Date)) return false;
	try {
		return !Number.isNaN(value.getTime());
	} catch {
		return false;
	}
}

/**
 * Whether `value` is a plain object, which is written as a mapping: one that
 * inherits nothing but `Object.prototype`. An object with a null prototype is
 * plain, and so is `Object.create({})`. An instance of a class is not, and
 * neither is an object that inherits a value: writing its own keys alone would
 * drop what it holds. `Object.prototype` is recognized by its own
 * `isPrototypeOf`, so an object from another realm is plain too.
 */
export function isPlainObject(value: object): boolean {
	for (let proto = Object.getPrototypeOf(value); proto !== null; proto = Object.getPrototypeOf(proto)) {
		if (Object.hasOwn(proto, "isPrototypeOf")) return true;
		if (Reflect.ownKeys(proto).length > 0) return false;
	}
	return true;
}

/** Why `value`, neither plain nor an array nor a valid Date, is refused. */
export function describeUnrepresentable(value: object): string {
	if (value instanceof Date) return "An invalid Date, or a Proxy of a Date, has no YAML representation";
	const name: unknown = Object.getPrototypeOf(value)?.constructor?.name;
	return typeof name === "string" && name !== "" && name !== "Object"
		? `A ${name} object has no YAML representation`
		: "An object that inherits properties has no YAML representation";
}
