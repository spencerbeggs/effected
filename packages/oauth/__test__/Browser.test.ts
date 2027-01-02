import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { ScriptedSpawner } from "@effected/commands/testing";
import type { Tracer } from "effect";
import { Deferred, Effect, Exit, Fiber, Layer, Schedule } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { Platform, SystemRoot, systemRootOf } from "../src/internal/platform.js";
import { Browser, BrowserError } from "../src/node.js";
import { everyText, recordSpans, spanText } from "./support/client.js";

const URL_TEXT = "https://issuer.example.com/authorize?client_id=example-client&state=the-state";

const HELPERS = [
	["darwin", "/usr/bin/open", []],
	["linux", "xdg-open", []],
	["win32", "D:\\Windows\\System32\\rundll32.exe", ["url.dll,FileProtocolHandler"]],
] as const;

/** Opens `url` on `platform`, where each spawn goes as `script` says. */
const opening = (
	script: ScriptedSpawner.SpawnScript,
	platform = "linux",
	url = URL_TEXT,
	{ systemRoot }: { readonly systemRoot: string | undefined } = { systemRoot: "D:\\Windows" },
) => {
	const { layer, spawns } = ScriptedSpawner.make(script);
	return {
		spawns,
		open: Browser.open(url).pipe(
			Effect.provide(layer),
			Effect.provideService(Platform, platform),
			Effect.provideService(SystemRoot, systemRoot),
		),
	};
};

const works: ScriptedSpawner.SpawnScript = () => ({});

describe("Browser.open", () => {
	for (const [platform, command, before] of HELPERS) {
		it.effect(`on ${platform} gives ${command} the URL as one argument, unchanged and with no shell`, () =>
			Effect.gen(function* () {
				const url = 'https://example.com/a?b=1&c="d"&e=$(id)&f=`id`&g=\'%20%PATH%^|;<>#h';
				const { open, spawns } = opening(works, platform, url);
				yield* open;
				assert.lengthOf(spawns, 1);
				const [spawn] = spawns;
				assert.strictEqual(spawn?.command, command);
				assert.deepStrictEqual(spawn?.args, [...before, url]);
				assert.isNotOk(spawn?.options.shell);
			}),
		);

		it.effect(`on ${platform} leaves the helper alone, with none of our input and output`, () =>
			Effect.gen(function* () {
				const { open, spawns } = opening(works, platform);
				yield* open;
				const [spawn] = spawns;
				assert.strictEqual(spawn?.options.stdin, "ignore");
				assert.strictEqual(spawn?.options.stdout, "ignore");
				assert.strictEqual(spawn?.options.stderr, "ignore");
				assert.isTrue(spawn?.options.detached);
				assert.isTrue(spawn?.unrefed);
			}),
		);
	}

	it.effect("on a platform it does not know is not_opened, and starts nothing", () =>
		Effect.gen(function* () {
			const { open, spawns } = opening(works, "aix");
			const error = yield* Effect.flip(open);
			assert.instanceOf(error, BrowserError);
			assert.strictEqual(error.reason, "not_opened");
			assert.lengthOf(spawns, 0);
		}),
	);

	it.effect("on win32 without an absolute SystemRoot is not_opened, and starts nothing by a bare name", () =>
		Effect.gen(function* () {
			for (const root of [undefined, "", "Windows", ".\\Windows", "\\Windows", "C:", "C:Windows", "%SystemRoot%"]) {
				const { open, spawns } = opening(works, "win32", URL_TEXT, { systemRoot: root });
				assert.strictEqual((yield* Effect.flip(open)).reason, "not_opened", String(root));
				assert.lengthOf(spawns, 0);
			}
		}),
	);

	it.effect("finds Windows in a copy of the environment that knows it as SYSTEMROOT alone", () =>
		Effect.sync(() => {
			const upper = "D:\\Windows";
			assert.strictEqual(systemRootOf({ SYSTEMROOT: upper }), upper);
			assert.strictEqual(systemRootOf({ SystemRoot: "C:\\Windows", SYSTEMROOT: upper }), "C:\\Windows");
			assert.isUndefined(systemRootOf({}));
		}),
	);

	it.effect("opens http on this machine", () =>
		Effect.gen(function* () {
			for (const url of [
				"http://127.0.0.1:8080/a",
				"http://localhost/a",
				"http://[::1]:8080/a",
				"HTTPS://example.com",
			]) {
				const { open, spawns } = opening(works, "linux", url);
				yield* open;
				assert.deepStrictEqual(spawns[0]?.args, [url]);
			}
		}),
	);

	it.effect("refuses every other address, and starts nothing", () =>
		Effect.gen(function* () {
			for (const url of [
				"file:///etc/passwd",
				"javascript:alert(1)",
				"data:text/html,x",
				"http://example.com/",
				"http://localhost.example.com/",
				"http://localhost@example.com/",
				"ftp://example.com/",
				"example.com",
				"/Applications/Example.app",
				"-a",
				"",
				"https:example.com",
				" https://example.com/",
				"https://example.com/\n",
				"ht\ntps://example.com/",
				"https://example.com/a b",
				"https://example.com/\u0000",
			]) {
				for (const [platform] of HELPERS) {
					const { open, spawns } = opening(works, platform, url);
					assert.strictEqual((yield* Effect.flip(open)).reason, "unsupported_url", JSON.stringify(url));
					assert.lengthOf(spawns, 0);
				}
			}
		}),
	);

	it.effect("is not_opened where the helper does not start, fails or is killed", () =>
		Effect.gen(function* () {
			for (const script of [
				(command) => ScriptedSpawner.notFound(command),
				(command) => ScriptedSpawner.permissionDenied(command),
				() => ({ exit: 3, stderr: "no browser" }),
				() => ({ signal: "SIGSEGV" }),
			] satisfies ReadonlyArray<ScriptedSpawner.SpawnScript>) {
				assert.strictEqual((yield* Effect.flip(opening(script).open)).reason, "not_opened");
			}
		}),
	);

	it.effect("has opened when the helper still runs after 3 seconds, and does not end it", () =>
		Effect.gen(function* () {
			const { open, spawns } = opening(() => ({ hang: true }));
			const running = yield* Effect.forkChild(Effect.scoped(open), { startImmediately: true });
			yield* TestClock.adjust("2 seconds");
			assert.isUndefined(running.pollUnsafe());
			yield* TestClock.adjust("1 second");
			yield* Fiber.join(running);
			assert.deepStrictEqual(spawns[0]?.kills, []);
			assert.isTrue(spawns[0]?.unrefed);
		}),
	);

	it.effect("leaves the helper running when it is interrupted", () =>
		Effect.gen(function* () {
			const { open, spawns } = opening(() => ({ hang: true }));
			const running = yield* Effect.forkChild(open, { startImmediately: true });
			yield* TestClock.adjust("1 second");
			yield* Fiber.interrupt(running);
			assert.deepStrictEqual(spawns[0]?.kills, []);
			assert.isTrue(spawns[0]?.unrefed);
		}),
	);

	it.effect("lets go of a helper that starts just as it is interrupted", () =>
		Effect.gen(function* () {
			const started = yield* Deferred.make<void>();
			const { layer, spawns } = ScriptedSpawner.make(() => ({ hang: true }));
			// Starting takes a while and cannot be interrupted, as with a real spawner.
			const slow = Layer.effect(
				ChildProcessSpawner.ChildProcessSpawner,
				ChildProcessSpawner.ChildProcessSpawner.use((scripted) =>
					Effect.succeed(
						ChildProcessSpawner.make((command) =>
							Effect.uninterruptible(Effect.andThen(Deferred.await(started), scripted.spawn(command))),
						),
					),
				),
			).pipe(Layer.provide(layer));
			const running = yield* Browser.open(URL_TEXT).pipe(
				Effect.provide(slow),
				Effect.provideService(Platform, "linux"),
				Effect.forkChild({ startImmediately: true }),
			);
			const interrupting = yield* Effect.forkChild(Fiber.interrupt(running), { startImmediately: true });
			yield* Deferred.succeed(started, undefined);
			yield* Fiber.join(interrupting);
			assert.lengthOf(spawns, 1);
			assert.isTrue(spawns[0]?.unrefed);
		}),
	);

	it.effect("keeps the URL out of its errors and spans", () =>
		Effect.gen(function* () {
			for (const [script, url] of [
				[works, URL_TEXT],
				[(command) => ScriptedSpawner.notFound(command), URL_TEXT],
				[() => ({ exit: 1 }), URL_TEXT],
				[works, "http://issuer.example.com/?state=the-state"],
			] satisfies ReadonlyArray<readonly [ScriptedSpawner.SpawnScript, string]>) {
				const { exit, spans } = yield* recordSpans(opening(script, "linux", url).open);
				assert.deepStrictEqual(
					spans.map(({ name }) => name),
					["effected.oauth.Browser.open"],
				);
				for (const text of [everyText(exit), ...spans.map(spanText)]) {
					assert.notInclude(text, "the-state");
					assert.notInclude(text, "issuer.example.com");
				}
			}
		}),
	);
});

describe("a real helper", () => {
	/** Every command becomes a `node` script here, with the arguments and options `Browser` gave it: nothing opens a browser. */
	const scripted = (script: string, program: string = process.execPath) =>
		Layer.effect(
			ChildProcessSpawner.ChildProcessSpawner,
			ChildProcessSpawner.ChildProcessSpawner.use((real) =>
				Effect.succeed(
					ChildProcessSpawner.make((command) =>
						ChildProcess.isStandardCommand(command)
							? real.spawn(ChildProcess.make(program, ["-e", script, ...command.args], command.options))
							: Effect.die("Browser spawns one command"),
					),
				),
			),
		).pipe(Layer.provide(NodeServices.layer));

	const directory = Effect.acquireRelease(
		Effect.sync(() => mkdtempSync(join(tmpdir(), "oauth-browser-"))),
		(path) => Effect.sync(() => rmSync(path, { recursive: true, force: true })),
	);

	/** Waits for a file that only a process still alive writes. */
	const appears = (file: string) =>
		Effect.sync(() => existsSync(file)).pipe(
			Effect.repeat({ until: (found) => found, schedule: Schedule.spaced("50 millis") }),
		);

	/** Once `go` exists, writes `done`. Ends by itself after 10 seconds in any case. */
	const waiter = (path: string) => `
		const { existsSync, writeFileSync } = require("node:fs");
		setTimeout(() => process.exit(), 10_000);
		setInterval(() => {
			if (!existsSync(${JSON.stringify(join(path, "go"))})) return;
			writeFileSync(${JSON.stringify(join(path, "done"))}, "");
			process.exit();
		}, 20);`;

	const assertNoUrl = (spans: ReadonlyArray<Tracer.NativeSpan>) => {
		assert.include(
			spans.map(({ name }) => name),
			"effected.oauth.Browser.open",
		);
		for (const span of spans) {
			assert.strictEqual(span.status._tag, "Ended");
			assert.notInclude(spanText(span), "issuer.example.com");
		}
	};

	it.live("that does not start or fails leaves the URL in no error and no span", () =>
		Effect.gen(function* () {
			const missing = "/nowhere/example-helper";
			// The control: the real spawner's own error does name the URL.
			const own = yield* Effect.flip(
				ChildProcessSpawner.ChildProcessSpawner.use((spawner) => spawner.spawn(ChildProcess.make(missing, [URL_TEXT]))),
			).pipe(Effect.scoped, Effect.provide(NodeServices.layer));
			assert.include(everyText(own), "issuer.example.com");
			for (const layer of [scripted("", missing), scripted("process.exit(3)")]) {
				const { exit, spans } = yield* Browser.open(URL_TEXT).pipe(
					Effect.provide(layer),
					Effect.provideService(Platform, "linux"),
					Effect.flip,
					recordSpans,
				);
				assert.isTrue(Exit.isSuccess(exit) && exit.value.reason === "not_opened");
				assert.notInclude(everyText(exit), "issuer.example.com");
				assertNoUrl(spans);
			}
		}),
	);

	const outlives = (script: (path: string) => string) =>
		Effect.gen(function* () {
			const path = yield* directory;
			const { exit, spans } = yield* Browser.open(URL_TEXT).pipe(
				Effect.provide(scripted(script(path))),
				Effect.provideService(Platform, "linux"),
				recordSpans,
			);
			assert.isTrue(Exit.isSuccess(exit));
			assertNoUrl(spans);
			// `open` has returned and the spawner's layer is gone, so nothing that would end the process is still to come.
			writeFileSync(join(path, "go"), "");
			yield* appears(join(path, "done"));
		});

	it.live("that stays in the foreground is left running", () => outlives(waiter), 15_000);

	it.live(
		"that exits after starting a browser in its own process group leaves that one running",
		() =>
			outlives(
				(path) => `
				const { spawn } = require("node:child_process");
				spawn(process.execPath, ["-e", ${JSON.stringify(waiter(path))}], { stdio: "ignore" })
					.on("spawn", () => process.exit(0));`,
			),
		15_000,
	);
});
