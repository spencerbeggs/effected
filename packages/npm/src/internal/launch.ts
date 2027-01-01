import * as LocalExec from "@effected/commands/LocalExec";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { ChildProcess } from "effect/process";
import { PublishError } from "../PublishError.js";

/**
 * The command that runs `args` on the `binary` on `PATH`, or on a pinned
 * package `spec` fetched through the project's launcher (`pnpm dlx <spec>`).
 *
 * @remarks
 * A pinned spec with no launcher fails `PublishError` kind `"executor"` rather
 * than degrading to the `binary` on `PATH`: running the ambient tool when the
 * caller asked for a pinned one would do invisibly what the pin exists to
 * prevent. Shared by `NpmExecutor.command` (npm) and
 * `PackagePublish.publishWithProvenance` (pnpm).
 *
 * @internal
 */
export const launch = (
	binary: string,
	spec: string | undefined,
	args: ReadonlyArray<string>,
): Effect.Effect<ChildProcess.StandardCommand, PublishError, LocalExec.LocalExec> => {
	if (spec === undefined) return Effect.succeed(ChildProcess.make(binary, args));
	return Effect.gen(function* () {
		const local = yield* LocalExec.LocalExec;
		const context = yield* local.context.pipe(
			Effect.catch((cause) => Effect.fail(new PublishError({ kind: "executor", cause }))),
		);
		if (Option.isNone(context)) {
			return yield* Effect.fail(new PublishError({ kind: "executor" }));
		}
		const dlx = context.value.applyDlx(ChildProcess.make(spec, args));
		if (!ChildProcess.isStandardCommand(dlx)) {
			return yield* Effect.fail(new PublishError({ kind: "executor" }));
		}
		return dlx;
	});
};
