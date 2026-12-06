import type { Hidden } from "./hidden.js";

/**
 * Returns a shape this package's entry point does not export.
 *
 * @public
 */
export function make(): Hidden {
	return { value: 1 };
}
