import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every import specifier in a module, as written. */
const specifiersOf = (file: string): ReadonlyArray<string> => ModuleGraph.specifiers(readFileSync(file, "utf8"));

/** Every module reachable from an entrypoint through relative imports, transitively. */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" }).modules;

describe("root entrypoint", () => {
	it("exports the public surface and nothing from src/internal", async () => {
		const main = await import("../src/index.js");
		assert.deepStrictEqual(Object.keys(main).sort(), [
			"IdTokenClaims",
			"IdentityToken",
			"IdentityTokenError",
			"JoseHeader",
			"Jwk",
			"Jwks",
			"JwksResolver",
			"JwksStore",
			"Jws",
			"Jwt",
			"JwtError",
			"JwtErrorReason",
			"JwtKey",
			"Oidc",
			"RegisteredClaims",
		]);
		const reexported = specifiersOf(resolve(SRC, "index.ts"));
		assert.isTrue(reexported.length > 0);
		assert.deepStrictEqual(
			reexported.filter((specifier) => specifier.includes("internal")),
			[],
		);
	});

	it("the grouped-statics containers are classes whose statics are enumerable and complete", async () => {
		const main = await import("../src/index.js");
		const testing = await import("../src/testing.js");
		const containers = {
			Jws: [main.Jws, ["decodeUnverified", "sign", "verify"]],
			Jwt: [main.Jwt, ["sign", "verify"]],
			JwtKey: [main.JwtKey, ["fromJwk", "fromPkcs8Pem", "generate", "verificationOf"]],
			TestIssuer: [testing.TestIssuer, ["make", "rotate"]],
		} as const;
		for (const [name, [container, members]] of Object.entries(containers)) {
			// the house form for a grouped-statics container is a class, never an object
			assert.strictEqual(typeof container, "function", name);
			assert.deepStrictEqual(Object.keys(container).sort(), [...members], name);
			for (const member of members) {
				assert.strictEqual(
					typeof (container as unknown as Record<string, unknown>)[member],
					"function",
					`${name}.${member}`,
				);
			}
		}
		// Jwt.sign is Jws.sign under the JWT name, not a second implementation
		assert.strictEqual(main.Jwt.sign, main.Jws.sign);
	});

	it("reaches every module and no node: import, so it runs on workerd", () => {
		const reachable = new Set([
			...reachableFrom(resolve(SRC, "index.ts")),
			...reachableFrom(resolve(SRC, "testing.ts")),
		]);
		assert.isTrue([...reachable].some((file) => file.endsWith("testing.ts")));
		// positive control: the walker resolves through to the internal modules
		assert.isTrue([...reachable].some((file) => file.endsWith("internal/jose.ts")));
		assert.isTrue([...reachable].some((file) => file.endsWith("JwksResolver.ts")));
		const nodeImports = [...reachable].flatMap((file) =>
			specifiersOf(file)
				.filter((specifier) => specifier.startsWith("node:"))
				.map((specifier) => `${file}: ${specifier}`),
		);
		assert.deepStrictEqual(nodeImports, []);
	});

	it("the walker sees a node: import in every import form", () => {
		assert.include(specifiersOf(fileURLToPath(import.meta.url)), "node:fs");
		const fixture = [
			'import "node:side-effect";',
			"import 'node:single-quoted';",
			'const lazy = await import("node:dynamic");',
			'export { thing } from "node:reexport";',
			'import type { T } from "node:type-only";',
		].join("\n");
		assert.deepStrictEqual([...ModuleGraph.specifiers(fixture)].sort(), [
			"node:dynamic",
			"node:reexport",
			"node:side-effect",
			"node:single-quoted",
			"node:type-only",
		]);
	});
});
