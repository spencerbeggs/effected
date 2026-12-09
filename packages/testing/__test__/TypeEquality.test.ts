// Every assertion here is checked by the typecheck (`types:check`), not by the run. A negative case is pinned with
// `@ts-expect-error` on the assertion's line, so a helper that stopped rejecting it leaves an unused directive, which
// is itself a type error.

import { assert, describe, it } from "@effect/vitest";
import type { Effect } from "effect";
import { assertNotSame, assertSame } from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: `any` is the subject of the cases below.
type Any = any;

class Missing {
	readonly _tag = "Missing";
}
class Denied {
	readonly _tag = "Denied";
}
interface Fs {
	readonly read: (path: string) => string;
}
interface Net {
	readonly fetch: (url: string) => string;
}

describe("assertSame", () => {
	it("accepts identical types, unions in any order, and any, unknown and never each with itself", () => {
		assertSame<string, string>();
		assertSame<"a" | "b" | 1, 1 | "b" | "a">();
		assertSame<Any, Any>();
		assertSame<unknown, unknown>();
		assertSame<never, never>();
		assertSame<{ readonly a?: string }, { readonly a?: string }>();
		assertSame<Effect.Effect<number, Missing | Denied, Fs | Net>, Effect.Effect<number, Denied | Missing, Net | Fs>>();
	});

	it("rejects any against unknown and against a concrete type, in either order", () => {
		// @ts-expect-error any is not unknown
		assertSame<Any, unknown>();
		// @ts-expect-error unknown is not any
		assertSame<unknown, Any>();
		// @ts-expect-error any is not string
		assertSame<Any, string>();
		// @ts-expect-error string is not any
		assertSame<string, Any>();
		// @ts-expect-error never satisfies every constraint, so the any side must fail
		assertSame<never, Any>();
		// @ts-expect-error as above, with the arguments swapped
		assertSame<Any, never>();
	});

	it("rejects never against another type", () => {
		// @ts-expect-error never is not string
		assertSame<never, string>();
		// @ts-expect-error string is not never
		assertSame<string, never>();
		// @ts-expect-error never is not unknown
		assertSame<never, unknown>();
	});

	it("rejects readonly against mutable, and optional against | undefined", () => {
		// @ts-expect-error a readonly property is not a mutable one
		assertSame<{ readonly a: string }, { a: string }>();
		// @ts-expect-error an optional property is not a required one typed | undefined
		assertSame<{ a?: string }, { a: string | undefined }>();
		// @ts-expect-error a union is not one of its members
		assertSame<string | number, string>();
	});

	it("rejects an Effect whose error or requirement differs", () => {
		// @ts-expect-error the error channel differs
		assertSame<Effect.Effect<number, Missing>, Effect.Effect<number, Missing | Denied>>();
		// @ts-expect-error the requirement differs
		assertSame<Effect.Effect<number, never, Fs>, Effect.Effect<number, never, Fs | Net>>();
		// @ts-expect-error a requirement is not no requirement
		assertSame<Effect.Effect<number, never, Fs>, Effect.Effect<number>>();
	});

	it("does nothing at run time", () => {
		assert.isUndefined(assertSame<string, string>());
	});
});

describe("assertNotSame", () => {
	it("accepts types that differ, by the same rule as assertSame", () => {
		assertNotSame<Any, unknown>();
		assertNotSame<unknown, Any>();
		assertNotSame<Any, string>();
		assertNotSame<never, Any>();
		assertNotSame<never, string>();
		assertNotSame<{ readonly a: string }, { a: string }>();
		assertNotSame<{ a?: string }, { a: string | undefined }>();
		assertNotSame<Effect.Effect<number, Missing>, Effect.Effect<number, Missing | Denied>>();
		assertNotSame<Effect.Effect<number, never, Fs>, Effect.Effect<number, never, Fs | Net>>();
	});

	it("rejects the same type, any, unknown and never included", () => {
		// @ts-expect-error string is string
		assertNotSame<string, string>();
		// @ts-expect-error union order does not matter
		assertNotSame<"a" | "b", "b" | "a">();
		// @ts-expect-error any is any
		assertNotSame<Any, Any>();
		// @ts-expect-error unknown is unknown
		assertNotSame<unknown, unknown>();
		// @ts-expect-error never is never
		assertNotSame<never, never>();
		// @ts-expect-error the same Effect
		assertNotSame<Effect.Effect<number, Missing, Fs>, Effect.Effect<number, Missing, Fs>>();
	});

	it("does nothing at run time", () => {
		assert.isUndefined(assertNotSame<string, number>());
	});
});
