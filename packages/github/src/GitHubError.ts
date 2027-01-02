/**
 * The one error every REST call fails with, the values it is read by, and the functions that build it and match on it.
 *
 * @packageDocumentation
 */

export {
	GitHubError,
	Kind,
	ValidationCode,
	ValidationEntry,
	alreadyExists,
	decodeFailed,
	fromResponse,
	hasKind,
	hasValidationCode,
	isBadCredentials,
	notFound,
	refused,
	rejected,
} from "./internal/githubError.js";
