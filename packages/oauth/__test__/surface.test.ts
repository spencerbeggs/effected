// The strings of the public surface that programs match on, each pinned whole.
import { assert, describe, it } from "@effect/vitest";
import { Redacted } from "effect";
import {
	OAuthExpiredError,
	OAuthMetadataError,
	OAuthRequestFailedError,
	OAuthSaveFailedError,
	TokenSet,
} from "../src/index.js";
import { BrowserError, CallbackError, SignInRequiredError, TokenStoreError } from "../src/node.js";

const message = "what happened";

describe("an error's tag is its class's name and its schema's identifier", () => {
	for (const [name, schema, error] of [
		["OAuthExpiredError", OAuthExpiredError, OAuthExpiredError.make({ message })],
		[
			"OAuthRequestFailedError",
			OAuthRequestFailedError,
			OAuthRequestFailedError.make({ operation: "refresh", reason: "not_sent", message }),
		],
		[
			"OAuthSaveFailedError",
			OAuthSaveFailedError,
			OAuthSaveFailedError.make({
				tokens: TokenSet.make({ accessToken: Redacted.make("test-access") }),
				cause: "disk full",
				message,
			}),
		],
		[
			"OAuthMetadataError",
			OAuthMetadataError,
			OAuthMetadataError.make({ issuer: "https://issuer.example.com", reason: "refused", message }),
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
