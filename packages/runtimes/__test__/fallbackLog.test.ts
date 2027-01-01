import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Layer, Logger, Option, References } from "effect";
import { BunResolver, GitHubReleaseFeed } from "../src/index.js";

/*
 * The auto strategy's fallback warning. The feed's failure is in the log entry's cause, which an application's
 * redactor rewrites, and never in its message, which one cannot.
 */

const SECRET = "s3cret-value";

describe("the fallback warning", () => {
	it.effect(
		"carries the feed's failure as its cause, a plain string naming the runtime, and the runtime as an annotation",
		() =>
			Effect.gen(function* () {
				const failure = new GitHubReleaseFeed.NetworkError({
					url: `https://host.test/hook/${SECRET}`,
					cause: new Error(`cannot reach ${SECRET}`),
				});
				const entries: Array<{
					readonly level: string;
					readonly message: unknown;
					readonly cause: Cause.Cause<unknown>;
					readonly annotations: Readonly<Record<string, unknown>>;
				}> = [];
				const logger = Logger.make((entry) => {
					entries.push({
						level: entry.logLevel,
						message: entry.message,
						cause: entry.cause,
						annotations: { ...entry.fiber.getRef(References.CurrentLogAnnotations) },
					});
				});
				const dead = Layer.succeed(GitHubReleaseFeed.GitHubReleaseFeed)({
					listReleases: () => Effect.fail(failure),
					listTags: () => Effect.fail(failure),
				});
				const resolved = yield* Effect.flatMap(BunResolver.BunResolver, (resolver) =>
					resolver.resolve({ range: "*" }),
				).pipe(Effect.provide([Layer.provide(BunResolver.layer, dead), Logger.layer([logger])]));

				assert.strictEqual(resolved.source, "cache", "control: the snapshot answered");
				assert.lengthOf(entries, 1);
				const [entry] = entries;
				if (entry === undefined) return assert.fail("no entry");
				assert.strictEqual(entry.level, "Warn");
				assert.deepStrictEqual(entry.message, [
					"Live bun release feed unavailable; falling back to the bundled snapshot",
				]);
				assert.deepStrictEqual(entry.annotations, { "effected.runtimes.runtime": "bun" });
				assert.strictEqual(Option.getOrUndefined(Cause.findErrorOption(entry.cause)), failure);
			}),
	);
});
