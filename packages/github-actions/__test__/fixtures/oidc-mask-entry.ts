// An action entry point for `OidcTokenIssuer.mask.int.test.ts`, run as a real `node` process:
// `node --import tsx oidc-mask-entry.ts <dir> <masked|unmasked>`.
//
// Under `Action.run`, whose `ActionOutputs` writes workflow commands to this process's real stdout, it runs a real
// child that inherits that stdout and prints `::stop-commands::x` without resuming, then issues one token through
// `OidcTokenIssuer.layer` (`masked`) or `OidcTokenIssuer.layerUnmasked` (`unmasked`) over `TestOidcRunner`, and
// writes the token's plaintext to `<dir>/token` for the test to look for in what was printed.
import { spawnSync } from "node:child_process";
import { Effect, FileSystem, Layer, Path, Redacted } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import { Action } from "../../src/Action.js";
import { ActionEnvironment } from "../../src/ActionEnvironment.js";
import { OidcTokenIssuer } from "../../src/OidcTokenIssuer.js";
import { TestOidcRunner } from "../../src/TestOidcRunner.js";

const [dir = "", mode = "masked"] = process.argv.slice(2);

const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));

const program = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const runner = yield* TestOidcRunner.make();

	// A command the action lets write to its stdout, stopping the runner's parsing for the rest of the step.
	spawnSync(process.execPath, ["-e", "console.log('::stop-commands::x')"], { stdio: "inherit" });

	const issuer = (mode === "unmasked" ? OidcTokenIssuer.layerUnmasked : OidcTokenIssuer.layer).pipe(
		Layer.provide(Layer.mergeAll(ActionEnvironment.layerTest(runner.env), runner.httpClient)),
	);
	const token = yield* OidcTokenIssuer.use((oidc) => oidc.token("https://bot.example")).pipe(Effect.provide(issuer));
	yield* fs.writeFileString(path.join(dir, "token"), Redacted.value(token));
}).pipe(Effect.provide(CryptoLive));

await Action.run(program);
