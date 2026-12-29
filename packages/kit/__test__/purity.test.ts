import { builtinModules } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, layer } from "@effect/vitest";
import { SourceBoundary } from "@effected/workspaces/testing";
import { Effect } from "effect";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");

describe("engine purity", () => {
	layer(NodeServices.layer)((it) => {
		it.effect("the scanner still flags and spares what its shipped fixtures say (positive control)", () =>
			Effect.sync(() => assert.deepStrictEqual(SourceBoundary.verifyFixtures(), [])),
		);

		it.effect(
			"no source file reads process, imports a node:, platform or kit module, or writes to stdout or the console, outside the ./node licence",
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
						// The ./node subpath's one licence: StdoutDivert imports node:buffer (a string chunk's encoding).
						// UntrustedText takes the terminal character classes from @effected/source, and ErrorText the
						// cause-chain read from @effected/telemetry, both pure; Exclusive seals its span with it.
						// StdoutDivert's host is structural, so it reads no `process` and the other rules hold there too.
						allowRules: { forbidImports: ["ErrorText.ts", "Exclusive.ts", "StdoutDivert.ts", "UntrustedText.ts"] },
					});
					assert.include(scan.files, "LaunchContext.ts", "the scan read the real tree");
					assert.include(scan.files, "StdoutDivert.ts", "the scan read the ./node module");
					assert.isAbove(scan.files.length, 2);
					assert.deepStrictEqual(scan.allowed, []);
					assert.deepStrictEqual(scan.violations, []);
					assert.deepStrictEqual(
						scan.waived.map((offence) => `${offence.file} ${offence.rule} ${offence.detail}`),
						[
							"ErrorText.ts forbidImports @effected/telemetry/CauseMessage",
							"Exclusive.ts forbidImports @effected/telemetry/SpanSeal",
							"StdoutDivert.ts forbidImports node:buffer",
							"UntrustedText.ts forbidImports @effected/source/TerminalText",
						],
						"the licences waive exactly these four imports",
					);
				}),
		);
	});
});
