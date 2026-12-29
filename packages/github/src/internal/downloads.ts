// The one request of this package that ends on a host GitHub names in a
// response: a download GitHub answers with a redirect to storage. Its bytes are
// bounded and its address is a credential, so it does not go through the public
// request surface, and `WorkflowArtifact` reaches it through this module-private
// carrier, as `GitHubRelease.uploadAsset` reaches the one in `uploads.ts`.

import type * as ResponseBody from "@effected/http/ResponseBody";
import type * as ByteSize from "effect/ByteSize";
import type * as Effect from "effect/Effect";
import type { GitHubError } from "../GitHubError.js";

/** Read the body a route redirects to, refusing one over `limit`. */
export type Download = (
	route: string,
	params: Record<string, unknown>,
	limit: ByteSize.ByteSize,
) => Effect.Effect<Uint8Array, GitHubError | ResponseBody.HttpBodyTooLargeError>;

const DOWNLOAD: unique symbol = Symbol("@effected/github/download");

interface Carrier {
	readonly [DOWNLOAD]?: Download;
}

/** Carry the download on a client's shape, off its public type. */
export const withDownload = <S extends object>(shape: S, download: Download): S =>
	Object.assign(shape, { [DOWNLOAD]: download });

/** The download of a client this package built, or `undefined` for a double. */
export const downloadOf = (client: object): Download | undefined => (client as Carrier)[DOWNLOAD];
