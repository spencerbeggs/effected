// The ./testing entry's built declarations name the root's `Git` and `GitShape`, never a copy of them: a consumer
// passes the root's service to a recorder and provides what the recorder answers. The build setup in the root vitest
// config refreshes what this reads.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { BuiltDeclarations } from "@effected/testing/declarations";

const BUILT = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "prod", "npm", "pkg");
const ENTRY = "testing.d.ts";
/** The module `./testing` re-exports. */
const FIXTURE = "testing/GitFixture.d.ts";

describe("the built ./testing declarations", () => {
	const files = BuiltDeclarations.files(BUILT);
	const built = BuiltDeclarations.of(files);

	it("export exactly the testing surface, every declaration release-tagged", () => {
		assert.deepStrictEqual(built.exportsOf(ENTRY), [
			"GitCall",
			"GitEnvOverOptions",
			"GitFaultHandlers",
			"GitFaults",
			"GitFixture",
			"GitFixtureError",
			"GitFixtureIsolatedOptions",
			"GitFixtureLayerOptions",
			"GitFixtureOptions",
			"GitRecorder",
			"GitRecorderOptions",
			"GitSpawn",
			"GitSpawnConfig",
			"LocalRemote",
			"LocalRemotePushOptions",
			"MakeRemoteOptions",
			"NetworkRemote",
			"OutsideRepository",
			"RecordSpawnsOptions",
		]);
		assert.deepStrictEqual(built.untaggedBy(ENTRY, "public"), []);
	});

	it("name nothing a consumer cannot import", () => {
		assert.deepStrictEqual(built.forgottenBy(ENTRY), []);
	});

	it("leave Git and GitShape declared once, in the root's module", () => {
		for (const name of ["Git", "GitShape"]) {
			assert.deepStrictEqual(built.filesDeclaring(name), ["Git.d.ts"], name);
			assert.deepStrictEqual(built.declarationOf("index.d.ts", name), ["Git.d.ts"], name);
		}
	});

	it("give a consumer the root's Git from a recorder", () => {
		const consumer = (layered: string): ReadonlyArray<string> =>
			BuiltDeclarations.typeErrors(
				BUILT,
				`import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import type { Layer } from "effect";
export const recorded: Layer.Layer<${layered}, never, Git> = GitFixture.recorder().layer;
`,
			);
		assert.deepStrictEqual(consumer("Git"), []);
		assert.match(consumer("string").join("\n"), /not assignable/, "live control: another service is refused");
	});

	it("mutation control: a type no entry exports, a copy of Git, an extra export and a lost tag are each reported", () => {
		const fixture = files[FIXTURE] ?? "";
		const mutated = (text: string) => BuiltDeclarations.of({ ...files, [FIXTURE]: text });
		const leak = "\ninterface Leaked {}\n/** @public */\nexport interface GitCall { readonly leaked: Leaked }\n";
		assert.deepStrictEqual(mutated(`${fixture}${leak}`).forgottenBy(ENTRY), [`Leaked (${FIXTURE})`]);
		const copied = mutated(`${fixture}\ndeclare class Git {}\n`);
		assert.deepStrictEqual(copied.filesDeclaring("Git"), ["Git.d.ts", FIXTURE]);
		const extra = BuiltDeclarations.of({ ...files, [ENTRY]: `${files[ENTRY]}\nexport declare const extra: number;` });
		assert.include(extra.exportsOf(ENTRY), "extra");
		assert.deepStrictEqual(extra.untaggedBy(ENTRY), ["extra"]);
	});
});
