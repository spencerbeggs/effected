import { readFile, writeFile } from "node:fs/promises";
import { Effect } from "effect";
import type { FileBlobTransfer } from "../../src/index.js";
import { BlobTransferError } from "../../src/index.js";

/**
 * A transport that keeps whole files in memory.
 *
 * @remarks
 * Real bytes, not a recorded call: the round-trip test saves through `tar`,
 * deletes the originals and restores them, so what this map holds has to be an
 * archive a real `tar` will accept.
 */
export const fileTransfer = () => {
	const blobs = new Map<string, Uint8Array>();
	const transfer: FileBlobTransfer = {
		uploadFile: (url, file) =>
			Effect.tryPromise({
				try: async () => {
					blobs.set(url, new Uint8Array(await readFile(file)));
				},
				catch: (cause) => new BlobTransferError({ reason: "uploadFailed", cause }),
			}),
		downloadToFile: (url, file) =>
			Effect.tryPromise({
				try: async () => {
					const found = blobs.get(url);
					if (found === undefined) {
						throw new Error(`nothing was uploaded to ${url}`);
					}
					await writeFile(file, found);
				},
				catch: (cause) => new BlobTransferError({ reason: "downloadFailed", cause }),
			}),
	};
	return { blobs, transfer };
};
