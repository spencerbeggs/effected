import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { SpanCapture } from "@effected/testing";
import { Effect, Exit, Fiber, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import type { ModuleImportOptions } from "../src/ModuleImport.js";
import { ModuleImport } from "../src/ModuleImport.js";

/** The key the process-wide table is under: a contract between copies of the package, so spelled out here. */
const TABLE = Symbol.for("@effected/commands/ModuleImport");
const table = () => (globalThis as { [TABLE]?: Map<string, Map<string, unknown>> })[TABLE];

/** Every module a test imports, once: the table is the process's, so each test uses files of its own. */
const files = ["shared", "versions", "link-target", "fails", "waits", "interrupted", "copies", "a", "b", "c", "span"];
const provided = Effect.provide(
	MemoryFileSystem.layerWithPath({
		...Object.fromEntries(files.map((name) => [`/m/${name}.mjs`, "export default 1"])),
		"/m/link.mjs": MemoryFileSystem.symlink("/m/link-target.mjs"),
		"/m/odd ?#%.mjs": "",
	}),
);

/** An importer that records the URLs it was asked for. */
const recorder = (answer: (url: string) => Promise<unknown> = (url) => Promise.resolve({ url })) => {
	const urls: Array<string> = [];
	return {
		urls,
		importer: (url: string) => {
			urls.push(url);
			return answer(url);
		},
	};
};

const load = (name: string, digest: string, options: Omit<ModuleImportOptions, "digest"> = {}) =>
	ModuleImport.versioned(`/m/${name}.mjs`, { digest, ...options });

describe("ModuleImport.versioned", () => {
	it.effect("imports one URL per digest, once, for concurrent and later calls", () =>
		Effect.gen(function* () {
			const { urls, importer } = recorder();
			const both = yield* Effect.all([load("shared", "d1", { importer }), load("shared", "d1", { importer })], {
				concurrency: "unbounded",
			});
			assert.strictEqual(both[0], both[1]);
			assert.strictEqual(yield* load("shared", "d1", { importer }), both[0]);
			assert.notStrictEqual(yield* load("shared", "d2", { importer }), both[0]);
			assert.deepStrictEqual(urls, ["file:///m/shared.mjs?version=d1", "file:///m/shared.mjs?version=d2"]);
		}).pipe(provided),
	);

	it.effect("encodes the path and the digest into the URL", () =>
		Effect.gen(function* () {
			const { urls, importer } = recorder();
			yield* load("odd ?#%", "a+b/c=&x#y", { importer });
			const url = new URL(urls[0] ?? "");
			assert.strictEqual(decodeURIComponent(url.pathname), "/m/odd ?#%.mjs");
			assert.strictEqual(url.searchParams.get("version"), "a+b/c=&x#y");
			assert.strictEqual(url.hash, "");
		}).pipe(provided),
	);

	it.effect("refuses a new version past maxVersions, imports nothing, and still answers the old ones", () =>
		Effect.gen(function* () {
			const { urls, importer } = recorder();
			const options = { importer, maxVersions: 2 };
			yield* load("versions", "d1", options);
			yield* load("versions", "d2", options);
			const error = yield* Effect.flip(load("versions", "d3", options));
			assert.strictEqual(error._tag, "ModuleImportBudgetError");
			if (error._tag !== "ModuleImportBudgetError") return;
			assert.deepStrictEqual([error.limit, error.max], ["versions", 2]);
			yield* load("versions", "d1", options);
			assert.strictEqual(urls.length, 2);
			// Nothing was counted for the refusal, so a caller that allows one more gets it.
			yield* load("versions", "d3", { importer, maxVersions: 3 });
			// A cap that is not a number allows nothing.
			assert.isTrue(Exit.isFailure(yield* Effect.exit(load("versions", "d4", { importer, maxVersions: Number.NaN }))));
		}).pipe(provided),
	);

	it.effect("counts a module by its real path, so a link to it is the same module", () =>
		Effect.gen(function* () {
			const { urls, importer } = recorder();
			yield* load("link", "d1", { importer, maxVersions: 1 });
			yield* load("link-target", "d1", { importer, maxVersions: 1 });
			assert.deepStrictEqual(urls, ["file:///m/link-target.mjs?version=d1"]);
			const error = yield* Effect.flip(load("link", "d2", { importer, maxVersions: 1 }));
			assert.strictEqual(error._tag, "ModuleImportBudgetError");
		}).pipe(provided),
	);

	it.effect("refuses a new module past maxModules, and not one already counted", () =>
		Effect.gen(function* () {
			const { importer } = recorder();
			yield* load("a", "d1", { importer });
			const maxModules = (table()?.size ?? 0) + 1;
			yield* load("b", "d1", { importer, maxModules });
			const error = yield* Effect.flip(load("c", "d1", { importer, maxModules }));
			assert.strictEqual(error._tag, "ModuleImportBudgetError");
			if (error._tag === "ModuleImportBudgetError") assert.strictEqual(error.limit, "modules");
			yield* load("a", "d2", { importer, maxModules });
			assert.isFalse(table()?.has("/m/c.mjs"));
		}).pipe(provided),
	);

	it.effect("a failed import keeps its place, and the same digest is imported again at no cost", () =>
		Effect.gen(function* () {
			const outcomes = [Promise.reject(Object.assign(new Error("secret text"), { code: "ERR_MODULE_NOT_FOUND" }))];
			outcomes[0]?.catch(() => {});
			const { urls, importer } = recorder(() => outcomes.shift() ?? Promise.resolve("loaded"));
			const options = { importer, maxVersions: 1 };
			const error = yield* Effect.flip(load("fails", "d1", options));
			assert.strictEqual(error._tag, "ModuleImportError");
			if (error._tag !== "ModuleImportError") return;
			assert.deepStrictEqual([error.reason, error.code], ["loadFailed", "ERR_MODULE_NOT_FOUND"]);
			assert.notInclude(error.message, "secret text");
			assert.include(String(error.underlying === undefined ? "" : Redacted.value(error.underlying)), "secret text");
			assert.strictEqual((yield* Effect.flip(load("fails", "d2", options)))._tag, "ModuleImportBudgetError");
			assert.strictEqual(yield* load("fails", "d1", options), "loaded");
			assert.strictEqual(urls.length, 2);
		}).pipe(provided),
	);

	it.effect("a thrown value whose `code` cannot be read is a failed import with no code", () =>
		Effect.gen(function* () {
			const hostile = Object.defineProperty(new Error("hostile"), "code", {
				get: () => {
					throw new Error("getter");
				},
			});
			const { proxy, revoke } = Proxy.revocable({}, {});
			revoke();
			for (const [digest, thrown] of [
				["getter", hostile],
				["proxy", proxy],
			] as const) {
				const importer = () => {
					throw thrown;
				};
				const error = yield* Effect.flip(load("fails", digest, { importer }));
				assert.strictEqual(error._tag, "ModuleImportError");
				if (error._tag !== "ModuleImportError") return;
				assert.deepStrictEqual([error.reason, error.code], ["loadFailed", undefined]);
				assert.isTrue(error.underlying !== undefined && Redacted.value(error.underlying) === thrown);
			}
		}).pipe(provided),
	);

	it.effect("an importer that throws is a failed import", () =>
		Effect.gen(function* () {
			const importer = () => {
				throw new Error("sync");
			};
			const error = yield* Effect.flip(load("fails", "sync", { importer }));
			assert.strictEqual(error._tag === "ModuleImportError" && error.reason, "loadFailed");
		}).pipe(provided),
	);

	it.effect("a timeout ends the wait: the version keeps its place and a later call joins the same import", () =>
		Effect.gen(function* () {
			const { promise, resolve } = Promise.withResolvers<unknown>();
			const started = Promise.withResolvers<void>();
			const { urls, importer } = recorder(() => {
				started.resolve();
				return promise;
			});
			const waiting = yield* Effect.forkChild(Effect.flip(load("waits", "d1", { importer, timeout: "5 seconds" })));
			yield* Effect.promise(() => started.promise);
			yield* TestClock.adjust("5 seconds");
			const error = yield* Fiber.join(waiting);
			assert.strictEqual(error._tag === "ModuleImportError" && error.reason, "timedOut");
			assert.strictEqual(
				(yield* Effect.flip(load("waits", "d2", { importer, maxVersions: 1 })))._tag,
				"ModuleImportBudgetError",
			);
			resolve("late");
			assert.strictEqual(yield* load("waits", "d1", { importer }), "late");
			assert.strictEqual(urls.length, 1);
		}).pipe(provided),
	);

	it.effect("interrupting one caller leaves the import to the others", () =>
		Effect.gen(function* () {
			const { promise, resolve } = Promise.withResolvers<unknown>();
			const started = Promise.withResolvers<void>();
			const { urls, importer } = recorder(() => {
				started.resolve();
				return promise;
			});
			const first = yield* Effect.forkChild(load("interrupted", "d1", { importer }));
			yield* Effect.promise(() => started.promise);
			const second = yield* Effect.forkChild(load("interrupted", "d1", { importer }));
			yield* Fiber.interrupt(first);
			resolve("done");
			assert.strictEqual(yield* Fiber.join(second), "done");
			assert.strictEqual(urls.length, 1);
		}).pipe(provided),
	);

	it.effect("a second copy of the package shares the table, so it does not double the cap", () =>
		Effect.gen(function* () {
			const { urls, importer } = recorder();
			yield* load("copies", "d1", { importer, maxVersions: 1 });
			vi.resetModules();
			const copy = (yield* Effect.promise(() => import("../src/ModuleImport.js"))).ModuleImport;
			assert.notStrictEqual(copy, ModuleImport);
			yield* copy.versioned("/m/copies.mjs", { digest: "d1", importer });
			const refused = yield* Effect.flip(copy.versioned("/m/copies.mjs", { digest: "d2", importer, maxVersions: 1 }));
			assert.strictEqual(refused._tag, "ModuleImportBudgetError");
			assert.strictEqual(urls.length, 1);
		}).pipe(provided),
	);

	it.effect("refuses a relative path, an empty or oversized digest and a missing file before any import", () =>
		Effect.gen(function* () {
			const { urls, importer } = recorder();
			const reasonOf = (path: string, digest: string) =>
				Effect.map(Effect.result(ModuleImport.versioned(path, { digest, importer })), (result) =>
					Result.isFailure(result) && result.failure._tag === "ModuleImportError" ? result.failure.reason : "none",
				);
			assert.strictEqual(yield* reasonOf("m/a.mjs", "d"), "invalidPath");
			assert.strictEqual(yield* reasonOf("/m/a.mjs", ""), "invalidDigest");
			assert.strictEqual(yield* reasonOf("/m/a.mjs", "x".repeat(257)), "invalidDigest");
			assert.strictEqual(yield* reasonOf("/m/missing.mjs", "d"), "unresolvable");
			const error = yield* Effect.flip(ModuleImport.versioned("/m/missing.mjs", { digest: "d" }));
			assert.notInclude(error.message, "missing");
			assert.deepStrictEqual(urls, []);
			assert.isFalse(table()?.has("/m/missing.mjs"));
		}).pipe(provided),
	);

	it.effect("opens one span, which names no location", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(load("span", "d1", { importer: recorder().importer }));
			assert.deepStrictEqual(
				spans.map(({ name, attributes }) => [name, attributes.size]),
				[["effected.commands.ModuleImport.versioned", 0]],
			);
		}).pipe(provided),
	);
});
