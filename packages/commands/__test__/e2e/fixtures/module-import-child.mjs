// What the runtime's own module cache does under ModuleImport (ModuleImport.e2e.test.ts).
// Imports the package's build, in a Node process of its own: under Vitest a dynamic import
// goes through Vite's module runner, not Node's loader. It is ModuleImport's own module
// rather than the entry. The build reaches a workspace sibling's TypeScript source, so the
// test starts this with `SourceProcess.register`. argv: <dir>.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";
import * as ModuleImport from "../../../dist/prod/npm/pkg/ModuleImport.js";

const [dir] = process.argv.slice(2);
const write = (name, text) => writeFileSync(join(dir, name), text);
const load = (name, digest, options = {}) =>
	Effect.runPromise(
		ModuleImport.versioned(join(dir, name), { digest, ...options }).pipe(
			Effect.map((namespace) => namespace.default),
			Effect.catch((error) => Effect.succeed(error.reason ?? error._tag)),
			Effect.provide(NodeServices.layer),
		),
	);
const answers = {};

write("esm.mjs", "export default 'one'");
answers.first = await load("esm.mjs", "1");
write("esm.mjs", "export default 'two'");
answers.sameDigest = await load("esm.mjs", "1");
answers.newDigest = await load("esm.mjs", "2");
answers.overCap = await load("esm.mjs", "3", { maxVersions: 2 });

write("dependency.mjs", "export default 'old'");
write("parent.mjs", "export { default } from './dependency.mjs'");
await load("parent.mjs", "1");
write("dependency.mjs", "export default 'new'");
answers.dependencyUnderNewDigest = await load("parent.mjs", "2");

write("common.cjs", "module.exports = 'old'");
await load("common.cjs", "1");
write("common.cjs", "module.exports = 'new'");
answers.commonJsUnderNewDigest = await load("common.cjs", "2");

write("throws.mjs", "globalThis.runs = (globalThis.runs ?? 0) + 1; throw new Error('boom')");
answers.throws = [await load("throws.mjs", "1"), await load("throws.mjs", "1"), globalThis.runs];

write("needs.mjs", "export { default } from './late.mjs'");
rmSync(join(dir, "late.mjs"), { force: true });
const missing = await load("needs.mjs", "1");
write("late.mjs", "export default 'late'");
answers.missingDependency = [missing, await load("needs.mjs", "1", { maxVersions: 1 })];

write("slow.mjs", "await new Promise((r) => setTimeout(r, 300)); globalThis.finished = true; export default 'slow'");
const timedOut = await load("slow.mjs", "1", { timeout: "20 millis" });
const before = globalThis.finished === true;
await new Promise((resolve) => setTimeout(resolve, 600));
answers.timeout = [timedOut, before, globalThis.finished === true];

process.stdout.write(JSON.stringify(answers));
