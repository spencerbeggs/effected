// Unit coverage for the frontmatter $schema declaration contract and the
// registry-backed resolver (P3 Task 4). The classification properties are in
// `frontmatter-resolver.property.test.ts`.
//
// The design doc's "$schema declarations" section is prescriptive: the
// four-variant classification (ByUrl / ByPath / Inline / ByName), the
// last-@ name[@version] split, the X[.Y[.Z]] integers-only version grammar,
// day-one EXACT version-segment resolution (prefix resolution is a documented
// future minor), and the unresolvable-version vs unknown-name distinction.
//
// Naming note: the design's indicative error names (SchemaDeclarationMissing,
// SchemaNameUnknown, SchemaVersionUnresolvable) finalize here with the house
// Error suffix; the declaration union members carry the SchemaResolver.Declaration
// prefix so the package index stays collision-free.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Result, Schema } from "effect";
import * as SchemaResolver from "../src/SchemaResolver.js";

const Skill = Schema.Struct({ $schema: Schema.optionalKey(Schema.String), title: Schema.String });
const BlogPost = Schema.Struct({ slug: Schema.String });

describe("SchemaResolver.classifyResult", () => {
	it("classifies a string containing :// as ByUrl", () => {
		const result = SchemaResolver.classifyResult("https://example.com/schema.json");
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		assert.instanceOf(result.success, SchemaResolver.DeclarationByUrl);
		assert.strictEqual(result.success.url, "https://example.com/schema.json");
	});

	it("classifies ./, ../ and / leading strings as ByPath", () => {
		for (const path of ["./schemas/skill.json", "../shared/skill.json", "/abs/skill.json"]) {
			const result = SchemaResolver.classifyResult(path);
			assert.isTrue(Result.isSuccess(result), path);
			if (Result.isFailure(result)) return;
			assert.instanceOf(result.success, SchemaResolver.DeclarationByPath);
			assert.strictEqual(result.success.path, path);
		}
	});

	it("classifies a mapping as Inline carrying the document", () => {
		const document = { type: "object", properties: { title: { type: "string" } } };
		const result = SchemaResolver.classifyResult(document);
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		assert.instanceOf(result.success, SchemaResolver.DeclarationInline);
		assert.deepStrictEqual(result.success.document, document);
	});

	it("classifies a bare name with no version", () => {
		const result = SchemaResolver.classifyResult("blog-post");
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		assert.instanceOf(result.success, SchemaResolver.DeclarationByName);
		assert.strictEqual(result.success.name, "blog-post");
		assert.isFalse(Object.hasOwn(result.success, "version"));
	});

	it("splits name and version at the last @", () => {
		const result = SchemaResolver.classifyResult("skill@2.1.0");
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		assert.instanceOf(result.success, SchemaResolver.DeclarationByName);
		assert.strictEqual(result.success.name, "skill");
		assert.strictEqual(result.success.version, "2.1.0");
	});

	it("keeps a leading npm scope @ with the name", () => {
		const scoped = SchemaResolver.classifyResult("@savvy/skill@2.1.0");
		assert.isTrue(Result.isSuccess(scoped));
		if (Result.isFailure(scoped)) return;
		assert.instanceOf(scoped.success, SchemaResolver.DeclarationByName);
		assert.strictEqual(scoped.success.name, "@savvy/skill");
		assert.strictEqual(scoped.success.version, "2.1.0");

		const bare = SchemaResolver.classifyResult("@savvy/skill");
		assert.isTrue(Result.isSuccess(bare));
		if (Result.isFailure(bare)) return;
		assert.instanceOf(bare.success, SchemaResolver.DeclarationByName);
		assert.strictEqual(bare.success.name, "@savvy/skill");
		assert.isFalse(Object.hasOwn(bare.success, "version"));
	});

	it("accepts one, two and three integer version segments", () => {
		for (const [declaration, version] of [
			["skill@2", "2"],
			["okf/concept@0.1", "0.1"],
			["skill@2.1.0", "2.1.0"],
		] as const) {
			const result = SchemaResolver.classifyResult(declaration);
			assert.isTrue(Result.isSuccess(result), declaration);
			if (Result.isFailure(result)) return;
			assert.instanceOf(result.success, SchemaResolver.DeclarationByName);
			assert.strictEqual(result.success.version, version);
		}
	});

	it("rejects version junk as a typed error", () => {
		for (const junk of [
			"skill@2.1.0-beta",
			"skill@2.1.0+build",
			"skill@^2.0",
			"skill@~2",
			"skill@>1.0",
			"skill@2.1.0.4",
			"skill@",
			"skill@x",
			"skill@2.",
			"skill@.1",
			"a@b@c",
		]) {
			const result = SchemaResolver.classifyResult(junk);
			assert.isTrue(Result.isFailure(result), junk);
			if (Result.isSuccess(result)) return;
			assert.instanceOf(result.failure, SchemaResolver.SchemaDeclarationInvalidError);
		}
	});

	it("rejects non-string non-mapping values and the empty string", () => {
		for (const value of ["", 42, true, null, undefined, ["skill"]]) {
			const result = SchemaResolver.classifyResult(value);
			assert.isTrue(Result.isFailure(result), String(value));
			if (Result.isSuccess(result)) return;
			assert.instanceOf(result.failure, SchemaResolver.SchemaDeclarationInvalidError);
		}
	});
});

describe("SchemaResolver.declarationOfResult", () => {
	it("extracts and classifies the $schema key as Option.some", () => {
		const result = SchemaResolver.declarationOfResult({ $schema: "skill@2.1.0", title: "t" });
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		assert.isTrue(Option.isSome(result.success));
		if (Option.isNone(result.success)) return;
		assert.instanceOf(result.success.value, SchemaResolver.DeclarationByName);
		assert.strictEqual(result.success.value.name, "skill");
	});

	it("yields Option.none for a missing declaration by default", () => {
		const result = SchemaResolver.declarationOfResult({ title: "t" });
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		assert.isTrue(Option.isNone(result.success));
	});

	it("hands the absent case to the resolver seam as undefined via Option.getOrUndefined", () => {
		const result = SchemaResolver.declarationOfResult({ title: "t" });
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		assert.isUndefined(Option.getOrUndefined(result.success));
	});

	it("fails typed for a missing declaration under requireDeclaration", () => {
		const result = SchemaResolver.declarationOfResult({ title: "t" }, { requireDeclaration: true });
		assert.isTrue(Result.isFailure(result));
		if (Result.isSuccess(result)) return;
		assert.instanceOf(result.failure, SchemaResolver.SchemaDeclarationMissingError);
	});

	it("returns the bare declaration, not an Option, under requireDeclaration", () => {
		const result = SchemaResolver.declarationOfResult({ $schema: "skill@2.1.0" }, { requireDeclaration: true });
		assert.isTrue(Result.isSuccess(result));
		if (Result.isFailure(result)) return;
		// The required overload's success is `SchemaResolver.Declaration`, so it feeds
		// the resolver seam directly with no `Option` to unwrap.
		const declaration: SchemaResolver.Declaration = result.success;
		assert.isFalse(Option.isOption(declaration));
		assert.instanceOf(declaration, SchemaResolver.DeclarationByName);
		assert.strictEqual(declaration.name, "skill");
	});

	it("still propagates an invalid declaration under requireDeclaration", () => {
		const result = SchemaResolver.declarationOfResult({ $schema: 42 }, { requireDeclaration: true });
		assert.isTrue(Result.isFailure(result));
		if (Result.isSuccess(result)) return;
		assert.instanceOf(result.failure, SchemaResolver.SchemaDeclarationInvalidError);
	});

	it("treats non-mapping data as carrying no declaration", () => {
		for (const data of [null, undefined, "title: x", 42, ["a"]]) {
			const result = SchemaResolver.declarationOfResult(data);
			assert.isTrue(Result.isSuccess(result), String(data));
			if (Result.isFailure(result)) return;
			assert.isTrue(Option.isNone(result.success), String(data));
		}
	});

	it("propagates an invalid declaration value as a typed error", () => {
		const result = SchemaResolver.declarationOfResult({ $schema: 42 });
		assert.isTrue(Result.isFailure(result));
		if (Result.isSuccess(result)) return;
		assert.instanceOf(result.failure, SchemaResolver.SchemaDeclarationInvalidError);
	});
});

describe("SchemaResolver.fromRegistry", () => {
	const resolver = SchemaResolver.fromRegistry({
		"skill@2.1.0": Skill,
		"blog-post": BlogPost,
	});

	const declare = (value: string) => {
		const result = SchemaResolver.classifyResult(value);
		assert.isTrue(Result.isSuccess(result), value);
		if (Result.isFailure(result)) throw new Error("unreachable");
		return result.success;
	};

	it.effect("resolves an identically written versioned registration", () =>
		Effect.gen(function* () {
			const schema = yield* resolver.resolve(declare("skill@2.1.0"), {});
			assert.strictEqual(schema, Skill);
		}),
	);

	it.effect("resolves a versionless registration for a versionless declaration", () =>
		Effect.gen(function* () {
			const schema = yield* resolver.resolve(declare("blog-post"), {});
			assert.strictEqual(schema, BlogPost);
		}),
	);

	it.effect("fails SchemaNameUnknownError for an unregistered name", () =>
		Effect.gen(function* () {
			const failure = yield* Effect.flip(resolver.resolve(declare("mystery"), {}));
			assert.instanceOf(failure, SchemaResolver.SchemaNameUnknownError);
		}),
	);

	it.effect("distinguishes a legal-but-unresolvable version prefix from an unknown name", () =>
		Effect.gen(function* () {
			// skill@2 is legal grammar (one segment) but resolves only against an
			// identically written registration — day-one exact matching, the
			// documented prefix-resolution future minor must NOT fire.
			const failure = yield* Effect.flip(resolver.resolve(declare("skill@2"), {}));
			assert.instanceOf(failure, SchemaResolver.SchemaVersionUnresolvableError);
			if (failure instanceof SchemaResolver.SchemaVersionUnresolvableError) {
				assert.strictEqual(failure.name, "skill");
				assert.strictEqual(failure.version, "2");
			}
		}),
	);

	it.effect("resolves an identically written partial version", () =>
		Effect.gen(function* () {
			const partial = SchemaResolver.fromRegistry({ "skill@2": Skill });
			const schema = yield* partial.resolve(declare("skill@2"), {});
			assert.strictEqual(schema, Skill);
		}),
	);

	it.effect(
		"fails SchemaVersionUnresolvableError for a versionless declaration against versioned-only registrations",
		() =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(resolver.resolve(declare("skill"), {}));
				assert.instanceOf(failure, SchemaResolver.SchemaVersionUnresolvableError);
				if (failure instanceof SchemaResolver.SchemaVersionUnresolvableError) {
					assert.strictEqual(failure.name, "skill");
					assert.isFalse(Object.hasOwn(failure, "version"));
				}
			}),
	);

	it.effect(
		"fails SchemaVersionUnresolvableError for a versioned declaration against a versionless-only registration",
		() =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(resolver.resolve(declare("blog-post@1"), {}));
				assert.instanceOf(failure, SchemaResolver.SchemaVersionUnresolvableError);
			}),
	);

	it.effect("compares version segments numerically, not textually", () =>
		Effect.gen(function* () {
			// "identically-written" modulo integer value: 02.1.00 and 2.1.0 carry
			// the same one-to-three integer segments.
			const schema = yield* resolver.resolve(declare("skill@02.1.00"), {});
			assert.strictEqual(schema, Skill);
		}),
	);

	it.effect("cannot resolve url, path or inline declarations", () =>
		Effect.gen(function* () {
			for (const value of ["https://example.com/s.json", "./local/s.json"]) {
				const failure = yield* Effect.flip(resolver.resolve(declare(value), {}));
				assert.instanceOf(failure, SchemaResolver.SchemaNameUnknownError);
			}
			const inline = SchemaResolver.classifyResult({ type: "object" });
			assert.isTrue(Result.isSuccess(inline));
			if (Result.isFailure(inline)) return;
			const failure = yield* Effect.flip(resolver.resolve(inline.success, {}));
			assert.instanceOf(failure, SchemaResolver.SchemaNameUnknownError);
		}),
	);

	it.effect("fails SchemaDeclarationMissingError when handed no declaration", () =>
		Effect.gen(function* () {
			const failure = yield* Effect.flip(resolver.resolve(undefined, { title: "t" }));
			assert.instanceOf(failure, SchemaResolver.SchemaDeclarationMissingError);
		}),
	);

	it("throws at construction for a registration key outside the name grammar", () => {
		assert.throws(() => SchemaResolver.fromRegistry({ "skill@^2.0": Skill }));
		assert.throws(() => SchemaResolver.fromRegistry({ "https://example.com/s.json": Skill }));
		assert.throws(() => SchemaResolver.fromRegistry({ "": Skill }));
	});

	it("throws at construction for registrations that collide numerically", () => {
		assert.throws(() => SchemaResolver.fromRegistry({ "skill@2.1.0": Skill, "skill@02.1.00": BlogPost }));
	});
});

describe("the resolver seam", () => {
	it.effect("supports whole-data dispatch with zero declaration handling", () =>
		Effect.gen(function* () {
			// The OKF model: the resolver sees the whole decoded frontmatter and
			// keys on OKF's `type` field, ignoring $schema entirely — no OKF code
			// in this package.
			const okf: SchemaResolver.SchemaResolver = {
				resolve: (_declaration, data) => {
					const record = data as { readonly type?: string };
					return record.type === "concept"
						? Effect.succeed(Skill)
						: Effect.fail(new SchemaResolver.SchemaDeclarationMissingError());
				},
			};
			const schema = yield* okf.resolve(undefined, { type: "concept", title: "t" });
			assert.strictEqual(schema, Skill);
			const failure = yield* Effect.flip(okf.resolve(undefined, { type: "log" }));
			assert.instanceOf(failure, SchemaResolver.SchemaDeclarationMissingError);
		}),
	);
});
