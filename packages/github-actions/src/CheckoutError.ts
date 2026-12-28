import { GitCommandError } from "@effected/git";
import * as Schema from "effect/Schema";
import { withOutputTail } from "./internal/outputTail.js";

/**
 * Raised when the runner's git is older than the floor.
 *
 * @public
 */
export class CheckoutGitTooOldError extends Schema.TaggedError<CheckoutGitTooOldError>()("CheckoutGitTooOldError", {
	/** The git version found. */
	found: Schema.String,
	/** The oldest git version supported. */
	required: Schema.String,
}) {
	override get message(): string {
		return `git ${this.found} is older than the ${this.required} a checkout requires`;
	}
}

/**
 * Raised when a privileged event would check out fork pull request code.
 *
 * @public
 */
export class CheckoutUnsafePullRequestError extends Schema.TaggedError<CheckoutUnsafePullRequestError>()(
	"CheckoutUnsafePullRequestError",
	{
		/** The triggering event, such as `pull_request_target`. */
		event: Schema.String,
		/** The repository being checked out. */
		repository: Schema.String,
		/** The ref being checked out. */
		ref: Schema.String,
	},
) {
	override get message(): string {
		return (
			`Refusing to check out fork pull request code from a '${this.event}' workflow. ` +
			`This workflow runs with the base repository's GITHUB_TOKEN, secrets, default-branch ` +
			`cache scope, and runner access. Fetching and executing a fork's code in that trusted ` +
			`context commonly leads to "pwn request" vulnerabilities. To opt in, review the risks ` +
			`at https://gh.io/securely-using-pull_request_target and set 'allow-unsafe-pr-checkout: true' ` +
			`on the checkout.`
		);
	}
}

/**
 * Raised when the requested ref does not exist on the remote.
 *
 * @remarks
 * For a `Default` checkout `ref` is the default branch it resolved to, such as
 * `refs/heads/main`, never `""`.
 *
 * @public
 */
export class CheckoutRefNotFoundError extends Schema.TaggedError<CheckoutRefNotFoundError>()(
	"CheckoutRefNotFoundError",
	{
		/** The ref that was not found, after default-branch resolution. */
		ref: Schema.String,
	},
) {
	override get message(): string {
		return `The ref "${this.ref}" was not found on the remote`;
	}
}

/**
 * Raised when a ref resolved to a different commit than the one pinned.
 *
 * @public
 */
export class CheckoutCommitMismatchError extends Schema.TaggedError<CheckoutCommitMismatchError>()(
	"CheckoutCommitMismatchError",
	{
		/** The ref that was fetched, after default-branch resolution. */
		ref: Schema.String,
		/** The commit the caller pinned. */
		expected: Schema.String,
	},
) {
	override get message(): string {
		return `The ref "${this.ref}" did not resolve to the pinned commit ${this.expected}`;
	}
}

/**
 * Raised when the credentials were refused, by the remote listing, the fetch or the LFS fetch.
 *
 * @remarks
 * Never retried, under the default schedule or a caller's `retry`: the step fails on its first attempt.
 *
 * @public
 */
export class CheckoutAuthError extends Schema.TaggedError<CheckoutAuthError>()("CheckoutAuthError", {
	/** The repository being accessed. */
	repository: Schema.String,
	/** What went wrong, with no secret in it. */
	detail: Schema.String,
}) {
	override get message(): string {
		return `Authentication to ${this.repository} failed: ${this.detail}`;
	}
}

/**
 * Raised when the target path escapes the workspace.
 *
 * @public
 */
export class CheckoutPathError extends Schema.TaggedError<CheckoutPathError>()("CheckoutPathError", {
	/** The path requested. */
	path: Schema.String,
	/** The workspace it must stay within. */
	workspace: Schema.String,
}) {
	override get message(): string {
		return `The checkout path "${this.path}" is outside the workspace "${this.workspace}"`;
	}
}

/** What each `access` reading of a failed listing says in a default-branch error's message. */
const defaultBranchAccess: Readonly<Record<NonNullable<GitCommandError["access"]>, string>> = {
	authentication: "the remote demanded credentials and none were usable",
	"not-found": "the remote repository was not found",
	unreachable: "the remote host could not be reached",
};

/**
 * Raised when the repository's default branch could not be determined.
 *
 * @remarks
 * The default branch is the remote's own `HEAD`, read with `git ls-remote`.
 * Refused credentials fail {@link CheckoutAuthError} instead.
 * {@link Checkout.classify} reads `reason` and `access`: a remote that names
 * no `HEAD`, or answered that the repository does not exist, is
 * `"notFound"`, and any other failed listing, an unreachable host included,
 * is `"git"`.
 *
 * @public
 */
export class CheckoutDefaultBranchError extends Schema.TaggedError<CheckoutDefaultBranchError>()(
	"CheckoutDefaultBranchError",
	{
		/** The repository whose default branch is unknown. */
		repository: Schema.String,
		/**
		 * `noHead`: the remote listed its refs and names no default branch (it has no commits, or its `HEAD` names a
		 * branch that does not exist). `listingFailed`: listing the remote failed, so whether it has a default branch
		 * is unknown; `access` says why when git's stderr did.
		 */
		reason: Schema.Literals(["noHead", "listingFailed"]),
		/**
		 * Why: `the remote names no HEAD` when the remote listed none (it has no commits, or its `HEAD` names a branch
		 * that does not exist), else what git said when listing the remote failed, with no secret in it. Only the first
		 * is in `message`; git's text is rendered by {@link CheckoutDefaultBranchError.messageWithOutput}.
		 */
		detail: Schema.String,
		/**
		 * Why the remote refused the listing, when git's stderr says so: the `access` of the `GitCommandError` the
		 * listing failed with (`"not-found"` or `"unreachable"`; refused credentials fail {@link CheckoutAuthError}
		 * instead). Absent for `noHead`, and for a listing that failed for any other reason.
		 */
		access: GitCommandError.fields.access,
	},
) {
	/**
	 * Names the repository and why, in the kit's own words: `the remote names no HEAD`, or that listing the remote
	 * failed, with `access` read into a phrase when there is one. Never what git printed: that stays on `detail`, which
	 * {@link CheckoutDefaultBranchError.messageWithOutput} adds on request.
	 */
	override get message(): string {
		const about = `Could not determine the default branch of ${this.repository}`;
		if (this.reason === "noHead") return `${about}: ${this.detail}`;
		const failed = `${about}: listing the remote failed`;
		return this.access === undefined ? failed : `${failed}: ${defaultBranchAccess[this.access]}`;
	}

	/**
	 * The `message` followed by the tail of what git printed when listing the remote failed (`detail`, scrubbed of the
	 * checkout's secrets), for a caller that writes the failure to its own log; the `message` alone for `noHead`, whose
	 * `detail` is the kit's own words and already in it.
	 */
	messageWithOutput(): string {
		return this.reason === "noHead" ? this.message : withOutputTail(this.message, this.detail);
	}
}

/**
 * Raised when a `Ref` that is not fully qualified is pinned with `commit`.
 *
 * @remarks
 * An unqualified ref pinned to a commit fetches only the commit, and nothing
 * then names the branch or tag to land on. Pin a branch or tag with `Branch`
 * or `Tag`, or give `Ref` a full `refs/...` name.
 *
 * @public
 */
export class CheckoutUnqualifiedRefPinError extends Schema.TaggedError<CheckoutUnqualifiedRefPinError>()(
	"CheckoutUnqualifiedRefPinError",
	{
		/** The unqualified ref that was pinned. */
		ref: Schema.String,
	},
) {
	override get message(): string {
		return `The ref "${this.ref}" is pinned to a commit but is not fully qualified: pin a branch or tag with Branch or Tag, or name it as refs/...`;
	}
}

/**
 * Raised when a second `"job"` checkout in one action saves its credentials
 * under a state key another checkout of a different path already used.
 *
 * @remarks
 * The runner keeps one value per state key, so the post entry's
 * {@link CheckoutShape.cleanup} would find only the later record and leave the
 * earlier checkout's credentials behind. Give each `"job"` checkout its own
 * `stateKey` and call `cleanup({ stateKey })` for each.
 *
 * @public
 */
export class CheckoutStateKeyInUseError extends Schema.TaggedError<CheckoutStateKeyInUseError>()(
	"CheckoutStateKeyInUseError",
	{
		/** The state key already in use. */
		stateKey: Schema.String,
		/** The path whose credentials it already records. */
		path: Schema.String,
	},
) {
	override get message(): string {
		return `The state key "${this.stateKey}" already records the credentials of the checkout at "${this.path}": give each "job" checkout its own stateKey`;
	}
}

/**
 * Raised when the GitHub server URL is not an absolute `http` or `https` URL.
 *
 * @remarks
 * Checked once, before any git runs, for `serverUrl`, the `github-server-url`
 * input {@link Checkout.fromInputs} reads, and the runner's `GITHUB_SERVER_URL`.
 * A host with no scheme, such as `ghe.example.com`, is refused rather than
 * given `https://`, as the stock checkout action refuses it.
 *
 * @public
 */
export class CheckoutServerUrlError extends Schema.TaggedError<CheckoutServerUrlError>()("CheckoutServerUrlError", {
	/** The server URL as given. */
	serverUrl: Schema.String,
	/**
	 * Where it came from: `option`, the caller's `serverUrl` (which
	 * {@link Checkout.fromInputs} fills from the `github-server-url` input), or
	 * `runner`, the runner's own `GITHUB_SERVER_URL` when no `serverUrl` was
	 * given. {@link Checkout.classify} reads the first as `"options"` and the
	 * second as `"runner"`.
	 */
	origin: Schema.Literals(["option", "runner"]),
	/** Why it was refused. */
	detail: Schema.String,
}) {
	override get message(): string {
		return `The GitHub server URL "${this.serverUrl}" is not valid: ${this.detail}`;
	}
}

/**
 * Anything that can go wrong checking out a repository.
 *
 * @remarks
 * One class per failure, so each member carries exactly the fields its own
 * message needs and `Effect.catchTag` recovers from one without catching the
 * others.
 *
 * @public
 */
export type CheckoutError =
	| CheckoutGitTooOldError
	| CheckoutUnsafePullRequestError
	| CheckoutRefNotFoundError
	| CheckoutCommitMismatchError
	| CheckoutAuthError
	| CheckoutPathError
	| CheckoutDefaultBranchError
	| CheckoutUnqualifiedRefPinError
	| CheckoutStateKeyInUseError
	| CheckoutServerUrlError;
