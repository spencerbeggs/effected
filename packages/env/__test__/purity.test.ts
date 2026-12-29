import { builtinModules } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, layer } from "@effect/vitest";
import { SourceBoundary } from "@effected/workspaces/testing";
import { Effect } from "effect";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

describe("env purity", () => {
	layer(NodeServices.layer)((it) => {
		it.effect("the scanner still flags and spares what its shipped fixtures say (positive control)", () =>
			Effect.sync(() => assert.deepStrictEqual(SourceBoundary.verifyFixtures(), [])),
		);

		it.effect(
			"no source file reads process, imports a node:, platform or kit module, or writes to stdout or the console",
			() =>
				Effect.gen(function* () {
					const scan = yield* SourceBoundary.scan({
						root: SRC,
						rules: [
							"process",
							"node:process",
							"stdout-write",
							"console",
							SourceBoundary.platformFree(builtinModules),
							{ forbidImports: ["@effected/*"] },
						],
						// The modules that open spans seal them with @effected/telemetry, a pure package on `effect` alone.
						allowRules: { forbidImports: ["InnermostAgent.ts", "ShellExports.ts"] },
					});
					assert.include(scan.files, "RuntimeEnv.ts", "the scan read the real tree");
					assert.include(scan.files, "internal/colorDepth.ts", "the scan recurses into internal/");
					assert.isAbove(scan.files.length, 8);
					assert.deepStrictEqual(scan.allowed, []);
					assert.deepStrictEqual(scan.violations, []);
					assert.deepStrictEqual(
						scan.waived.map((offence) => `${offence.file} ${offence.rule} ${offence.detail}`),
						[
							"InnermostAgent.ts forbidImports @effected/telemetry/SpanSeal",
							"ShellExports.ts forbidImports @effected/telemetry/SpanSeal",
						],
						"the licences waive exactly these two imports",
					);
				}),
		);
	});
});
