import { Vault } from "./Vault.js";

/**
 * A vault for a test.
 *
 * @public
 */
export function fakeVault(): Vault {
	return Vault.open();
}
