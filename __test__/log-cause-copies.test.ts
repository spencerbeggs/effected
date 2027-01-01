import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Context } from "effect";
import { Cause, Console, Effect, Layer } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { assert, describe, it } from "vitest";

/**
 * The kit's two loggers write an entry's cause after its message, as `message: reason`, and the rule is written twice:
 * `CliLogger` in `packages/cli-kit/src/CliLogger.ts` reads the reason with `ErrorText.of` from `@effected/kit`, and
 * `ActionLogger` in `packages/github-actions/src/ActionLogger.ts` with its own `internal/causeReason.ts`, because
 * `github-actions` takes no edge to `@effected/kit`.
 *
 * The two share no text, so they are compared by what they do: each logs the same table of entries at `Info`, the level
 * `ActionLogger` writes with no command prefix, and the lines must be the same. A form of cause one of them starts to
 * read differently belongs in `CAUSES`.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A package's source module, loaded by path: the root program lists no package source (TS6307). */
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(join(ROOT, file)).href)) as T;

const { CliLogger } = await load<{ readonly CliLogger: { readonly layer: () => Layer.Layer<never> } }>(
	"packages/cli-kit/src/CliLogger.ts",
);
const { ActionLogger } = await load<{ readonly ActionLogger: { readonly layerLogger: Layer.Layer<never> } }>(
	"packages/github-actions/src/ActionLogger.ts",
);

/** What `program` writes under `logger`, both streams in order. */
const written = (logger: Layer.Layer<never>, program: Effect.Effect<unknown>): ReadonlyArray<string> => {
	const lines: Array<string> = [];
	const write = (...args: ReadonlyArray<unknown>) => void lines.push(args.map(String).join(" "));
	const capturing: Console.Console = { ...globalThis.console, log: write, error: write };
	Effect.runSync(program.pipe(Effect.provide(logger), Effect.provideService(Console.Console, capturing)));
	return lines;
};

class Tagged extends Error {
	readonly _tag = "Tagged";
}

const cyclic: Record<string, unknown> = {};
cyclic.self = cyclic;

const CAUSES: Readonly<Record<string, Cause.Cause<unknown>>> = {
	"a failure": Cause.fail(new Error("disk full")),
	"a cause chain": Cause.fail(new Error("disk full", { cause: new Error("ENOSPC") })),
	"a defect": Cause.die(new TypeError("not a function")),
	"several reasons": Cause.combine(Cause.fail(new Error("first")), Cause.die("second")),
	"an interruption beside a failure": Cause.combine(Cause.fail("first"), Cause.interrupt(1)),
	"an interruption alone": Cause.interrupt(1),
	"an empty cause": Cause.empty,
	"an empty message": Cause.fail(new Error("")),
	"a tag with an empty message": Cause.fail(new Tagged("")),
	"a string": Cause.fail("text"),
	"an empty string": Cause.fail(""),
	"a number": Cause.fail(7),
	"a plain object": Cause.fail({ code: 7 }),
	"a cycle": Cause.fail(cyclic),
	undefined: Cause.fail(undefined),
	"two lines": Cause.fail(new Error("one\ntwo")),
	"a getter that throws": Cause.fail({
		get message(): string {
			throw new Error("getter");
		},
	}),
	"a cause as the failure": Cause.fail(Cause.die(new Error("inner"))),
};

describe("the two loggers' reading of an entry's cause", () => {
	for (const [name, cause] of Object.entries(CAUSES)) {
		it(`is the same for ${name}`, () => {
			for (const entry of [Effect.logInfo("message", cause), Effect.logInfo(cause)]) {
				assert.deepStrictEqual(written(ActionLogger.layerLogger, entry), written(CliLogger.layer(), entry));
			}
		});
	}

	it("puts the reason after the message (control)", () => {
		const entry = Effect.logInfo("message", CAUSES["a failure"]);
		assert.deepStrictEqual(written(ActionLogger.layerLogger, entry), ["message: disk full"]);
	});
});

describe("a runtimes fallback in an action", () => {
	interface Resolver {
		readonly resolve: (options: { readonly range: string }) => Effect.Effect<{ readonly source: string }, unknown>;
	}

	it("names the runtime, the feed's URL and the status in the warning", async () => {
		const { BunResolver, GitHubAuth, GitHubReleaseFeed } = await load<{
			readonly BunResolver: {
				readonly BunResolver: Context.Service<Resolver, Resolver>;
				readonly layer: Layer.Layer<Resolver, never, unknown>;
			};
			readonly GitHubAuth: { readonly layerAnonymous: Layer.Layer<unknown> };
			readonly GitHubReleaseFeed: { readonly layer: Layer.Layer<unknown, never, unknown> };
		}>("packages/runtimes/src/index.ts");
		const down = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request) =>
				Effect.succeed(HttpClientResponse.fromWeb(request, new Response(null, { status: 503 }))),
			),
		);
		const feed = Layer.provide(GitHubReleaseFeed.layer, Layer.merge(GitHubAuth.layerAnonymous, down));
		const lines: Array<string> = [];
		const capturing: Console.Console = {
			...globalThis.console,
			log: (...args: ReadonlyArray<unknown>) => void lines.push(args.map(String).join(" ")),
		};
		const resolved = await Effect.runPromise(
			Effect.flatMap(BunResolver.BunResolver, (resolver) => resolver.resolve({ range: "*" })).pipe(
				Effect.provide([Layer.provide(BunResolver.layer, feed) as Layer.Layer<Resolver>, ActionLogger.layerLogger]),
				Effect.provideService(Console.Console, capturing),
			),
		);
		assert.strictEqual(resolved.source, "cache", "control: the snapshot answered");
		assert.lengthOf(lines, 1);
		const [line = ""] = lines;
		assert.match(line, /^::warning::Live bun release feed unavailable; falling back to the bundled snapshot: /);
		assert.include(line, "https://api.github.com/repos/oven-sh/bun/");
		assert.include(line, "503");
	});
});
