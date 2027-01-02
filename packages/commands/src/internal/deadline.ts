import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Cause from "effect/Cause";
import * as Data from "effect/Data";
import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import type { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Ref from "effect/Ref";
import { OutputTooLargeError } from "./capture.js";
import { Attr } from "./telemetry.js";

/**
 * How a child this package stopped ended.
 *
 * @remarks
 * `escalated` is set only when the run held the grace itself (`Run.Options.killGrace`, or its default under a
 * timeout): `true` when the child outlived it and was sent `SIGKILL`. With no grace the spawner's own
 * `forceKillAfter` decides any escalation, which this package cannot observe, so `escalated` is `undefined`. `status` is `undefined` when no exit status could be read
 * after the last signal within the grace.
 */
export interface Stopped {
	readonly escalated: boolean | undefined;
	readonly status: ChildProcessSpawner.ExitStatus | undefined;
}

/**
 * The run's deadline passed and its child was stopped. Internal: `Run` maps it to `CommandFailedError` of kind
 * `"timeout"`.
 *
 * @remarks
 * It holds how the child ended and nothing the child wrote, so one that leaves `Run` unclassified is inert, and its
 * message says what it is.
 */
export class DeadlineExceededError extends Data.TaggedError("DeadlineExceededError")<{ readonly stopped: Stopped }> {
	override get message(): string {
		return "@effected/commands: a run's timeout elapsed and its child was stopped, and the run's failure left it unclassified";
	}
}

/** How to stop one child: its first signal, the command's own `forceKillAfter`, and the run's grace. */
export interface StopPolicy {
	readonly killSignal: ChildProcess.Signal | undefined;
	readonly forceKillAfter: Duration.Input | undefined;
	readonly grace: Duration.Input | undefined;
}

/**
 * Why a child is being stopped, as the stop span records it: the run's timeout, an output or line limit, or a
 * `Run.stream` whose consumer stopped reading (or whose stream ended some other way) before the child's exit was read.
 */
export type StopReason = "deadline" | "output_limit" | "closed";

/**
 * Signals the child, then waits for its exit status.
 *
 * @remarks
 * A kill that fails (the child already exited, so its group is gone) is ignored: the exit status is the answer either
 * way. Core's Node backend waits inside `kill` for the signalled group, another backend may not, so the exit status is
 * awaited after it in both cases.
 */
const signalAndWait = (
	handle: ChildProcessSpawner.ChildProcessHandle,
	options: ChildProcess.KillOptions,
): Effect.Effect<Option.Option<ChildProcessSpawner.ExitStatus>> =>
	Effect.andThen(Effect.ignore(handle.kill(options)), Effect.option(handle.exitStatus));

/**
 * Stops a running child: its first signal (`SIGTERM` unless the command names another), then, when `grace` is set and
 * the child outlives it on the Effect `Clock`, `SIGKILL`, waiting at most one more `grace` for its exit status.
 *
 * @remarks
 * With no `grace`, the first signal carries the command's own `forceKillAfter`, so the spawner escalates on native time
 * exactly as a scope close would, and the wait is as long as the spawner makes it.
 */
export const stopChild = (
	handle: ChildProcessSpawner.ChildProcessHandle,
	policy: StopPolicy,
	reason: StopReason,
): Effect.Effect<Stopped> =>
	Effect.gen(function* () {
		const first: ChildProcess.KillOptions = {
			...(policy.killSignal === undefined ? {} : { killSignal: policy.killSignal }),
			...(policy.grace === undefined && policy.forceKillAfter !== undefined
				? { forceKillAfter: policy.forceKillAfter }
				: {}),
		};
		if (policy.grace === undefined) {
			const status = yield* signalAndWait(handle, first);
			return { escalated: undefined, status: Option.getOrUndefined(status) };
		}
		const answered = yield* Effect.timeoutOption(signalAndWait(handle, first), policy.grace);
		if (Option.isSome(answered)) {
			yield* Effect.annotateCurrentSpan(Attr.escalated, false);
			return { escalated: false, status: Option.getOrUndefined(answered.value) };
		}
		yield* Effect.annotateCurrentSpan(Attr.escalated, true);
		const killed = yield* Effect.timeoutOption(signalAndWait(handle, { killSignal: "SIGKILL" }), policy.grace);
		return { escalated: true, status: Option.getOrUndefined(Option.flatten(killed)) };
	}).pipe(
		Effect.tap(() => Effect.annotateCurrentSpan(Attr.stopReason, reason)),
		SpanSeal.seal,
		Effect.withSpan("effected.commands.deadline.stopChild", { level: "Debug" }),
	);

/**
 * Runs `work` (the drain of one spawned child) under an optional deadline, and stops the child on the deadline, or,
 * when the policy has a grace, on an output overflow.
 *
 * @remarks
 * The deadline is an `Effect.sleep`, so it runs on the Effect `Clock` (a `TestClock` drives it). It starts when the
 * child has spawned. Once it fires the run fails with {@link DeadlineExceededError} whatever `work` does next: `work` keeps
 * draining both pipes while the child is stopped, so a child that writes as it exits never blocks on a full pipe, and
 * is interrupted once the stop has finished, so a grandchild that holds a pipe open cannot hold the run.
 */
export const superviseChild = <A, E, R>(
	handle: ChildProcessSpawner.ChildProcessHandle,
	work: Effect.Effect<A, E, R>,
	timeout: Duration.Input | undefined,
	policy: StopPolicy,
): Effect.Effect<A, E | DeadlineExceededError, R> =>
	Effect.gen(function* () {
		if (timeout === undefined && policy.grace === undefined) return yield* work;
		let finished: Exit.Exit<A, E>;
		if (timeout === undefined) {
			finished = yield* Effect.exit(work);
		} else {
			const fired = yield* Ref.make(false);
			const stopped = yield* Deferred.make<Stopped>();
			const watchdog = yield* Effect.forkChild(
				Effect.sleep(timeout).pipe(
					Effect.andThen(Ref.set(fired, true)),
					Effect.andThen(stopChild(handle, policy, "deadline")),
					Effect.flatMap((result) => Deferred.succeed(stopped, result)),
				),
			);
			const raced = yield* Effect.raceFirst(
				Effect.map(Effect.exit(work), (exit) => Option.some(exit)),
				Effect.as(Deferred.await(stopped), Option.none<Exit.Exit<A, E>>()),
			);
			// Once the deadline fired the run is a timeout, whether or not the drain finished while the child was stopped.
			if (Option.isNone(raced) || (yield* Ref.get(fired))) {
				return yield* new DeadlineExceededError({ stopped: yield* Deferred.await(stopped) });
			}
			yield* Fiber.interrupt(watchdog);
			finished = raced.value;
		}
		if (Exit.isFailure(finished) && policy.grace !== undefined) {
			const error = Cause.findErrorOption(finished.cause);
			if (Option.isSome(error) && error.value instanceof OutputTooLargeError) {
				yield* stopChild(handle, policy, "output_limit");
			}
		}
		return yield* finished;
	});
