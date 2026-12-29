import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Exit, Option, PlatformError, Result, Schema } from "effect";
import { PackageDecodeError } from "../src/Package.js";
import {
	PackageJsonFile,
	PackageJsonNotFoundError,
	PackageJsonParseError,
	PackageJsonReadError,
} from "../src/PackageJsonFile.js";
import { PackageJsonSyntaxError } from "../src/PackageJsonFormat.js";

const FILE = "/repo/package.json";
const PROFILE = ["okfit", "profile"] as const;
const SECRET = "CONTENT-MARK";

const withText = (text: string | Uint8Array) => MemoryFileSystem.layerWithPath({ [FILE]: text });
const withJson = (value: unknown) => withText(JSON.stringify(value));

/** Every rendering of a failure a log or a tracer would make, joined. */
const renderings = (error: Error) =>
	[
		error.message,
		error.stack,
		inspect(error, { depth: null, showHidden: true }),
		JSON.stringify(error),
		Cause.pretty(Cause.fail(error)),
	].join("\n");

describe("PackageJsonFile.readField", () => {
	it.effect("reads a nested field and decodes it alone, whatever the rest of the manifest holds", () =>
		Effect.gen(function* () {
			const value = yield* PackageJsonFile.readField(FILE, PROFILE, Schema.String);
			assert.deepStrictEqual(value, Option.some("./okfit-profile.toml"));
		}).pipe(
			// `name`, `version` and `license` would each fail `read` and `readManifest`.
			Effect.provide(
				withJson({ name: 7, version: "nope", license: {}, okfit: { profile: "./okfit-profile.toml", other: 1 } }),
			),
		),
	);

	it.effect("a one-segment path reads a top-level key, and the schema's own transformation applies", () =>
		Effect.gen(function* () {
			const value = yield* PackageJsonFile.readField(FILE, ["count"], Schema.NumberFromString);
			assert.deepStrictEqual(value, Option.some(42));
		}).pipe(Effect.provide(withJson({ count: "42" }))),
	);

	it.effect("a key holding a dot is one segment, and a number indexes an array", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(
				yield* PackageJsonFile.readField(FILE, ["a.b", 1, "c"], Schema.String),
				Option.some("found"),
			);
			assert.deepStrictEqual(yield* PackageJsonFile.readField(FILE, ["a.b", 2], Schema.String), Option.none());
		}).pipe(Effect.provide(withJson({ "a.b": [0, { c: "found" }] }))),
	);

	it.effect("an absent field, or an absent ancestor, is none; a present null is decoded", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(
				yield* PackageJsonFile.readField(FILE, ["okfit", "missing"], Schema.String),
				Option.none(),
			);
			assert.deepStrictEqual(yield* PackageJsonFile.readField(FILE, ["missing", "x"], Schema.String), Option.none());
			assert.deepStrictEqual(yield* PackageJsonFile.readField(FILE, ["nil"], Schema.Null), Option.some(null));
			const error = yield* Effect.flip(PackageJsonFile.readField(FILE, ["nil"], Schema.String));
			assert.instanceOf(error, PackageDecodeError);
		}).pipe(Effect.provide(withJson({ okfit: {}, nil: null }))),
	);

	it.effect("an ancestor that cannot hold the next segment fails PackageDecodeError naming where", () =>
		Effect.gen(function* () {
			for (const [field, at] of [
				[["text", "x"], '["text"]'],
				[["nil", "x"], '["nil"]'],
				[["list", "x"], '["list"]'],
				[["object", 0], '["object"]'],
				[["object", "text", "x"], '["object"]["text"]'],
			] as const) {
				const error = yield* Effect.flip(PackageJsonFile.readField(FILE, field, Schema.Unknown));
				if (!(error instanceof PackageDecodeError)) return assert.fail(inspect(error));
				assert.include((error.cause as Error).message, `at ${at}`);
				assert.notInclude(renderings(error), SECRET);
			}
		}).pipe(Effect.provide(withJson({ text: SECRET, nil: null, list: [SECRET], object: { text: SECRET } }))),
	);

	it.effect("a value the schema refuses fails PackageDecodeError with the full field path, and no content", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				PackageJsonFile.readField(FILE, ["okfit"], Schema.Struct({ profile: Schema.Number })),
			);
			if (!(error instanceof PackageDecodeError)) return assert.fail(inspect(error));
			assert.include((error.cause as Error).message, 'at ["okfit"]["profile"]');
			assert.notInclude(renderings(error), SECRET);
		}).pipe(Effect.provide(withJson({ okfit: { profile: SECRET } }))),
	);

	it.effect("text that is not JSON fails PackageJsonParseError without quoting it", () =>
		Effect.gen(function* () {
			// The control: V8's own error quotes the text.
			const host = Result.try(() => JSON.parse(SECRET) as unknown);
			assert.include(Result.isFailure(host) ? String(host.failure) : "", SECRET.slice(0, 4));

			const error = yield* Effect.flip(PackageJsonFile.readField(FILE, PROFILE, Schema.String));
			if (!(error instanceof PackageJsonParseError)) return assert.fail(inspect(error));
			assert.strictEqual(error.path, FILE);
			assert.instanceOf(error.cause, PackageJsonSyntaxError);
			assert.strictEqual((error.cause as PackageJsonSyntaxError).reason, "invalid-json");
			assert.notInclude(renderings(error), SECRET.slice(0, 4));
		}).pipe(Effect.provide(withText(SECRET))),
	);

	it.effect("JSON that is not an object fails PackageJsonParseError as not-an-object", () =>
		Effect.gen(function* () {
			for (const text of ["null", "[]", "7", JSON.stringify(SECRET)]) {
				const error = yield* Effect.flip(
					PackageJsonFile.readField(FILE, PROFILE, Schema.String).pipe(Effect.provide(withText(text))),
				);
				if (!(error instanceof PackageJsonParseError)) return assert.fail(inspect(error));
				assert.strictEqual((error.cause as PackageJsonSyntaxError).reason, "not-an-object", text);
				assert.notInclude(renderings(error), SECRET);
			}
		}),
	);

	it.effect("a leading byte order mark is skipped, and bytes that are not UTF-8 fail PackageJsonParseError", () =>
		Effect.gen(function* () {
			const bytes = new TextEncoder().encode('{"a":"b"}');
			const read = PackageJsonFile.readField(FILE, ["a"], Schema.String);
			assert.deepStrictEqual(
				yield* read.pipe(Effect.provide(withText(new Uint8Array([0xef, 0xbb, 0xbf, ...bytes])))),
				Option.some("b"),
			);
			const broken = bytes.slice();
			broken[6] = 0xff;
			assert.instanceOf(yield* Effect.flip(read.pipe(Effect.provide(withText(broken)))), PackageJsonParseError);
		}),
	);

	it.effect("of duplicate keys the last one is read, at every level", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* PackageJsonFile.readField(FILE, PROFILE, Schema.String), Option.some("third"));
		}).pipe(Effect.provide(withText('{"okfit":{"profile":"first"},"okfit":{"profile":"second","profile":"third"}}'))),
	);

	it.effect("only own keys are read: __proto__ is data, and an inherited name is absent", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* PackageJsonFile.readField(FILE, PROFILE, Schema.String), Option.none());
			assert.deepStrictEqual(
				yield* PackageJsonFile.readField(FILE, ["__proto__", ...PROFILE], Schema.String),
				Option.some("polluted"),
			);
			for (const name of ["constructor", "toString", "hasOwnProperty"]) {
				assert.deepStrictEqual(yield* PackageJsonFile.readField(FILE, [name], Schema.Unknown), Option.none(), name);
			}
			assert.isUndefined(({} as Record<string, unknown>).okfit);
		}).pipe(Effect.provide(withText('{"__proto__":{"okfit":{"profile":"polluted"}}}'))),
	);

	it.effect("__proto__ on an empty object is absent, not Object.prototype", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* PackageJsonFile.readField(FILE, ["__proto__"], Schema.Unknown), Option.none());
		}).pipe(Effect.provide(withText("{}"))),
	);

	it.effect("a field nested past 256 levels fails typed under a recursive schema, never a stack overflow", () =>
		Effect.gen(function* () {
			const nested = (depth: number) => `{"a":${"[".repeat(depth)}${"]".repeat(depth)}}`;
			const read = PackageJsonFile.readField(FILE, ["a"], Schema.Json);
			assert.isTrue(Option.isSome(yield* read.pipe(Effect.provide(withText(nested(256))))));
			for (const depth of [257, 200_000]) {
				const error = yield* Effect.flip(read.pipe(Effect.provide(withText(nested(depth)))));
				assert.instanceOf(error, PackageDecodeError);
			}
		}),
	);

	it.effect("an absent file, or an absent directory above it, fails PackageJsonNotFoundError, confined or not", () =>
		Effect.gen(function* () {
			for (const target of ["/repo/absent.json", "/repo/absent/package.json"]) {
				for (const options of [undefined, { confineTo: "/repo" }, { confineTo: "/repo", links: "resolve" as const }]) {
					const error = yield* Effect.flip(PackageJsonFile.readField(target, PROFILE, Schema.String, options));
					if (!(error instanceof PackageJsonNotFoundError)) return assert.fail(inspect(error));
					assert.strictEqual(error.path, target);
				}
			}
		}).pipe(Effect.provide(withJson({}))),
	);

	it.effect("anything but a regular file fails PackageJsonReadError", () =>
		Effect.gen(function* () {
			for (const target of ["/repo", "/pipe"]) {
				const error = yield* Effect.flip(PackageJsonFile.readField(target, PROFILE, Schema.String));
				if (!(error instanceof PackageJsonReadError)) return assert.fail(inspect(error));
				assert.strictEqual((error.cause as { readonly _tag: string })._tag, "AtomicFileNotRegularError");
				assert.isFalse("maxBytes" in error);
			}
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath({ [FILE]: "{}", "/pipe": MemoryFileSystem.special("FIFO") })),
		),
	);
});

describe("PackageJsonFile.readField maxBytes", () => {
	const text = JSON.stringify({ okfit: { profile: SECRET } });

	it.effect("a file of exactly maxBytes reads; one byte over fails PackageJsonReadError, unparsed", () =>
		Effect.gen(function* () {
			const read = (maxBytes: number) => PackageJsonFile.readField(FILE, PROFILE, Schema.String, { maxBytes });
			assert.deepStrictEqual(yield* read(text.length), Option.some(SECRET));
			const error = yield* Effect.flip(read(text.length - 1));
			if (!(error instanceof PackageJsonReadError)) return assert.fail(inspect(error));
			assert.instanceOf(error.cause, PlatformError.PlatformError);
			assert.include((error.cause as Error).message, `${text.length - 1} bytes`);
			assert.strictEqual(error.maxBytes, text.length - 1);
			assert.include(error.message, `larger than ${text.length - 1} bytes`);
			assert.notInclude(renderings(error), SECRET);
		}).pipe(Effect.provide(withText(text))),
	);

	it.effect("the default bound is 1 MiB", () =>
		Effect.gen(function* () {
			const padded = (size: number) => `{"a":1}${" ".repeat(size - 7)}`;
			const read = PackageJsonFile.readField(FILE, ["a"], Schema.Number);
			assert.deepStrictEqual(yield* read.pipe(Effect.provide(withText(padded(1_048_576)))), Option.some(1));
			assert.instanceOf(
				yield* Effect.flip(read.pipe(Effect.provide(withText(padded(1_048_577))))),
				PackageJsonReadError,
			);
		}),
	);

	it.effect("a bound that is not a non-negative safe integer is a defect, so the read cannot be unbounded", () =>
		Effect.gen(function* () {
			for (const maxBytes of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
				const exit = yield* Effect.exit(PackageJsonFile.readField(FILE, PROFILE, Schema.String, { maxBytes }));
				assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit), String(maxBytes));
			}
		}).pipe(Effect.provide(withText(text))),
	);

	it.effect("an empty field path is a defect: it would be the whole manifest", () =>
		Effect.gen(function* () {
			// The type refuses it; a cast reaches the runtime guard.
			const none = [] as unknown as readonly [string];
			const exit = yield* Effect.exit(PackageJsonFile.readField(FILE, none, Schema.Unknown));
			assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit));
		}).pipe(Effect.provide(withText(text))),
	);
});

describe("PackageJsonFile.readField confineTo", () => {
	const OUTSIDE = JSON.stringify({ okfit: { profile: SECRET } });
	const seed = {
		"/repo/plain/package.json": '{"okfit":{"profile":"inside"}}',
		"/outside/package.json": OUTSIDE,
		"/repo/linked/package.json": MemoryFileSystem.symlink("/outside/package.json"),
		"/repo/escape": MemoryFileSystem.symlink("/outside"),
		"/repo/node_modules/pkg": MemoryFileSystem.symlink("../plain"),
	};
	const env = MemoryFileSystem.layerWithPath(seed);
	const read = (target: string, options?: { readonly confineTo?: string; readonly links?: "resolve" }) =>
		PackageJsonFile.readField(target, PROFILE, Schema.String, options);

	/** The refusal is `@effected/files`' own, whole, as the read error's cause. */
	const assertRefused = (error: unknown) => {
		if (!(error instanceof PackageJsonReadError)) return assert.fail(inspect(error));
		assert.isTrue((error.cause as { readonly isConfinementRefusal?: boolean }).isConfinementRefusal);
		assert.notInclude(renderings(error), SECRET);
	};

	it.effect("reads inside the root", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* read("/repo/plain/package.json", { confineTo: "/repo" }), Option.some("inside"));
		}).pipe(Effect.provide(env)),
	);

	it.effect("refuses a linked file, a linked directory and a path outside, each followed when unconfined", () =>
		Effect.gen(function* () {
			for (const target of ["/repo/linked/package.json", "/repo/escape/package.json", "/outside/package.json"]) {
				assert.deepStrictEqual(yield* read(target), Option.some(SECRET), target);
				assertRefused(yield* Effect.flip(read(target, { confineTo: "/repo" })));
				assertRefused(yield* Effect.flip(read(target, { confineTo: "/repo", links: "resolve" })));
			}
		}).pipe(Effect.provide(env)),
	);

	it.effect('a package linked inside the root (pnpm) needs links: "resolve"', () =>
		Effect.gen(function* () {
			const target = "/repo/node_modules/pkg/package.json";
			assertRefused(yield* Effect.flip(read(target, { confineTo: "/repo" })));
			assert.deepStrictEqual(yield* read(target, { confineTo: "/repo", links: "resolve" }), Option.some("inside"));
		}).pipe(Effect.provide(env)),
	);

	it.effect("a directory swapped for a link between the check and the open is refused, never returned", () => {
		const swap = MemoryFileSystem.makeInterleave(
			(fs) => fs.rename("/repo/plain", "/repo/was").pipe(Effect.andThen(fs.symlink("/outside", "/repo/plain"))),
			{ path: "/repo/plain/package.json" },
		);
		return Effect.gen(function* () {
			assertRefused(yield* Effect.flip(read("/repo/plain/package.json", { confineTo: "/repo" })));
			assert.strictEqual(swap.ran, 1);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults: { open: swap } })));
	});
});
