// The keys of every converted module, and the strings of the public surface that programs match on, each pinned whole.
import { assert, describe, it } from "@effect/vitest";
import { Redacted, Schema } from "effect";
import * as Index from "../src/index.js";
import * as internalErrors from "../src/internal/oauthError.js";
import * as internalTokenSet from "../src/internal/tokenSet.js";
import { BrowserError, CallbackError, SignInRequiredError, TokenStoreError } from "../src/node.js";
import * as OAuthClient from "../src/OAuthClient.js";
import * as OAuthMetadata from "../src/OAuthMetadata.js";
import * as Pkce from "../src/Pkce.js";
import * as TokenSet from "../src/TokenSet.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("module keys", () => {
	// `OAuthClient.OAuthClient`, `OAuthMetadata.Endpoints`, `Pkce.Pair` and `TokenSet.Stored` are types, and no keys.
	for (const [name, module, listed, expected] of [
		[
			"OAuthClient",
			OAuthClient,
			Index.OAuthClient,
			["OAuthExpiredError", "OAuthRequestFailedError", "OAuthSaveFailedError", "callbackIssuer", "make"],
		],
		["OAuthMetadata", OAuthMetadata, Index.OAuthMetadata, ["OAuthMetadataError", "discover"]],
		["Pkce", Pkce, Index.Pkce, ["challengeOf", "make", "makeState"]],
		["TokenSet", TokenSet, Index.TokenSet, ["FromStored", "TokenSet", "isExpired"]],
	] as const) {
		it(name, () => {
			assert.deepStrictEqual(keys(module), expected);
			assert.deepStrictEqual(keys(listed), expected);
		});
	}

	it("the index lists the four modules", () => {
		assert.deepStrictEqual(keys(Index), ["OAuthClient", "OAuthMetadata", "Pkce", "TokenSet"]);
	});
});

describe("a part that src/internal declares is one value however it is reached", () => {
	for (const [name, parts] of [
		[
			"OAuthRequestFailedError",
			[
				internalErrors.OAuthRequestFailedError,
				OAuthClient.OAuthRequestFailedError,
				Index.OAuthClient.OAuthRequestFailedError,
			],
		],
		[
			"OAuthMetadataError",
			[internalErrors.OAuthMetadataError, OAuthMetadata.OAuthMetadataError, Index.OAuthMetadata.OAuthMetadataError],
		],
		["TokenSet", [internalTokenSet.TokenSet, TokenSet.TokenSet, Index.TokenSet.TokenSet]],
		["FromStored", [internalTokenSet.FromStored, TokenSet.FromStored, Index.TokenSet.FromStored]],
	] as const) {
		it(name, () => {
			const [declared, ...others] = parts;
			assert.isDefined(declared);
			for (const other of others) assert.strictEqual<unknown>(other, declared);
		});
	}
});

it("the token set's identifier is the one stored schemas and errors hold", () => {
	assert.strictEqual(TokenSet.TokenSet.identifier, "@effected/oauth/TokenSet");
});

// Never called: the compiler alone reads it.
export const storedIsNoCodec = () =>
	// @ts-expect-error `Stored` is the type of what `FromStored` writes, and no value.
	Schema.fromJsonString(TokenSet.Stored);

const message = "what happened";

describe("an error's tag is its class's name and its schema's identifier", () => {
	for (const [name, schema, error] of [
		["OAuthExpiredError", OAuthClient.OAuthExpiredError, OAuthClient.OAuthExpiredError.make({ message })],
		[
			"OAuthRequestFailedError",
			OAuthClient.OAuthRequestFailedError,
			OAuthClient.OAuthRequestFailedError.make({ operation: "refresh", reason: "not_sent", message }),
		],
		[
			"OAuthSaveFailedError",
			OAuthClient.OAuthSaveFailedError,
			OAuthClient.OAuthSaveFailedError.make({
				tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make("test-access") }),
				cause: "disk full",
				message,
			}),
		],
		[
			"OAuthMetadataError",
			OAuthMetadata.OAuthMetadataError,
			OAuthMetadata.OAuthMetadataError.make({ issuer: "https://issuer.example.com", reason: "refused", message }),
		],
		["BrowserError", BrowserError, BrowserError.make({ reason: "not_opened", message })],
		["CallbackError", CallbackError, CallbackError.make({ reason: "timeout", message })],
		["SignInRequiredError", SignInRequiredError, SignInRequiredError.make({ reason: "none", message })],
		["TokenStoreError", TokenStoreError, TokenStoreError.make({ reason: "io", message })],
	] as const) {
		it(name, () => {
			assert.strictEqual<string>(error._tag, name);
			assert.strictEqual(error.name, name);
			assert.strictEqual(schema.name, name);
			assert.strictEqual(schema.identifier, name);
		});
	}
});
