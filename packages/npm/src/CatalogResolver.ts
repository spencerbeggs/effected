// The `CatalogResolver` service contract for resolving pnpm `catalog:`
// specifiers, plus its no-op default layer.
//
// Both errors it can raise live in sibling modules (`DependencyResolutionError`
// in `WorkspaceResolver.ts`, `CatalogAssemblyError` in its own module), and
// neither imports this one, so the edges run one way and `noImportCycles`
// stays satisfied. `standIn` reads both at runtime.

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { CatalogAssemblyError, chainHoldsOutput } from "./CatalogAssemblyError.js";
import { commandStandIn, isCommandError, read } from "./internal/resolverOutput.js";
import { DependencyResolutionError } from "./WorkspaceResolver.js";

/**
 * Contract for resolving pnpm `catalog:` dependency specifiers to concrete
 * version ranges.
 *
 * `rangeOf` takes a package name and an optional catalog name
 * (`Option.none()` selects the default catalog) and returns the configured
 * range as `Option.some`, or `Option.none()` when the specifier is absent
 * from the catalog. By convention the error channel is reserved for a
 * failure in the resolution mechanism itself — an unmatched package or
 * catalog name is an `Option.none()` success, never an error. A failure to
 * *assemble* the catalogs (an unreadable or malformed catalog source)
 * surfaces typed as a {@link CatalogAssemblyError}; any other mechanism
 * failure is a {@link DependencyResolutionError}.
 *
 * This is a contract-only service: {@link CatalogResolver.noop} is the sole
 * implementation this package ships, and it resolves nothing. Real consumers
 * (e.g. `@effected/workspaces`) provide a working implementation at the
 * application boundary.
 *
 * @example
 * ```ts
 * import { Effect, Option } from "effect";
 * import { CatalogResolver } from "@effected/npm";
 *
 * const program = Effect.gen(function* () {
 *   const resolver = yield* CatalogResolver;
 *   return yield* resolver.rangeOf("effect", Option.none());
 * });
 *
 * Effect.runPromise(Effect.provide(program, CatalogResolver.noop));
 * // => Option.none()
 * ```
 *
 * @public
 */
export class CatalogResolver extends Context.Service<
	CatalogResolver,
	{
		readonly rangeOf: (
			packageName: string,
			catalog: Option.Option<string>,
		) => Effect.Effect<Option.Option<string>, CatalogAssemblyError | DependencyResolutionError>;
	}
>()("@effected/npm/CatalogResolver") {
	/**
	 * No-op default: `rangeOf` always succeeds with `Option.none()`, never
	 * consulting an actual catalog. A pure `Layer.succeed`, bound to a const
	 * so it memoizes by reference — the layer is built once, not once per
	 * reference to `CatalogResolver.noop`.
	 */
	static readonly noop: Layer.Layer<CatalogResolver> = Layer.succeed(CatalogResolver, {
		rangeOf: () => Effect.succeed(Option.none()),
	});

	/**
	 * The failure a span that encloses a {@link CatalogResolver} or {@link WorkspaceResolver} call may see in place of
	 * `error`, as a stand-in that holds nothing a child process printed; `error` itself when it holds nothing to
	 * withhold.
	 *
	 * @remarks
	 * A resolver may run a subprocess (a config dependency's hook replay), and a span ends with the exit of the effect
	 * it wraps, which a tracer may render, serialize or walk. A veil protects only the span that applies it, so each
	 * span that encloses a resolver call applies its own, with this as its stand-in. It is total over what can reach
	 * such a span, typed or elected to a defect:
	 *
	 * - a {@link CatalogAssemblyError}: {@link CatalogAssemblyError.standIn}, its withheld cause replaced;
	 * - a {@link DependencyResolutionError} with a `cause`: the same specifier and reason over a stand-in cause (an
	 *   assembly error's or a command error's stand-in, or a fixed explanatory error for any other cause, which a
	 *   third-party resolver over a subprocess could fill with what its child printed);
	 * - `@effected/commands`' `CommandFailedError` or `CommandOutputError`, recognised by `_tag` (this vocabulary
	 *   module may not import the runner): an error of the same tag, kind, command, redacted arguments, exit code and
	 *   signal with no captured stream, as `OutputVeil.commandStandIn` keeps. A command error reaches the span on its
	 *   own when core elects it to a defect (a finalizer of the spawn died beside it), so no resolver error was built
	 *   around it;
	 * - any other value whose cause chain holds one of those (a thrown wrapper): a fixed explanatory error, since the
	 *   wrapper's own text may quote it.
	 *
	 * Anything else is returned as it is. The stand-in is a new value and the original is untouched, so with
	 * `OutputVeil`'s veil the caller still receives the original.
	 *
	 * @param error - A failure or defect that reached the span.
	 * @returns the value the span may hold in its place
	 *
	 * @example
	 * ```ts
	 * import { OutputVeil } from "@effected/commands";
	 * import { CatalogResolver } from "@effected/npm";
	 * import { Effect, Option } from "effect";
	 *
	 * const rangeOfEffect = OutputVeil.unveiled(
	 *   Effect.fn("MyTool.rangeOfEffect")(function* () {
	 *     const resolver = yield* CatalogResolver;
	 *     return yield* resolver.rangeOf("effect", Option.none());
	 *   }, OutputVeil.veil(CatalogResolver.standIn)),
	 * );
	 * ```
	 */
	static readonly standIn = (error: unknown): unknown => {
		if (error instanceof CatalogAssemblyError) return CatalogAssemblyError.standIn(error);
		if (error instanceof DependencyResolutionError) {
			if (error.cause === undefined) return error;
			const cause =
				error.cause instanceof CatalogAssemblyError
					? CatalogAssemblyError.standIn(error.cause)
					: isCommandError(error.cause)
						? commandStandIn(error.cause)
						: new Error("the resolution failure's cause is withheld from this span; the caller's error carries it");
			return cause === error.cause
				? error
				: DependencyResolutionError.make({ specifier: error.specifier, reason: error.reason, cause });
		}
		if (isCommandError(error)) return commandStandIn(error);
		if (chainHoldsOutput(read(error, "cause"))) {
			return new Error("a failure whose cause holds a resolver's output, withheld from this span");
		}
		return error;
	};
}
