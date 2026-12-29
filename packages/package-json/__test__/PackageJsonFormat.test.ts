// Decode-free canonical sort and format, in both shapes a downstream host
// needs: `PackageJsonFormat.sortValue` (value→value) and
// `PackageJsonFormat.formatToString` (bytes→bytes). The cases named "call-site
// shape" mirror the `sort-package-json` call sites a consumer is replacing.

import { assert, describe, it } from "@effect/vitest";
import * as JsoncEdit from "@effected/jsonc/JsoncEdit";
import { Effect, Result } from "effect";
import { Package } from "../src/Package.js";
import { PackageJsonFormat, PackageJsonSyntaxError } from "../src/PackageJsonFormat.js";

const format = (source: string, options?: Parameters<typeof PackageJsonFormat.formatToString>[1]): string => {
	const result = PackageJsonFormat.formatToString(source, options);
	assert.isTrue(Result.isSuccess(result), "expected formatting to succeed");
	return (result as Result.Success<string, PackageJsonSyntaxError>).success;
};

const failure = (source: string): PackageJsonSyntaxError => {
	const result = PackageJsonFormat.formatToString(source);
	assert.isTrue(Result.isFailure(result), "expected formatting to fail");
	return (result as Result.Failure<string, PackageJsonSyntaxError>).failure;
};

describe("PackageJsonFormat.sortValue (value in, value out)", () => {
	it("orders keys canonically without a decode (call-site shape: sortPackageJson(pkg))", () => {
		const sorted = PackageJsonFormat.sortValue({ version: "1.0.0", private: true, name: "p" });
		assert.deepStrictEqual(Object.keys(sorted), ["name", "version", "private"]);
		assert.deepStrictEqual(sorted, { name: "p", version: "1.0.0", private: true });
	});

	it("alphabetizes dependency, script, engine and bin maps", () => {
		const sorted = PackageJsonFormat.sortValue({
			name: "p",
			scripts: { test: "vitest", build: "tsc" },
			dependencies: { zod: "1", axios: "2" },
		});
		assert.deepStrictEqual(Object.keys(sorted.scripts as Record<string, unknown>), ["build", "test"]);
		assert.deepStrictEqual(Object.keys(sorted.dependencies as Record<string, unknown>), ["axios", "zod"]);
	});

	it("accepts a version-less root and a private-only root", () => {
		assert.deepStrictEqual(PackageJsonFormat.sortValue({ private: true }), { private: true });
		assert.deepStrictEqual(PackageJsonFormat.sortValue({ workspaces: ["packages/*"], name: "root" }), {
			name: "root",
			workspaces: ["packages/*"],
		});
	});

	it("preserves string-form author by construction — it is never inspected", () => {
		const sorted = PackageJsonFormat.sortValue({ author: "Ann Lee <ann@x.dev> (https://x.dev)", name: "p" });
		assert.strictEqual(sorted.author, "Ann Lee <ann@x.dev> (https://x.dev)");
	});

	it("never adds or removes a key, empty maps included", () => {
		// The value path only reorders — that is what lets it return its input
		// type. Removing empty maps lives on `formatToString`, which returns a
		// string and so has no such obligation.
		assert.deepStrictEqual(PackageJsonFormat.sortValue({ name: "p", dependencies: {} }), {
			name: "p",
			dependencies: {},
		});
	});

	it("does not mutate its input", () => {
		const input = { version: "1.0.0", name: "p" };
		const sorted = PackageJsonFormat.sortValue(input);
		assert.deepStrictEqual(Object.keys(input), ["version", "name"]);
		assert.notStrictEqual(sorted, input);
	});

	it("shares nested values by reference rather than cloning", () => {
		const nested = { nested: true };
		const sorted = PackageJsonFormat.sortValue({ name: "p", custom: nested });
		assert.strictEqual(sorted.custom, nested);
	});

	it("returns a non-object unchanged rather than mangling it", () => {
		// Guards a mistyped `Json` union at a call site: an array must not become
		// an index-keyed object.
		const array = [1, 2];
		assert.strictEqual(PackageJsonFormat.sortValue(array as never), array as never);
		assert.strictEqual(PackageJsonFormat.sortValue(null as never), null as never);
		assert.strictEqual(PackageJsonFormat.sortValue("text" as never), "text" as never);
	});

	it("agrees with PackageJsonFormat.formatToString on ordering", () => {
		const value = { version: "1.0.0", scripts: { b: "2", a: "1" }, name: "p" };
		const viaValue = `${JSON.stringify(PackageJsonFormat.sortValue(value), null, 2)}\n`;
		assert.strictEqual(format(JSON.stringify(value)), viaValue);
	});
});

describe("PackageJsonFormat.formatToString accepts any syntactically valid JSON object", () => {
	it("formats a private-only manifest (call-site shape: sortPackageJson(content))", () => {
		assert.strictEqual(format('{"private": true}'), '{\n  "private": true\n}\n');
	});

	it("formats a version-less root (the tolerant-read shape)", () => {
		assert.strictEqual(
			format('{"name": "root", "workspaces": ["packages/*"], "private": true}'),
			'{\n  "name": "root",\n  "private": true,\n  "workspaces": [\n    "packages/*"\n  ]\n}\n',
		);
	});

	it("formats an empty object", () => {
		assert.strictEqual(format("{}"), "{}\n");
	});

	it("formats a manifest whose values the model would reject", () => {
		// A malformed semver and a malformed packageManager integrity: both are
		// strict-decode failures, neither is a formatting concern.
		assert.strictEqual(
			format('{"version": "1.0", "packageManager": "pnpm@nope"}'),
			'{\n  "version": "1.0",\n  "packageManager": "pnpm@nope"\n}\n',
		);
	});

	it.effect("the strict path keeps its guarantees — this is a separate capability, not a flag", () =>
		Effect.gen(function* () {
			for (const input of [{ private: true }, { name: "root", workspaces: ["packages/*"] }]) {
				const result = yield* Effect.result(Package.decode(input));
				assert.isTrue(result._tag === "Failure", `expected ${JSON.stringify(input)} to fail strict decode`);
			}
		}),
	);
});

describe("PackageJsonFormat.formatToString canonical ordering", () => {
	it("applies the canonical top-level key order", () => {
		const output = format('{"scripts": {"b": "2", "a": "1"}, "version": "1.0.0", "name": "p"}');
		assert.strictEqual(
			output,
			'{\n  "name": "p",\n  "version": "1.0.0",\n  "scripts": {\n    "a": "1",\n    "b": "2"\n  }\n}\n',
		);
	});

	it("agrees with the strict path on a fully valid manifest", () => {
		const source =
			'{\n  "version": "1.0.0",\n  "name": "p",\n  "dependencies": {\n    "b": "1",\n    "a": "2"\n  }\n}\n';
		const tolerant = format(source);
		const strict = Effect.runSync(
			Effect.map(Package.decode(JSON.parse(source) as Record<string, unknown>), (pkg) =>
				pkg.toJsonString({ indent: "preserve", sourceText: source }),
			),
		);
		assert.strictEqual(tolerant, strict);
	});
});

describe("PackageJsonFormat.formatToString preserves what it does not format", () => {
	it("leaves string-form author shorthand as a string", () => {
		assert.strictEqual(
			format('{"name": "p", "author": "Ann Lee <ann@x.dev> (https://x.dev)"}'),
			'{\n  "name": "p",\n  "author": "Ann Lee <ann@x.dev> (https://x.dev)"\n}\n',
		);
	});

	it("keeps empty dependency maps, which the strict path strips", () => {
		// The strict path strips these because the model materializes absent maps
		// as empty ones; here the key is one the author actually wrote.
		assert.strictEqual(format('{"name": "p", "dependencies": {}}'), '{\n  "name": "p",\n  "dependencies": {}\n}\n');
	});

	it("strips empty maps on request", () => {
		assert.strictEqual(format('{"name": "p", "dependencies": {}}', { stripEmpty: true }), '{\n  "name": "p"\n}\n');
	});

	it("keeps unknown fields and unusual value shapes", () => {
		assert.strictEqual(
			format('{"name": "p", "customTool": {"nested": [1, null, false]}}'),
			'{\n  "name": "p",\n  "customTool": {\n    "nested": [\n      1,\n      null,\n      false\n    ]\n  }\n}\n',
		);
	});
});

describe("PackageJsonFormat.formatToString indentation", () => {
	it("preserves tab indentation by default", () => {
		assert.strictEqual(format('{\n\t"name": "p"\n}\n'), '{\n\t"name": "p"\n}\n');
	});

	it("preserves a four-space indentation by default", () => {
		assert.strictEqual(
			format('{\n    "name": "p",\n    "private": true\n}\n'),
			'{\n    "name": "p",\n    "private": true\n}\n',
		);
	});

	it("falls back to two spaces for a single-line source", () => {
		assert.strictEqual(format('{"name":"p"}'), '{\n  "name": "p"\n}\n');
	});

	it("honors an explicit indent over the source", () => {
		assert.strictEqual(format('{\n\t"name": "p"\n}\n', { indent: 4 }), '{\n    "name": "p"\n}\n');
	});

	it("omits the trailing newline on request", () => {
		assert.strictEqual(format('{"name": "p"}', { newline: false }), '{\n  "name": "p"\n}');
	});

	it("leaves key order alone when sorting is off", () => {
		assert.strictEqual(
			format('{"version": "1.0.0", "name": "p"}', { sort: false }),
			'{\n  "version": "1.0.0",\n  "name": "p"\n}\n',
		);
	});

	it("is idempotent", () => {
		const once = format('{"version":"1.0.0","name":"p","scripts":{"b":"2","a":"1"}}');
		assert.strictEqual(format(once), once);
	});
});

describe("PackageJsonFormat.formatToString syntactic failures", () => {
	it("fails invalid-json on malformed text", () => {
		const error = failure('{"name": ');
		assert.strictEqual(error._tag, "PackageJsonSyntaxError");
		assert.strictEqual(error.reason, "invalid-json");
		assert.isDefined(error.cause);
		// The SyntaxError's own text — with the JSON position — rides on the
		// message, so callers that splice it into their own keep it.
		assert.isTrue(error.message.startsWith("package.json text is not valid JSON: "), error.message);
		assert.include(error.message, (error.cause as SyntaxError).message);
	});

	it("keeps the bare message when the invalid-json cause carries no text", () => {
		const bare = new PackageJsonSyntaxError({ reason: "invalid-json" });
		assert.strictEqual(bare.message, "package.json text is not valid JSON");
		const empty = new PackageJsonSyntaxError({ reason: "invalid-json", cause: new Error("") });
		assert.strictEqual(empty.message, "package.json text is not valid JSON");
		assert.strictEqual(
			new PackageJsonSyntaxError({ reason: "not-an-object" }).message,
			"package.json text is not a JSON object",
		);
	});

	it("splices a cross-realm-like plain { message } cause, which instanceof Error would miss", () => {
		const error = new PackageJsonSyntaxError({ reason: "invalid-json", cause: { message: "Unexpected token" } });
		assert.strictEqual(error.message, "package.json text is not valid JSON: Unexpected token");
	});

	it("fails not-an-object on a JSON array, scalar or null", () => {
		for (const source of ["[]", '"text"', "42", "null"]) {
			const error = failure(source);
			assert.strictEqual(error.reason, "not-an-object", `expected ${source} to be rejected`);
		}
	});

	it("lifts into an Effect through Effect.fromResult", () =>
		assert.strictEqual(
			Effect.runSync(Effect.fromResult(PackageJsonFormat.formatToString('{"name": "p"}'))),
			'{\n  "name": "p"\n}\n',
		));
});

// The one text→object primitive every text-path static (and
// @effected/workspaces) reads package.json through. The table is the contract:
// "not JSON" and "not an object" stay distinguishable by reason, never by
// message text.
describe("PackageJsonFormat.parseObjectResult", () => {
	const parseFailure = (text: string): PackageJsonSyntaxError => {
		const result = PackageJsonFormat.parseObjectResult(text);
		if (Result.isSuccess(result)) return assert.fail(`expected ${text} to fail`);
		return result.failure;
	};

	it("succeeds with the parsed object for an empty object", () => {
		const result = PackageJsonFormat.parseObjectResult("{}");
		if (Result.isFailure(result)) return assert.fail("expected {} to parse");
		assert.deepStrictEqual(result.success, {});
	});

	it("succeeds with the parsed object for a manifest", () => {
		const result = PackageJsonFormat.parseObjectResult('{"name": "p", "private": true}');
		if (Result.isFailure(result)) return assert.fail("expected a manifest to parse");
		assert.deepStrictEqual(result.success, { name: "p", private: true });
	});

	it("fails invalid-json, carrying the SyntaxError, on malformed text", () => {
		const error = parseFailure("{bad");
		assert.strictEqual(error.reason, "invalid-json");
		assert.instanceOf(error.cause, SyntaxError);
		assert.include(error.message, "position");
	});

	it("fails not-an-object, with no cause, for every valid non-object JSON value", () => {
		for (const text of ["null", "[]", "42", '"x"', "true"]) {
			const error = parseFailure(text);
			assert.strictEqual(error.reason, "not-an-object", `expected ${text} to be not-an-object`);
			assert.isUndefined(error.cause, `expected no cause for ${text}`);
		}
	});

	it("keeps an own __proto__ key as data and pollutes no prototype", () => {
		const result = PackageJsonFormat.parseObjectResult('{"__proto__": {"polluted": 1}, "name": "p"}');
		if (Result.isFailure(result)) return assert.fail("expected the object to parse");
		const parsed = result.success;
		assert.isTrue(Object.hasOwn(parsed, "__proto__"));
		assert.deepStrictEqual(Object.getOwnPropertyDescriptor(parsed, "__proto__")?.value, { polluted: 1 });
		assert.strictEqual(Object.getPrototypeOf(parsed), Object.prototype);
		assert.isUndefined(({} as { polluted?: unknown }).polluted);
	});

	it.effect("parseObject mirrors the Result in an Effect", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* PackageJsonFormat.parseObject('{"a": 1}'), { a: 1 });
			const invalid = yield* Effect.flip(PackageJsonFormat.parseObject("{bad"));
			assert.strictEqual(invalid.reason, "invalid-json");
			const notObject = yield* Effect.flip(PackageJsonFormat.parseObject("[]"));
			assert.strictEqual(notObject.reason, "not-an-object");
		}),
	);
});

describe("PackageJsonFormat and a leading byte order mark", () => {
	const MARK = "\uFEFF";
	const marked = `${MARK}{\r\n  "name": "a",\r\n  "version": "1.0.0"\r\n}\r\n`;
	const updated = `${MARK}{\r\n  "name": "a",\r\n  "version": "2.0.0"\r\n}\r\n`;

	it("parses the object behind the mark", () => {
		const result = PackageJsonFormat.parseObjectResult(`${MARK}{"name":"a"}`);
		if (Result.isFailure(result)) return assert.fail("expected the object to parse");
		assert.deepStrictEqual(result.success, { name: "a" });
	});

	it("keeps a leading byte order mark", () => {
		assert.strictEqual(
			format(`${MARK}{"version":"1.0.0","name":"a"}`),
			`${MARK}${format('{"version":"1.0.0","name":"a"}')}`,
		);
	});

	it("refuses a second mark, a mark in mid-document and a mark alone", () => {
		for (const source of [`${MARK}${MARK}{}`, `{${MARK}"name":"a"}`, MARK]) {
			assert.strictEqual(failure(source).reason, "invalid-json");
		}
	});

	it("modifies a marked CRLF document", () => {
		const result = PackageJsonFormat.modifyToStringResult(marked, ["version"], "2.0.0");
		if (Result.isFailure(result)) return assert.fail("expected the modification to apply");
		assert.strictEqual(result.success, updated);
	});

	it("gives edit offsets that index the text the caller passed, mark included", () => {
		const result = PackageJsonFormat.modifyResult(marked, ["version"], "2.0.0");
		if (Result.isFailure(result)) return assert.fail("expected edits");
		assert.strictEqual(result.success[0]?.offset, marked.indexOf('"1.0.0"'));
		assert.strictEqual(JsoncEdit.applyAll(marked, result.success), updated);
	});
});
