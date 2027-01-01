import { builtinModules } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, layer } from "@effect/vitest";
import { SourceBoundary } from "@effected/workspaces/testing";
import { Effect } from "effect";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

describe("lsp boundary", () => {
	layer(NodeServices.layer)((it) => {
		it.effect("the scanner still flags and spares what its shipped fixtures say (positive control)", () =>
			Effect.sync(() => assert.deepStrictEqual(SourceBoundary.verifyFixtures(), [])),
		);

		it.effect(
			"no source file reads process, writes to stdout or the console, or imports a node:, platform or kit module",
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
						// The modules that open spans take the kit's telemetry helpers, a pure package on `effect` alone.
						allowRules: { forbidImports: ["LspFrame.ts", "LspTrace.ts", "testing/LspProbe.ts"] },
					});
					assert.include(scan.files, "testing/LspProbe.ts", "the scan read the real tree");
					assert.isAbove(scan.files.length, 2);
					assert.deepStrictEqual(scan.allowed, []);
					assert.deepStrictEqual(scan.violations, []);
					assert.deepStrictEqual(
						scan.waived.map((offence) => `${offence.file} ${offence.rule} ${offence.detail}`),
						[
							"LspFrame.ts forbidImports @effected/telemetry/SpanSeal",
							"LspTrace.ts forbidImports @effected/telemetry/ErrorType",
							"LspTrace.ts forbidImports @effected/telemetry/SpanSeal",
							"testing/LspProbe.ts forbidImports @effected/telemetry/SpanVeil",
						],
						"the licences waive exactly these four imports",
					);
				}),
		);
	});
});
