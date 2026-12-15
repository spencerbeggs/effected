// The types of `ToolInstaller.provisionBuild`'s three overloads, compiled at the call shape the downstream
// (`@savvy-web/silk-action`, round 14) intends: a plan-built tool that names no file, whose `build` restores from a
// hosted cache or builds and checks, and whose `verify` runs the plan's `check` with three endings. `tsc --noEmit` is
// what checks these; the one runtime test keeps the file collected.

import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect, FileSystem, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import type { ProvisionedFile, ToolEntry, ToolInstallerError } from "../src/index.js";
import { ToolInstaller, VerifyInconclusive } from "../src/index.js";

/** The downstream's own setup failure, as its contract declares one. */
class SetupError extends Schema.TaggedError<SetupError>()("SetupError", { message: Schema.String }) {}

/** How a child ended, before it is ruled on: the downstream's `Ended`. */
type Ended =
	| { readonly _tag: "Exited"; readonly code: number }
	| { readonly _tag: "Signaled"; readonly signal: string }
	| { readonly _tag: "TimedOut" }
	| { readonly _tag: "CouldNotRun" };

declare const run: (
	which: "build" | "check",
	prefix: string,
) => Effect.Effect<Ended, never, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>;
declare const restore: (prefix: string) => Effect.Effect<boolean, never, FileSystem.FileSystem>;

const plan = { name: "cov", version: "2.1.0" } as const;

/** The downstream's intended call: neither `binary` nor `requires`, a `build` and a three-ending `verify`. */
const installBuild = Effect.gen(function* () {
	const installer = yield* ToolInstaller;
	return yield* installer.provisionBuild({
		tool: `silk-build-${plan.name}`,
		version: plan.version,
		build: (prefix) =>
			Effect.gen(function* () {
				if (yield* restore(prefix)) {
					const checked = yield* run("check", prefix);
					if (checked._tag === "Exited" && checked.code === 0) {
						return;
					}
					const fs = yield* FileSystem.FileSystem;
					yield* Effect.orDie(fs.remove(prefix, { recursive: true }));
					yield* Effect.orDie(fs.makeDirectory(prefix));
				}
				const built = yield* run("build", prefix);
				if (!(built._tag === "Exited" && built.code === 0)) {
					return yield* new SetupError({ message: `Building ${plan.name} failed.` });
				}
				const checked = yield* run("check", prefix);
				if (!(checked._tag === "Exited" && checked.code === 0)) {
					return yield* new SetupError({ message: `Checking ${plan.name} failed after it was built.` });
				}
			}),
		verify: (entry) => {
			assertSame<typeof entry, ToolEntry<undefined>>();
			return Effect.gen(function* () {
				const checked = yield* run("check", entry.directory);
				if (checked._tag === "CouldNotRun") {
					// The check could not start: fail the call, keep the entry.
					return yield* new VerifyInconclusive({ cause: new SetupError({ message: `Checking ${plan.name} failed.` }) });
				}
				if (!(checked._tag === "Exited" && checked.code === 0)) {
					// The check ran and failed: the entry is bad, so it is evicted and built once more.
					return yield* new SetupError({ message: `${plan.name} failed its check.` });
				}
			});
		},
	});
});

describe("provisionBuild overload types", () => {
	it("compiles the downstream's call: binary undefined, every error typed, every requirement carried", () => {
		assertSame<Effect.Success<typeof installBuild>, ProvisionedFile<undefined>>();
		assertSame<Effect.Error<typeof installBuild>, ToolInstallerError | SetupError | VerifyInconclusive<SetupError>>();
		assertSame<
			Effect.Services<typeof installBuild>,
			ToolInstaller | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
		>();
		assert.isTrue(true);
	});

	it("keeps the binary overloads answering a defined binary, and separates build's error from verify's", () => {
		const program = Effect.gen(function* () {
			const installer = yield* ToolInstaller;
			const named = installer.provisionBuild({
				tool: "jq",
				version: "1.7.1",
				binary: "jq",
				build: () => Effect.fail("build" as const),
				verify: (entry) => {
					assertSame<typeof entry, ToolEntry<string>>();
					return Effect.fail("verify" as const);
				},
			});
			assertSame<Effect.Success<typeof named>, ProvisionedFile>();
			assertSame<Effect.Success<typeof named>["binary"], string>();
			assertSame<Effect.Error<typeof named>, ToolInstallerError | "build" | "verify">();

			const required = installer.provisionBuild({
				tool: "jq",
				version: "1.7.1",
				requires: ["share/jq.txt"],
				build: () => Effect.void,
			});
			assertSame<Effect.Success<typeof required>, ProvisionedFile<string | undefined>>();
			assertSame<Effect.Error<typeof required>, ToolInstallerError>();

			const neither = installer.provisionBuild({ tool: "jq", version: "1.7.1", build: () => Effect.void });
			assertSame<Effect.Success<typeof neither>["binary"], undefined>();
			const empty = installer.provisionBuild({ tool: "jq", version: "1.7.1", requires: [], build: () => Effect.void });
			assertSame<Effect.Success<typeof empty>, ProvisionedFile<undefined>>();

			installer.provisionBuild({
				tool: "jq",
				version: "1.7.1",
				build: () => Effect.void,
				// @ts-expect-error a call naming no binary hands verify no binary to read as a string
				verify: (entry: ToolEntry<string>) => Effect.log(entry.binary),
			});
		});
		assert.isDefined(program);
	});
});
