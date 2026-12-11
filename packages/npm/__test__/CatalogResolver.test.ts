import { assert, describe, it, layer } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import { CatalogAssemblyError, CatalogResolver, DependencyResolutionError } from "../src/index.js";

describe("CatalogResolver", () => {
	layer(CatalogResolver.noop)("no-op default layer", (it) => {
		it.effect("rangeOf returns none for the default catalog", () =>
			Effect.gen(function* () {
				const resolver = yield* CatalogResolver;
				const range = yield* resolver.rangeOf("effect", Option.none());
				assert.isTrue(Option.isNone(range));
			}),
		);

		it.effect("rangeOf returns none for a named catalog", () =>
			Effect.gen(function* () {
				const resolver = yield* CatalogResolver;
				const range = yield* resolver.rangeOf("typescript", Option.some("build"));
				assert.isTrue(Option.isNone(range));
			}),
		);
	});

	describe("stub implementation", () => {
		// A test double resolving a fixed catalog map proves the contract is
		// implementable and that rangeOf threads packageName + catalog through
		// correctly — the pattern real consumers (e.g. @effected/workspaces) follow.
		const catalogs = new Map<string, Map<string, string>>([
			["default", new Map([["effect", "^4.0.0"]])],
			["build", new Map([["typescript", "^5.9.0"]])],
		]);
		const StubCatalogResolver = Layer.succeed(CatalogResolver, {
			rangeOf: (packageName, catalog) =>
				Effect.succeed(
					Option.fromUndefinedOr(catalogs.get(Option.getOrElse(catalog, () => "default"))?.get(packageName)),
				),
		});

		layer(StubCatalogResolver)((it) => {
			it.effect("resolves a package in the default catalog", () =>
				Effect.gen(function* () {
					const resolver = yield* CatalogResolver;
					const range = yield* resolver.rangeOf("effect", Option.none());
					assert.deepStrictEqual(range, Option.some("^4.0.0"));
				}),
			);

			it.effect("resolves a package in a named catalog", () =>
				Effect.gen(function* () {
					const resolver = yield* CatalogResolver;
					const range = yield* resolver.rangeOf("typescript", Option.some("build"));
					assert.deepStrictEqual(range, Option.some("^5.9.0"));
				}),
			);

			it.effect("returns none for an unknown package", () =>
				Effect.gen(function* () {
					const resolver = yield* CatalogResolver;
					const range = yield* resolver.rangeOf("does-not-exist", Option.none());
					assert.isTrue(Option.isNone(range));
				}),
			);
		});
	});
});

describe("CatalogResolver.standIn", () => {
	const MARK = "CHLD-MARK";
	/** A command error as `@effected/commands` builds it: recognised by its tag, its streams the child's output. */
	const commandError = (kind: string, extra: Record<string, unknown> = {}) =>
		Object.assign(new Error('Command "node replay.cjs" failed (exit 1)'), {
			_tag: "CommandFailedError",
			kind,
			command: "node",
			args: ["replay.cjs", "--token=***"],
			exitCode: 1,
			stdout: MARK,
			stderr: MARK,
			...extra,
		});
	const strings = (value: unknown): string => JSON.stringify(value, Object.getOwnPropertyNames(value ?? {}));

	it("stands in for a command error by tag: same tag, kind, command, args and exit code, no stream", () => {
		const error = commandError("nonZero", { signal: "SIGTERM", cause: new Error(MARK) });
		const standIn = CatalogResolver.standIn(error);
		assert.notStrictEqual(standIn, error);
		assert.instanceOf(standIn, Error);
		assert.deepInclude(standIn as object, {
			_tag: "CommandFailedError",
			kind: "nonZero",
			command: "node",
			args: ["replay.cjs", "--token=***"],
			exitCode: 1,
			signal: "SIGTERM",
		});
		assert.notInclude(strings(standIn), MARK);
		assert.isUndefined((standIn as Error).cause, "a nonZero cause can quote a stream and is dropped");
		assert.strictEqual(error.stderr, MARK, "the original is untouched");
	});

	it("keeps a spawn's platform cause, as OutputVeil.commandStandIn does", () => {
		const platform = new Error("ENOENT");
		const standIn = CatalogResolver.standIn(commandError("spawn", { cause: platform }));
		assert.strictEqual((standIn as Error).cause, platform);
	});

	it("stands in for a CommandOutputError by tag too", () => {
		const error = Object.assign(new Error("Command did not produce JSON"), {
			_tag: "CommandOutputError",
			kind: "notJson",
			command: "node",
			stdout: MARK,
			cause: new SyntaxError(`Unexpected token in ${MARK}`),
		});
		const standIn = CatalogResolver.standIn(error);
		assert.deepInclude(standIn as object, { _tag: "CommandOutputError", kind: "notJson", command: "node" });
		assert.notInclude(strings(standIn), MARK);
	});

	it("withholds a resolution error's cause, keeping its specifier and reason", () => {
		const error = new DependencyResolutionError({ specifier: "catalog:", cause: new Error(MARK) });
		const standIn = CatalogResolver.standIn(error);
		if (!(standIn instanceof DependencyResolutionError)) return assert.fail("not a DependencyResolutionError");
		assert.strictEqual(standIn.specifier, "catalog:");
		assert.strictEqual(standIn.reason, "mechanism");
		assert.notInclude(strings(standIn.cause), MARK);
		assert.instanceOf(error.cause, Error, "the original keeps its cause");
	});

	it("stands in for a resolution error's command-error cause with the command stand-in", () => {
		const error = new DependencyResolutionError({ specifier: "catalog:", cause: commandError("nonZero") });
		const standIn = CatalogResolver.standIn(error) as DependencyResolutionError;
		assert.deepInclude(standIn.cause as object, { _tag: "CommandFailedError", exitCode: 1 });
		assert.notInclude(strings(standIn.cause), MARK);
	});

	it("returns a version-less member's resolution error, which has no cause, as it is", () => {
		const error = new DependencyResolutionError({ specifier: "workspace:*", reason: "no-version", cause: undefined });
		assert.strictEqual(CatalogResolver.standIn(error), error);
	});

	it("stands in for an assembly error with CatalogAssemblyError.standIn", () => {
		const error = new CatalogAssemblyError({ source: "hooks", path: "cfg", cause: new Error(MARK) });
		const standIn = CatalogResolver.standIn(error);
		if (!(standIn instanceof CatalogAssemblyError)) return assert.fail("not a CatalogAssemblyError");
		assert.notInclude(standIn.messageWithOutput(), MARK);
	});

	it("withholds a thrown wrapper whose chain holds a resolver's output, and passes anything else", () => {
		const wrapper = new Error(`plugin failed: ${MARK}`, { cause: commandError("nonZero") });
		const standIn = CatalogResolver.standIn(wrapper);
		assert.notStrictEqual(standIn, wrapper);
		assert.notInclude(strings(standIn), MARK);
		const plain = new Error("tsdown blew up", { cause: new Error("deeper") });
		assert.strictEqual(CatalogResolver.standIn(plain), plain);
		assert.strictEqual(CatalogResolver.standIn("a string"), "a string");
	});
});
