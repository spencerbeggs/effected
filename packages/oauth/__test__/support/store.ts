// One machine for the store's tests: a disk and a keychain in memory, and the stores on them.
import type { MemoryFileSystemOptions, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Context, Effect, Layer, Path, Redacted } from "effect";
import { Aead, Digest, SecureRandom } from "effect/crypto";
import { Platform } from "../../src/internal/platform.js";
import type { SignInRecord, TokenStoreOptions } from "../../src/node.js";
import { TokenStore } from "../../src/node.js";
import { CLIENT_ID, ISSUER, held } from "./client.js";
import { fakeKeychain } from "./keychain.js";

export const DIRECTORY = "/home/person/.local/share/example";
export const OPTIONS: TokenStoreOptions = { directory: DIRECTORY, issuer: ISSUER, clientId: CLIENT_ID };

/** SHA-256 of `["https://issuer.example.com","example-client",null]`, by `shasum -a 256`. */
export const DIGEST = "d83e99f275af24c7f3e1b1c775128eba";
export const FILE = `${DIRECTORY}/${DIGEST}.json`;

export const RECORD: SignInRecord = { tokens: held };
export const PENDING: SignInRecord = {
	tokens: held,
	pending: { id: "refresh-1", sentAt: 1_700_000_000_000, resent: true },
};

/** A record as plain data, secrets included, so that two can be compared. */
export const plainOf = ({ tokens, pending }: SignInRecord) => ({
	accessToken: Redacted.value(tokens.accessToken),
	refreshToken: tokens.refreshToken === undefined ? undefined : Redacted.value(tokens.refreshToken),
	expiresAt: tokens.expiresAt,
	scope: tokens.scope,
	pending,
});

export const Crypto = Layer.mergeAll(
	Digest.layerWebCrypto,
	Aead.layerWebCrypto.pipe(Layer.provideMerge(SecureRandom.layerWebCrypto)),
);

export type FileLayer = "layer" | "layerFile" | "layerKeychain";

export const makeMachine = (
	platform = "linux",
	seed: MemoryFileSystemSeed = {},
	options?: Omit<MemoryFileSystemOptions, "root">,
) =>
	Effect.gen(function* () {
		const disk = yield* MemoryFileSystem.makeHandle(seed, options);
		const keychain = fakeKeychain();
		const services = Layer.mergeAll(disk.layer, Path.layer, keychain.layer, Crypto);
		/** A new store, as another process would make it. */
		const store = (layer: FileLayer, over: Partial<TokenStoreOptions> = {}) =>
			Layer.build(TokenStore[layer]({ ...OPTIONS, ...over }).pipe(Layer.provide(services))).pipe(
				Effect.map((built) => Context.get(built, TokenStore)),
				Effect.provideService(Platform, platform),
			);
		const modeOf = (path: string) => Effect.map(disk.fileSystem.lstat(path), ({ mode }) => mode & 0o777);
		return { disk, keychain, store, modeOf };
	});
