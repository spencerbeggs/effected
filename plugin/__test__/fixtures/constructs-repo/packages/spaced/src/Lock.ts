/**
 * Holding a file against other processes.
 *
 * @packageDocumentation
 */

/**
 * A lock file's holder.
 *
 * @public
 */
export interface Lock {
	/** Whether it is held. */
	readonly held: boolean;
}

/**
 * Takes a lock.
 *
 * @public
 */
export const acquire = (): Lock => ({ held: true });
