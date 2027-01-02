import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Platform } from "../src/node/internal/platform.js";
import { TokenStore } from "../src/node.js";
import { holdsSecret } from "./support/client.js";
import { Crypto, OPTIONS, RECORD, plainOf } from "./support/store.js";

const directory = Effect.acquireRelease(
	Effect.sync(() => mkdtempSync(join(tmpdir(), "oauth-store-"))),
	(path) => Effect.sync(() => rmSync(path, { recursive: true, force: true })),
);

/** `secret-tool` as a `node` script over one file: the real spawner and a real stdin, and no real keychain. */
const keychainIn = (file: string) => {
	const script = `
		const fs = require("node:fs");
		const verb = process.argv[1];
		if (verb === "store") fs.writeFileSync(${JSON.stringify(file)}, fs.readFileSync(0));
		else if (!fs.existsSync(${JSON.stringify(file)})) process.exit(1);
		else if (verb === "lookup") process.stdout.write(fs.readFileSync(${JSON.stringify(file)}));
		else fs.rmSync(${JSON.stringify(file)});`;
	return Layer.effect(
		ChildProcessSpawner.ChildProcessSpawner,
		ChildProcessSpawner.ChildProcessSpawner.use((real) =>
			Effect.succeed(
				ChildProcessSpawner.make((command) =>
					ChildProcess.isStandardCommand(command) && command.command === "secret-tool"
						? real.spawn(ChildProcess.make(process.execPath, ["-e", script, ...command.args], command.options))
						: Effect.die("the store ran another program"),
				),
			),
		),
	).pipe(Layer.provide(NodeServices.layer));
};

describe("on a real disk", () => {
	it.live.skipIf(process.platform === "win32")(
		"the modes are private, and the key reaches a real program's stdin",
		() =>
			Effect.gen(function* () {
				const root = yield* directory;
				const place = join(root, "parent", "store");
				const services = Layer.mergeAll(NodeServices.layer, Crypto).pipe(
					Layer.provideMerge(keychainIn(join(root, "keychain"))),
				);
				const Store = TokenStore.layer({ ...OPTIONS, directory: place }).pipe(
					Layer.provide(Layer.merge(services, keychainIn(join(root, "keychain")))),
				);
				yield* Effect.gen(function* () {
					const store = yield* TokenStore.TokenStore;
					yield* store.withLock(store.write(RECORD));
					assert.strictEqual(yield* store.protection, "keychain");
					const files = readdirSync(place);
					assert.lengthOf(files, 1);
					const file = join(place, files[0] ?? "");
					assert.strictEqual(statSync(file).mode & 0o777, 0o600);
					assert.strictEqual(statSync(place).mode & 0o777, 0o700);
					assert.isFalse(holdsSecret(readFileSync(file, "utf8")));
					assert.match(readFileSync(join(root, "keychain"), "utf8"), /^[0-9a-f]{64}$/);
					assert.deepStrictEqual(Option.getOrUndefined(Option.map(yield* store.read, plainOf)), plainOf(RECORD));
					yield* store.withLock(store.clear);
					assert.deepStrictEqual(readdirSync(place), []);
					assert.deepStrictEqual(readdirSync(root), ["parent"]);
				}).pipe(Effect.provide(Store), Effect.provideService(Platform, "linux"));
			}),
	);
});
