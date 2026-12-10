import { Effect, Result } from "effect";

/**
 * An installer call with the caller's `verify` applied: shared by `ToolInstaller`'s `provision*` calls,
 * `PackageManagerInstaller.install` and their doubles, so all of them compose it the same way.
 *
 * @remarks
 * `attempt` is the install itself, spanned in a live layer, failing with the installer's own error alone; its
 * argument says whether to skip the hit check. `evict` removes the call's entry from the tool cache. `verify` runs
 * here, outside every span, so the error it fails with is in no exit the kit records and no log line:
 *
 * - a hit that fails it is evicted and installed once more, and the fresh answer is checked again;
 * - a fresh install that fails it is evicted best-effort and fails the call with `verify`'s own error;
 * - a defect or an interruption in `verify` ends the call as it is, and nothing is evicted.
 *
 * `replaced` is `true` only when a hit failed `verify` and was installed over.
 */
export const verified = <A extends { readonly hit: boolean }, F, E, R>(
	attempt: (reinstall: boolean) => Effect.Effect<A, F>,
	evict: Effect.Effect<unknown, F>,
	reinstall: boolean,
	verify: ((answer: A) => Effect.Effect<void, E, R>) | undefined,
): Effect.Effect<{ readonly answer: A; readonly replaced: boolean }, F | E, R> =>
	Effect.gen(function* () {
		const first = yield* attempt(reinstall);
		if (verify === undefined) {
			return { answer: first, replaced: false };
		}
		// A fresh answer that failed is evicted before the failure is handed back: the next run must not find it.
		const checkFresh = (answer: A) =>
			verify(answer).pipe(Effect.catch((error) => Effect.andThen(Effect.ignore(evict), Effect.fail(error))));
		if (!first.hit) {
			yield* checkFresh(first);
			return { answer: first, replaced: false };
		}
		const checked = yield* Effect.result(verify(first));
		if (Result.isSuccess(checked)) {
			return { answer: first, replaced: false };
		}
		yield* evict;
		const second = yield* attempt(true);
		yield* checkFresh(second);
		return { answer: second, replaced: true };
	});
