// The body of `action init`: ask the engine, report what it wrote and what to add, and map a refusal onto the exit-code
// contract. Process globals arrive through `ActionCommandDeps`, so nothing here reads them.

import { CliRuntime } from "@effected/cli-kit";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { fromInit } from "../../render/from/init.js";
import { emit, resolveOutput } from "../output.js";
import { ActionInitError, ActionRunError } from "./errors.js";
import type { ActionCommandDeps } from "./execute.js";

/** The parsed flags of `action init`. */
export interface InitInput {
	readonly format: Option.Option<"human" | "json">;
	readonly quiet: boolean;
	readonly verbose: boolean;
	readonly name: Option.Option<string>;
	readonly description: Option.Option<string>;
	readonly force: boolean;
	readonly local: boolean;
}

/**
 * Run one `action init`.
 *
 * @remarks
 * The engine's build entry is imported here, as `action build` imports it, so `effected --version` never loads it.
 */
export const executeInit = Effect.fn("effected.cli.ActionExecuteInit.executeInit")(function* (
	input: InitInput,
	deps: ActionCommandDeps,
) {
	const output = yield* resolveOutput(input);
	const { ActionInit, ActionInitResult } = yield* Effect.promise(() => import("@effected/engine/build"));

	const refused = (error: { readonly message: string }) =>
		Effect.fail(CliRuntime.reported(new ActionInitError({ message: error.message }), 2));
	const stopped = (error: { readonly message: string }) =>
		Effect.fail(CliRuntime.reported(new ActionRunError({ message: error.message }), 3));
	const answer = yield* ActionInit.run(
		{
			...Option.match(input.name, { onNone: () => ({}), onSome: (name) => ({ name }) }),
			...Option.match(input.description, { onNone: () => ({}), onSome: (description) => ({ description }) }),
			force: input.force,
			local: input.local,
		},
		{ cwd: deps.cwd },
	).pipe(
		Effect.catchTags({
			NotAPackageError: refused,
			ActionMetadataMissingError: refused,
			ActionMetadataInvalidError: refused,
			// A symbolic link, a wrong-kind entry or an escaping path: `--force` never overrides these.
			ScaffoldConflictError: refused,
			ScaffoldExistsError: (error) =>
				Effect.fail(
					CliRuntime.reported(new ActionInitError({ message: `${error.message}: pass --force to replace them` }), 2),
				),
			ScaffoldWriteError: stopped,
			PlatformError: stopped,
		}),
	);

	// A scaffold is not a build: it writes no step summary.
	yield* emit(fromInit(answer, { cwd: deps.cwd }), output, {
		...(output.format === "json" ? { json: JSON.stringify(Schema.encodeSync(ActionInitResult)(answer)) } : {}),
		summary: false,
	});
}, SpanSeal.seal);
