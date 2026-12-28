// The ./node entry's built declarations name the root's `NpmConfig`, never a copy of it: a consumer passes the config
// it loaded through the root to the transport. The build setup in the root vitest config refreshes what this reads.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { BuiltDeclarations } from "@effected/testing/declarations";

const BUILT = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "prod", "npm", "pkg");
const ENTRY = "node.d.ts";
/** The module that declares the client `./node` re-exports. */
const CLIENT = "NpmHttpClient.d.ts";

describe("the built ./node declarations", () => {
	const files = BuiltDeclarations.files(BUILT);
	const built = BuiltDeclarations.of(files);

	it("export exactly the node surface, every declaration release-tagged", () => {
		assert.deepStrictEqual(built.exportsOf(ENTRY), ["NpmHttpClient", "NpmHttpClientOptions", "NpmTransportError"]);
		assert.deepStrictEqual(built.untaggedBy(ENTRY, "public"), []);
	});

	it("name nothing a consumer cannot import", () => {
		assert.deepStrictEqual(built.forgottenBy(ENTRY), []);
	});

	it("leave NpmConfig declared once, in the root's module", () => {
		assert.deepStrictEqual(built.filesDeclaring("NpmConfig"), ["NpmConfig.d.ts"]);
		assert.deepStrictEqual(built.declarationOf("index.d.ts", "NpmConfig"), ["NpmConfig.d.ts"]);
	});

	it("take the root's NpmConfig from a consumer", () => {
		const consumer = (config: string): ReadonlyArray<string> =>
			BuiltDeclarations.typeErrors(
				BUILT,
				`import type { NpmConfig } from "@effected/npm";
import { NpmHttpClient } from "@effected/npm/node";
export const connect = (config: ${config}) => NpmHttpClient.layer(config, { packageManager: "pnpm" });
`,
			);
		assert.deepStrictEqual(consumer("NpmConfig"), []);
		assert.match(consumer("string").join("\n"), /not assignable/, "live control: anything else is refused");
	});

	it("mutation control: a type no entry exports, a copy of NpmConfig, an extra export and a lost tag are reported", () => {
		const client = files[CLIENT] ?? "";
		const mutated = (text: string) => BuiltDeclarations.of({ ...files, [CLIENT]: text });
		const leak = "\ninterface Leaked {}\nexport interface NpmHttpClientOptions { readonly leaked: Leaked }\n";
		const leaked = mutated(`${client}${leak}`);
		assert.deepStrictEqual(leaked.forgottenBy(ENTRY), [`Leaked (${CLIENT})`]);
		assert.deepStrictEqual(leaked.untaggedBy(ENTRY), ["NpmHttpClientOptions"], "its second declaration has no tag");
		const copied = mutated(`${client}\ndeclare class NpmConfig {}\n`);
		assert.deepStrictEqual(copied.filesDeclaring("NpmConfig"), ["NpmConfig.d.ts", CLIENT]);
		const extra = BuiltDeclarations.of({ ...files, [ENTRY]: `${files[ENTRY]}\nexport declare const extra: number;` });
		assert.include(extra.exportsOf(ENTRY), "extra");
	});
});
