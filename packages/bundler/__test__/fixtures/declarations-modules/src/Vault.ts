/**
 * Holds a secret in a private member, so two declarations of it are two types.
 *
 * @public
 */
export class Vault {
	private readonly secret = 1;

	/** Opens a vault. */
	static open(): Vault {
		return new Vault();
	}

	/** Reads the vault's number. */
	static read(vault: Vault): number {
		return vault.secret;
	}
}

/**
 * Reads a vault's number. The index does not export it.
 *
 * @public
 */
export function peek(v: Vault): number {
	return Vault.read(v);
}
