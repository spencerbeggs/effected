import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { VerifyInconclusive } from "../VerifyInconclusive.js";

/**
 * An installer call with the caller's `verify` applied: shared by `ToolInstaller`'s `provision*` calls,
 * `PackageManagerInstaller.install` and their doubles, so all of them compose it the same way.
 *
 * @remarks
 * `attempt` is the install itself, spanned in a live layer, failing with the installer's own error (and, for
 * `provisionBuild`, the caller's `build`'s); its argument says whether to skip the hit check. `evict` removes the
 * call's entry from the tool cache. `verify` runs here, outside every span, so the error it fails with is in no exit
 * the kit records and no log line:
 *
 * - a hit that fails it is evicted and installed once more, and the fresh answer is checked again;
 * - a fresh install that fails it is evicted best-effort and fails the call with `verify`'s own error;
 * - a {@link VerifyInconclusive} failure, on a hit or a fresh install, fails the call with it as it is, and nothing is
 *   evicted or installed: the check could not run, which says nothing about the entry;
 * - a defect or an interruption in `verify` ends the call as it is, and nothing is evicted.
 *
 * The eviction runs before the second install, so an install over a hit that failed `verify` never has the bad entry
 * to put back: a `provisionBuild` whose rebuild fails leaves nothing at the entry's path.
 *
 * `replaced` is `true` only when a hit failed `verify` and was installed over.
 */
export const verified = <A extends { readonly hit: boolean }, F, RA, E, R>(
	attempt: (reinstall: boolean) => Effect.Effect<A, F, RA>,
	evict: Effect.Effect<unknown, F, RA>,
	reinstall: boolean,
	verify: ((answer: A) => Effect.Effect<void, E, R>) | undefined,
): Effect.Effect<{ readonly answer: A; readonly replaced: boolean }, F | E, RA | R> =>
	Effect.gen(function* () {
		const first = yield* attempt(reinstall);
		if (verify === undefined) {
			return { answer: first, replaced: false };
		}
		// A fresh answer that failed is evicted before the failure is handed back: the next run must not find it. One
		// that could not be checked is kept.
		const checkFresh = (answer: A) =>
			verify(answer).pipe(
				Effect.catch((error) =>
					error instanceof VerifyInconclusive
						? Effect.fail(error)
						: Effect.andThen(Effect.ignore(evict), Effect.fail(error)),
				),
			);
		if (!first.hit) {
			yield* checkFresh(first);
			return { answer: first, replaced: false };
		}
		const checked = yield* Effect.result(verify(first));
		if (Result.isSuccess(checked)) {
			return { answer: first, replaced: false };
		}
		if (checked.failure instanceof VerifyInconclusive) {
			return yield* Effect.fail(checked.failure);
		}
		yield* evict;
		const second = yield* attempt(true);
		yield* checkFresh(second);
		return { answer: second, replaced: true };
	});
