import type { GitCommandError } from "@effected/git";
import type { CheckoutFailure, CheckoutFailureKind } from "../../Checkout.js";
import type { CheckoutDefaultBranchError, CheckoutServerUrlError } from "../../CheckoutError.js";

/**
 * One kind for each member of an error union, keyed by its `_tag`: a member the
 * table leaves out is a compile error, so the union cannot grow unclassified.
 *
 * @internal
 */
export type KindTable<E extends { readonly _tag: string }> = { readonly [Tag in E["_tag"]]: CheckoutFailureKind };

/**
 * The kind of each member of {@link CheckoutFailure}, before a
 * `GitCommandError`'s, `CheckoutDefaultBranchError`'s or `CheckoutServerUrlError`'s own fields refine it.
 *
 * @internal
 */
export const kinds: KindTable<CheckoutFailure> = {
	CheckoutRefNotFoundError: "notFound",
	CheckoutDefaultBranchError: "notFound",
	CheckoutCommitMismatchError: "commitMismatch",
	CheckoutAuthError: "auth",
	CheckoutPathError: "options",
	CheckoutUnqualifiedRefPinError: "options",
	CheckoutServerUrlError: "options",
	CheckoutStateKeyInUseError: "options",
	CheckoutUnsafePullRequestError: "options",
	CheckoutGitTooOldError: "runner",
	ActionStateError: "runner",
	ActionEnvironmentError: "runner",
	PlatformError: "runner",
	GitCommandError: "git",
	NotARepositoryError: "git",
	UnknownRefError: "git",
};

/**
 * The kind of a `GitCommandError` whose `access` says why the remote refused
 * it.
 *
 * @internal
 */
export const accessKinds: { readonly [Access in NonNullable<GitCommandError["access"]>]: CheckoutFailureKind } = {
	authentication: "auth",
	"not-found": "notFound",
	unreachable: "git",
};

/**
 * The kind of a `CheckoutDefaultBranchError` with no `access` reading, by its
 * `reason`: a remote that answered and names no `HEAD` is `"notFound"`, and a
 * listing that failed is `"git"`, since nothing says the repository is missing.
 *
 * @internal
 */
export const defaultBranchKinds: { readonly [Reason in CheckoutDefaultBranchError["reason"]]: CheckoutFailureKind } = {
	noHead: "notFound",
	listingFailed: "git",
};

/**
 * The kind of a `CheckoutServerUrlError`, by where the URL came from: the
 * caller's `serverUrl` is `"options"`, the runner's `GITHUB_SERVER_URL` is
 * `"runner"`.
 *
 * @internal
 */
export const serverUrlKinds: { readonly [Origin in CheckoutServerUrlError["origin"]]: CheckoutFailureKind } = {
	option: "options",
	runner: "runner",
};

/**
 * Classifies a checkout failure: {@link kinds} by `_tag`, except that a
 * `GitCommandError` or a `CheckoutDefaultBranchError` carrying an `access`
 * reading takes {@link accessKinds}, a `CheckoutDefaultBranchError`
 * without one takes {@link defaultBranchKinds}, and a `CheckoutServerUrlError`
 * takes {@link serverUrlKinds}.
 *
 * @internal
 */
export const classify = (error: CheckoutFailure): CheckoutFailureKind => {
	if ((error._tag === "GitCommandError" || error._tag === "CheckoutDefaultBranchError") && error.access !== undefined) {
		return accessKinds[error.access];
	}
	if (error._tag === "CheckoutDefaultBranchError") {
		return defaultBranchKinds[error.reason];
	}
	if (error._tag === "CheckoutServerUrlError") {
		return serverUrlKinds[error.origin];
	}
	return kinds[error._tag];
};
