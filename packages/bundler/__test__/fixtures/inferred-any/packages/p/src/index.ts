import { make } from "@fixture/a";

/**
 * Inferred from a sibling's return type its entry point does not export: the declaration pass cannot name it.
 *
 * @public
 */
export const made = make();

/**
 * Inferred the same way, from a function's return.
 *
 * @public
 */
export function remake() {
	return make();
}

/**
 * Annotated `any` on purpose: the source says `any`, so the declaration is not a loss.
 *
 * @public
 */
// biome-ignore lint/suspicious/noExplicitAny: the fixture's explicit-any export
export const deliberate: any = make();
