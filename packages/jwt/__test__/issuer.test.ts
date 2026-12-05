import { assert, describe, it } from "@effect/vitest";
import { issuerAttribute } from "../src/internal/issuer.js";

describe("issuerAttribute", () => {
	it("strips userinfo, query and fragment from a URL with a host", () => {
		assert.strictEqual(issuerAttribute("https://u:tok@issuer.example/x?y=1#f"), "https://issuer.example/x");
	});

	it("records a value URL cannot parse as unparsable", () => {
		assert.strictEqual(issuerAttribute("not a url"), "(unparsable)");
	});

	it("records an issuer with no host, such as an opaque path holding a credential, as unparsable", () => {
		assert.strictEqual(issuerAttribute("x:u:tok@h/p"), "(unparsable)");
	});
});
