import type * as Types from "effect/Types";

/**
 * The constraint {@link assertSame} puts on its type arguments when they differ, so the compiler's error names both:
 * `Type 'string' does not satisfy the constraint 'TypesDiffer<string, number>'`.
 *
 * @remarks
 * It is a message, not a type to use. No ordinary type has its one property, so a type argument never satisfies it by
 * accident.
 *
 * @public
 */
export interface TypesDiffer<A, B> {
	/** The two type arguments, in the order the call gave them. */
	readonly "the types differ": { readonly first: A; readonly second: B };
}

/**
 * The constraint {@link assertNotSame} puts on its first type argument when the two are the same, so the compiler's
 * error names the type: `Type 'string' does not satisfy the constraint 'TypesMatch<string>'`.
 *
 * @remarks
 * It is a message, not a type to use. No ordinary type has its one property, so a type argument never satisfies it by
 * accident.
 *
 * @public
 */
export interface TypesMatch<T> {
	/** The type both type arguments are. */
	readonly "the types are the same": T;
}

/**
 * Compiles only when `A` and `B` are exactly the same type: a type-level assertion that the typecheck enforces and that
 * does nothing at run time.
 *
 * @remarks
 * Sameness is core's `Types.Equals`, which is stricter than mutual assignability: `any` differs from `unknown` and
 * from every other type, a `readonly` property differs from a mutable one, and an optional property differs from a
 * required one typed `| undefined`. Unions compare as sets, so member order does not matter. For a `true` or `false`
 * to hold in a type, use `Types.Equals` from `effect` directly.
 *
 * When the types differ, the error is on the call and names both types through {@link TypesDiffer}. When the
 * differing type argument is `any`, the compiler can only say that it does not satisfy `never`.
 *
 * A test file that only holds assertions still needs one runtime test, or vitest collects nothing; the typecheck
 * (`tsc --noEmit`) is what checks them.
 *
 * @example
 * ```ts
 * import { it } from "@effect/vitest";
 * import { assertSame } from "@effected/plugin/testing";
 * import { Effect, FileSystem } from "effect";
 *
 * const load = (path: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.readFileString(path));
 *
 * it("load needs FileSystem and nothing else", () => {
 *   type Load = ReturnType<typeof load>;
 *   assertSame<Effect.Services<Load>, FileSystem.FileSystem>();
 * });
 * ```
 *
 * @public
 */
export const assertSame = <
	// `any` satisfies every constraint but `never`, and `never` satisfies every constraint. So an `any` first argument
	// passes and lets the second report the mismatch by name, unless the second is `never`, which cannot fail; then the
	// `any` itself must fail against `never`. The second argument, when it is `any`, can only fail against `never`.
	A extends Types.Equals<A, B> extends true
		? unknown
		: // biome-ignore lint/suspicious/noExplicitAny: the guard tests whether A is `any`.
			Types.EqualsWith<A, any, Types.EqualsWith<B, never, never, unknown>, TypesDiffer<A, B>>,
	// biome-ignore lint/suspicious/noExplicitAny: the guard tests whether B is `any`.
	B extends Types.Equals<A, B> extends true ? unknown : Types.EqualsWith<B, any, never, TypesDiffer<A, B>>,
>(): void => {};

/**
 * Compiles only when `A` and `B` are not exactly the same type, by the same rule as {@link assertSame}: the control
 * that shows a type distinguishes what it should, and does nothing at run time.
 *
 * @remarks
 * When the types are the same, the error is on the call and names the type through {@link TypesMatch}. When both
 * are `never`, which satisfies every constraint, the compiler reports a missing argument instead.
 *
 * @example
 * ```ts
 * import { it } from "@effect/vitest";
 * import { assertNotSame } from "@effected/plugin/testing";
 *
 * it("an optional key is not a required key typed | undefined", () => {
 *   assertNotSame<{ a?: string }, { a: string | undefined }>();
 * });
 * ```
 *
 * @public
 */
export const assertNotSame = <
	// Two equal `never`s satisfy every constraint, so that one case is caught by the required argument below.
	// biome-ignore lint/suspicious/noExplicitAny: the guard tests whether A is `any`, which only `never` rejects.
	A extends Types.Equals<A, B> extends true ? Types.EqualsWith<A, any, never, TypesMatch<A>> : unknown,
	B,
>(
	..._typesMatch: Types.EqualsWith<A, never, Types.EqualsWith<B, never, [typesMatch: TypesMatch<A>], []>, []>
): void => {};
