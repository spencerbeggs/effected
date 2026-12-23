import { Hash, Result } from "effect";
import type { PermissionLevel } from "../TokenPermissions.js";

/** The fields of a token request that narrow the token. */
export interface TokenScopeFields {
	readonly permissions?: Readonly<Record<string, PermissionLevel>> | undefined;
	readonly repositories?: ReadonlyArray<string> | undefined;
	readonly repositoryIds?: ReadonlyArray<number> | undefined;
}

/** What GitHub's token route takes to narrow a token. A field that was not asked for is absent. */
export interface TokenScopeBody {
	readonly permissions?: Record<string, PermissionLevel>;
	readonly repositories?: Array<string>;
	readonly repository_ids?: Array<number>;
}

/**
 * The body that asks GitHub for the scope, or why the scope is refused.
 *
 * @remarks
 * GitHub does not say what an empty permission map or an empty repository list means, so it could widen the token
 * to everything the installation has. It is refused rather than sent.
 */
export const scopeBody = (fields: TokenScopeFields): Result.Result<TokenScopeBody, string> => {
	const { repositories, repositoryIds } = fields;
	// `JSON.stringify` drops a key whose value is undefined, so it is dropped here, before the check for an empty map.
	const permissions =
		fields.permissions === undefined
			? undefined
			: Object.entries(fields.permissions).filter(([, level]) => level !== undefined);
	if (permissions?.length === 0) return Result.fail(emptyField("permissions"));
	if (repositories?.length === 0) return Result.fail(emptyField("repositories"));
	if (repositoryIds?.length === 0) return Result.fail(emptyField("repositoryIds"));
	if (repositories !== undefined && repositoryIds !== undefined) {
		return Result.fail("name the repositories in repositories or in repositoryIds, not in both");
	}
	return Result.succeed({
		...(permissions !== undefined ? { permissions: Object.fromEntries(permissions) } : {}),
		...(repositories !== undefined ? { repositories: [...repositories] } : {}),
		...(repositoryIds !== undefined ? { repository_ids: [...repositoryIds] } : {}),
	});
};

const emptyField = (field: keyof TokenScopeFields): string =>
	`${field} is empty; leave it out to ask for everything the installation has`;

/**
 * One text per scope, or `undefined` for a token that is not narrowed.
 *
 * @remarks
 * Two bodies have the same text exactly when they ask for the same scope: order and duplicates do not matter, and
 * repository names compare without case. It is JSON, so no name can pass for a separator.
 */
export const canonicalScope = ({ permissions, repositories, repository_ids }: TokenScopeBody): string | undefined =>
	permissions === undefined && repositories === undefined && repository_ids === undefined
		? undefined
		: JSON.stringify({
				permissions: permissions && Object.entries(permissions).sort(([a], [b]) => (a < b ? -1 : 1)),
				repositories: repositories && [...new Set(repositories.map(asciiLowerCase))].sort(),
				repositoryIds: repository_ids && [...new Set(repository_ids)].sort((a, b) => a - b),
			});

/** A repository name has ASCII letters only. `toLowerCase` would also fold others onto them, such as the Kelvin sign. */
const asciiLowerCase = (name: string): string => name.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

/**
 * The key an installation token is stored under: the installation id in decimal, and for a narrowed token a colon
 * and 16 hexadecimal digits of its scope.
 *
 * @remarks
 * The digits are not a cryptographic digest, so two scopes can have the same key. The reader compares the whole
 * scope stored with the token, which makes that a miss. `Hash.string` is djb2, where two adjacent characters often
 * make up for each other; hashing the text in both directions separates such names.
 */
export const storeKey = (installationId: number, scope: string | undefined): string =>
	scope === undefined
		? String(installationId)
		: `${installationId}:${hex(Hash.string(scope))}${hex(Hash.string(scope.split("").reverse().join("")))}`;

const hex = (hash: number): string => (hash >>> 0).toString(16).padStart(8, "0");
