/**
 * A shape the sibling returns but its entry point never exports, so a consumer cannot name it.
 *
 * @public
 */
export interface Hidden {
	readonly value: number;
}
