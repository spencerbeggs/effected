import { assert, describe, it } from "@effect/vitest";
import type { SpawnScript } from "@effected/commands";
import { ScriptedSpawner } from "@effected/commands";
import { Effect, Exit, Fiber, Layer, Redacted } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import type { Keychain } from "../src/internal/keychain.js";
import { keychainOf } from "../src/internal/keychain.js";
import { everyText, recordSpans, spanText } from "./support/client.js";
import { stdinOf } from "./support/keychain.js";

const KEY = "0123456789abcdef".repeat(4);
const ITEM = { name: "effected-oauth-example", account: "place" };

/** The commands as the probe on real systems ran them. */
const PROGRAMS = {
	darwin: {
		command: "/usr/bin/security",
		find: ["find-generic-password", "-s", ITEM.name, "-a", ITEM.account, "-w"],
		add: ["-i"],
		stdin: `add-generic-password -s "${ITEM.name}" -a "${ITEM.account}" -w "${KEY}"\n`,
		remove: ["delete-generic-password", "-s", ITEM.name, "-a", ITEM.account],
	},
	linux: {
		command: "secret-tool",
		find: ["lookup", "service", ITEM.name, "account", ITEM.account],
		add: ["store", `--label=${ITEM.name}`, "service", ITEM.name, "account", ITEM.account],
		stdin: KEY,
		remove: ["clear", "service", ITEM.name, "account", ITEM.account],
	},
} as const;

const keychainFor = (platform: string): Keychain => {
	const keychain = keychainOf(platform);
	if (keychain === undefined) throw new Error(`no keychain on ${platform}`);
	return keychain;
};

const scripted = (platform: string, script: SpawnScript) => {
	const { layer, spawns } = ScriptedSpawner.make(script);
	const { find, add, remove } = keychainFor(platform);
	return {
		spawns,
		find: Effect.provide(find(ITEM), layer),
		add: Effect.provide(add(ITEM, Redacted.make(KEY)), layer),
		remove: Effect.provide(remove(ITEM), layer),
	};
};

describe("the system keychain", () => {
	it("is known on macOS and Linux alone", () => {
		for (const platform of ["win32", "freebsd", "aix", ""]) assert.isUndefined(keychainOf(platform));
	});

	for (const [platform, program] of Object.entries(PROGRAMS)) {
		it.effect(`on ${platform} is asked with the commands that were probed`, () =>
			Effect.gen(function* () {
				const { spawns, find, add, remove } = scripted(platform, () => ({ stdout: `${KEY}\n` }));
				const found = yield* find;
				assert.strictEqual(found._tag === "Found" ? Redacted.value(found.key) : found._tag, KEY);
				assert.isTrue(yield* add);
				yield* remove;
				assert.deepStrictEqual<unknown>(
					spawns.map(({ command, args }) => [command, args]),
					[
						[program.command, program.find],
						[program.command, program.add],
						[program.command, program.remove],
					],
				);
				assert.strictEqual(stdinOf(spawns[1]), program.stdin);
				assert.strictEqual(spawns[0]?.options.stdin, "ignore");
				assert.strictEqual(spawns[2]?.options.stdin, "ignore");
				assert.isTrue(spawns.every(({ options }) => !options.shell));
			}),
		);

		it.effect(`on ${platform} gives a step 30 seconds, also where it cannot be interrupted`, () =>
			Effect.gen(function* () {
				const { spawns, find, add, remove } = scripted(platform, () => ({
					hang: true,
					trap: ["SIGTERM"],
					stdout: KEY,
				}));
				const steps = [
					Effect.map(find, ({ _tag }) => _tag === "Unreachable"),
					Effect.map(add, (added) => !added),
					Effect.as(remove, true),
				];
				for (const step of steps) {
					const running = yield* Effect.forkChild(Effect.uninterruptible(step), { startImmediately: true });
					yield* TestClock.adjust("29 seconds");
					assert.isUndefined(running.pollUnsafe());
					// The limit, and a second for one that ignores the first signal.
					yield* TestClock.adjust("2 seconds");
					assert.isTrue(yield* Fiber.join(running));
				}
				assert.deepStrictEqual(
					spawns.map(({ kills }) => kills),
					steps.map(() => ["SIGTERM", "SIGKILL"] as const),
				);
			}),
		);

		it.effect(`on ${platform} puts neither the key nor a program's text in a span or an argument`, () =>
			Effect.gen(function* () {
				for (const script of [
					() => ({ stdout: KEY, stderr: `${KEY} noise` }),
					() => ({ exit: 1, stdout: KEY, stderr: `${KEY} noise` }),
					() => ({ signal: "SIGSEGV", stdout: KEY, stderr: `${KEY} noise` }),
					() => ({ stdout: KEY.repeat(2_000) }),
					(command) => ScriptedSpawner.notFound(command),
				] satisfies ReadonlyArray<SpawnScript>) {
					const { spawns, find, add, remove } = scripted(platform, script);
					const { exit, spans } = yield* recordSpans(Effect.all([find, add, remove]));
					assert.isAbove(spans.length, 0);
					for (const text of [everyText(exit), ...spans.map(spanText), ...spawns.map(({ args }) => args.join(" "))]) {
						assert.notInclude(text, KEY);
						assert.notInclude(text, "noise");
					}
				}
			}),
		);
	}

	const lookups = [
		["darwin", { exit: 44, stderr: "The specified item could not be found in the keychain." }, "Absent"],
		["darwin", { exit: 36, stderr: "User interaction is not allowed." }, "Unreachable"],
		["darwin", { exit: 1 }, "Unreachable"],
		["darwin", { stdout: "no key\n" }, "Unreachable"],
		["darwin", { stdout: KEY.slice(1) }, "Unreachable"],
		["linux", { exit: 1 }, "Absent"],
		["linux", { exit: 1, stderr: "Cannot autolaunch D-Bus without X11 $DISPLAY" }, "Unreachable"],
		["linux", { exit: 2 }, "Unreachable"],
		["linux", { stdout: "" }, "Unreachable"],
		["linux", { signal: "SIGTERM" }, "Unreachable"],
	] as const;
	for (const [platform, result, expected] of lookups) {
		it.effect(`on ${platform} reads ${JSON.stringify(result)} as ${expected}`, () =>
			Effect.gen(function* () {
				assert.strictEqual((yield* scripted(platform, () => result).find)._tag, expected);
			}),
		);
	}

	it.effect("drops a failure that a finalizer turned into a defect, with the key in it", () =>
		Effect.gen(function* () {
			const { layer } = ScriptedSpawner.make(() => ({ signal: "SIGSEGV", stdout: KEY }));
			const dying = Layer.effect(
				ChildProcessSpawner.ChildProcessSpawner,
				ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
					Effect.succeed(
						ChildProcessSpawner.make((command) =>
							Effect.andThen(
								Effect.addFinalizer(() => Effect.die("the finalizer")),
								spawner.spawn(command),
							),
						),
					),
				),
			).pipe(Layer.provide(layer));
			const exit = yield* Effect.exit(Effect.provide(keychainFor("darwin").find(ITEM), dying));
			assert.deepStrictEqual(exit, Exit.succeed({ _tag: "Unreachable" }));
		}),
	);

	it.effect("can be interrupted, and the program is stopped", () =>
		Effect.gen(function* () {
			const { spawns, find } = scripted("darwin", () => ({ hang: true }));
			const running = yield* Effect.forkChild(find, { startImmediately: true });
			yield* TestClock.adjust("1 second");
			yield* Fiber.interrupt(running);
			assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(running)));
			assert.lengthOf(spawns, 1);
		}),
	);

	it.effect("has stored a key only where the program says so", () =>
		Effect.gen(function* () {
			for (const platform of ["darwin", "linux"]) {
				for (const result of [{ exit: 45 }, { exit: 1, stderr: "Object does not exist at path" }]) {
					assert.isFalse(yield* scripted(platform, () => result).add);
				}
				assert.isFalse(yield* scripted(platform, (command) => ScriptedSpawner.notFound(command)).add);
			}
		}),
	);
});
