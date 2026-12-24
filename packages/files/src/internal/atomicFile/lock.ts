// The lock file behind `AtomicFile.withLock`: its record, when one is stale, and the
// takeover. `AtomicFile.update`'s lock is not this one (see update.ts).

import type { PlatformError } from "effect";
import { Clock, Duration, Effect, Fiber, FileSystem, Option, Path, Random, Schedule, Scope } from "effect";
import type { AtomicFileCreateOptions } from "../../AtomicFileCreate.js";
import type {
	AtomicFileLockHolder,
	AtomicFileLockOwner,
	AtomicFileLockStep,
	AtomicFileWithLockError,
	AtomicFileWithLockOptions,
} from "../../AtomicFileLock.js";
import { AtomicFileLockBusyError, AtomicFileLockConflictError, AtomicFileLockError } from "../../AtomicFileLock.js";
import { absentAsNone } from "./absent.js";
import { readCapped } from "./cappedRead.js";
import { planConfined, refusing } from "./confinement.js";
import { createWith } from "./create.js";
import type { Refused } from "./refusal.js";
import { sameBytes } from "./sameBytes.js";
import { validate, validateMode } from "./validate.js";

/** The most of a lock file that is read: this package's own is far shorter, and a longer one is not a lock it wrote. */
const LOCK_BYTES = 4096;

/**
 * A lock file's record. `token` is present on a record this package wrote and absent on one another tool wrote, which
 * is therefore never any call's own.
 */
interface Held extends AtomicFileLockHolder {
	readonly token?: string;
}

/**
 * A lock file's bytes as the holder they record, or `undefined` when they are not a lock record: JSON with a numeric
 * `pid`, a finite `at` and, when present, a string `host`. A record without a string `token` is another tool's, and
 * counts only when its `pid` names one process (a positive safe integer); this package's own may record `0`.
 */
const parseHeld = (bytes: Uint8Array): Held | undefined => {
	let value: unknown;
	try {
		value = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null) return undefined;
	const { pid, host, at, token } = value as Record<string, unknown>;
	if (typeof pid !== "number" || typeof at !== "number" || !Number.isFinite(at)) return undefined;
	if (host !== undefined && typeof host !== "string") return undefined;
	const holder: AtomicFileLockHolder = host === undefined ? { pid, at } : { pid, host, at };
	if (typeof token === "string") return { ...holder, token };
	return Number.isSafeInteger(pid) && pid > 0 ? holder : undefined;
};

/** How long a lock may be held, and how far ahead it may be dated, in milliseconds. */
interface StaleLimits {
	readonly staleAfter: number;
	readonly clockSkew: number;
}

/** Whether a lock taken at `at` is stale at `now`: too old, or dated too far ahead. */
const staleAt = (at: number, now: number, limits: StaleLimits): boolean =>
	now - at > limits.staleAfter || at - now > limits.clockSkew;

/**
 * Whether a lock record is stale by its age. Another tool's record (no `token`) may date itself in seconds, which read
 * as milliseconds is decades old, so it is stale only when it is stale read both ways. Only a time near the start of
 * 1970 reads as live in seconds, so this never keeps a stale millisecond record.
 */
const staleRecord = (held: Held, now: number, limits: StaleLimits): boolean =>
	staleAt(held.at, now, limits) && (held.token !== undefined || staleAt(held.at * 1000, now, limits));

/**
 * Whether the holder a lock records is known to be gone: only with an owner to ask, for a process id that names one
 * process, recorded on this host or with no host on either side. A probe that throws settles nothing.
 */
const holderGone = (held: Held, owner: AtomicFileLockOwner | undefined): boolean => {
	if (owner === undefined || !Number.isSafeInteger(held.pid) || held.pid <= 0) return false;
	if (held.host !== undefined && owner.host !== undefined && held.host !== owner.host) return false;
	try {
		return !owner.isAlive(held.pid);
	} catch {
		return false;
	}
};

/** What a lock path holds: nothing, a lock that is held, or one that is stale, with the exact bytes that were judged. */
type LockVerdict =
	| { readonly _tag: "Gone" }
	| { readonly _tag: "Live"; readonly holder: AtomicFileLockHolder | undefined }
	| { readonly _tag: "Stale"; readonly raw: Uint8Array };

/**
 * The body of {@link AtomicFile.withLock}: take the lock (creating it, or taking a stale one over), run the effect,
 * and release the lock when the scope that holds it closes. The caller opened the span.
 */
export const withLockWith = <A, E, R>(
	lock: string,
	effect: Effect.Effect<A, E, R>,
	options: AtomicFileWithLockOptions | undefined,
): Effect.Effect<A, E | AtomicFileWithLockError, R | FileSystem.FileSystem | Path.Path> =>
	Effect.gen(function* () {
		const confineTo: unknown = options?.confineTo;
		yield* validate("AtomicFile.withLock", confineTo, undefined);
		yield* validateMode("AtomicFile.withLock", options?.mode);
		const owner = options?.owner;
		const limits: StaleLimits = {
			staleAfter: Duration.toMillis(options?.staleAfter ?? "15 minutes"),
			clockSkew: Duration.toMillis(options?.clockSkew ?? "60 seconds"),
		};
		const refreshEvery = options?.refreshEvery === undefined ? undefined : Duration.toMillis(options.refreshEvery);
		// Written so that NaN fails it too.
		if (refreshEvery !== undefined && !(refreshEvery > 0 && refreshEvery < limits.staleAfter)) {
			return yield* Effect.die(
				new Error("AtomicFile.withLock: refreshEvery must be longer than zero and shorter than staleAfter"),
			);
		}
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;

		const inLock = <B, R2>(operation: AtomicFileLockStep, step: Effect.Effect<B, PlatformError.PlatformError, R2>) =>
			Effect.mapError(step, (cause) => AtomicFileLockError.make({ operation, lock, cause }));
		const busy = (holder?: AtomicFileLockHolder) =>
			AtomicFileLockBusyError.make({ lock, ...(holder === undefined ? {} : { holder }) });

		// Under confineTo every later call names the lock by its real path. The check runs again on each pass of the
		// wait, and before each refresh, rename, link and remove, so a directory linked elsewhere since the last check is
		// refused rather than followed. A window of the few calls between a check and its operation stays open.
		let file = lock;
		let checkLock: Effect.Effect<void, AtomicFileLockError | AtomicFileLockConflictError> = Effect.void;
		// The directory alone: a rename, a link and a remove act on an entry and never follow it, whatever it is.
		let checkDirectory: Effect.Effect<void, AtomicFileLockError> = Effect.void;
		if (typeof confineTo === "string") {
			const plan = yield* inLock("confine", planConfined(fs, path, lock, confineTo, false));
			const refuseLock = (refusal: Refused) =>
				inLock("confine", refusing(fs, path, plan.realRoot, lock, refusal, "withLock"));
			const check = inLock("confine", plan.check);
			checkLock = Effect.flatMap(
				check,
				({ refusal }): Effect.Effect<void, AtomicFileLockError | AtomicFileLockConflictError> => {
					if (refusal === undefined) return Effect.void;
					// A link at the lock path is the lock path's own entry, not an escape: the same answer as without confineTo.
					return refusal.reason === "linked-target"
						? Effect.fail(AtomicFileLockConflictError.make({ path: lock, lock, entry: "SymbolicLink" }))
						: refuseLock(refusal);
				},
			);
			checkDirectory = Effect.flatMap(check, ({ refusal }) =>
				refusal === undefined || refusal.reason === "linked-target" ? Effect.void : refuseLock(refusal),
			);
			file = plan.final;
		}
		const createOptions: AtomicFileCreateOptions = {
			...(typeof confineTo === "string" ? { confineTo } : {}),
			...(options?.mode === undefined ? {} : { mode: options.mode }),
		};

		const draws = yield* Effect.all([
			Random.nextIntBetween(0, 0x7fffffff),
			Random.nextIntBetween(0, 0x7fffffff),
			Random.nextIntBetween(0, 0x7fffffff),
		]);
		const token = draws.map((draw) => draw.toString(36)).join("");

		/** This call's lock record, dated `at`. */
		const record = (at: number): string =>
			JSON.stringify({
				pid: owner?.pid ?? 0,
				...(owner?.host === undefined ? {} : { host: owner.host }),
				at,
				token,
			});
		/** Whether a lock file's bytes are this call's own record. `token` is a string, so one without a token never is. */
		const mine = (bytes: Uint8Array): boolean => parseHeld(bytes)?.token === token;

		/** Create `entry` exclusively holding this call's record; `false` when something is already there. */
		const claim = (entry: string, operation: "create" | "takeover") =>
			Clock.currentTimeMillis.pipe(
				Effect.flatMap((now) => createWith("withLock", entry, record(now), createOptions)),
				Effect.as(true),
				Effect.catchTag("AtomicFileExistsError", () => Effect.succeed(false)),
				Effect.mapError((error) =>
					AtomicFileLockError.make({
						operation: error.operation === "confine" ? "confine" : operation,
						lock,
						cause: error.cause,
					}),
				),
			);

		/** Read `entry` as a lock: `None` when nothing is there, a conflict when it is not a regular file. */
		const readLock = (entry: string, operation: "inspect" | "takeover") =>
			inLock(operation, absentAsNone(readCapped(fs, entry, LOCK_BYTES, false, (_step, step) => step))).pipe(
				Effect.flatMap((read) =>
					Option.isSome(read) && read.value._tag === "NotRegular"
						? Effect.fail(AtomicFileLockConflictError.make({ path: lock, lock: entry, entry: read.value.entry }))
						: Effect.succeed(Option.filter(read, (found) => found._tag === "Bytes")),
				),
			);

		/** Judge what `entry` holds, by its record or, for a file that holds no record, by its modification time. */
		const inspect = (entry: string, operation: "inspect" | "takeover") =>
			Effect.gen(function* () {
				const read = yield* readLock(entry, operation);
				if (Option.isNone(read)) return { _tag: "Gone" } as const satisfies LockVerdict;
				const found = read.value;
				const now = yield* Clock.currentTimeMillis;
				const held = found.truncated ? undefined : parseHeld(found.bytes);
				if (held !== undefined) {
					if (staleRecord(held, now, limits) || holderGone(held, owner)) {
						return { _tag: "Stale", raw: found.bytes } as const satisfies LockVerdict;
					}
					const { token: _theirs, ...holder } = held;
					return { _tag: "Live", holder } as const satisfies LockVerdict;
				}
				const stale = Option.exists(found.mtime, (modified) => staleAt(modified.getTime(), now, limits));
				return stale
					? ({ _tag: "Stale", raw: found.bytes } as const satisfies LockVerdict)
					: ({ _tag: "Live", holder: undefined } as const satisfies LockVerdict);
			});

		/**
		 * Remove `entry` if it still carries this call's token; a failure is ignored. So is a refusal: an entry whose
		 * directory now leads elsewhere is left there, to age out as a dead holder's does.
		 */
		const releaseMine = (entry: string) =>
			readLock(entry, "inspect").pipe(
				Effect.flatMap((read) =>
					Option.exists(read, (found) => !found.truncated && mine(found.bytes))
						? Effect.andThen(checkDirectory, fs.remove(entry, { force: true }))
						: Effect.void,
				),
				Effect.ignore,
			);

		/**
		 * Take over the stale lock whose bytes are `raw`; `true` when this call now holds the lock. Takers are serialised
		 * by the guard, the rename hands the stale file to one of them, and the read after the rename catches a lock
		 * created in the instant since the last look: that one is linked back, never removed.
		 */
		const takeOver = (raw: Uint8Array) =>
			Effect.gen(function* () {
				const guard = `${file}.takeover`;
				if (!(yield* claim(guard, "takeover"))) {
					const verdict = yield* inspect(guard, "takeover");
					if (verdict._tag === "Live") return yield* busy();
					// A taker that died holding the guard must not block the lock for good.
					if (verdict._tag === "Stale") {
						yield* checkDirectory;
						yield* fs.remove(guard, { force: true }).pipe(Effect.ignore);
					}
					return false;
				}
				return yield* Effect.gen(function* () {
					const again = yield* inspect(file, "takeover");
					if (again._tag !== "Stale" || !sameBytes(again.raw, raw)) return false;
					const claimed = `${file}.${token}.stale`;
					yield* checkDirectory;
					// Gone since the look: its holder released it, or a rival claimed it first.
					const moved = yield* inLock("takeover", absentAsNone(fs.rename(file, claimed)));
					if (Option.isNone(moved)) return false;
					const putBack = checkDirectory.pipe(Effect.andThen(fs.link(claimed, file)), Effect.ignore);
					const discard = checkDirectory.pipe(Effect.andThen(fs.remove(claimed, { force: true })), Effect.ignore);
					const seen = yield* readLock(claimed, "takeover").pipe(
						Effect.onError(() => Effect.andThen(putBack, discard)),
					);
					const verified = Option.exists(seen, (found) => !found.truncated && sameBytes(found.bytes, raw));
					if (!verified) yield* putBack;
					yield* discard;
					return verified && (yield* claim(file, "create"));
				}).pipe(Effect.ensuring(releaseMine(guard)));
			});

		// The look comes first, so a held lock costs two calls and no temp file. A create that loses to a rival since
		// the look, and a stale guard cleared in one pass and taken in the next, each need another pass, so a few are
		// allowed; a miss after them is a rival at work.
		const acquire = Effect.gen(function* () {
			for (let attempt = 0; attempt < 3; attempt += 1) {
				yield* checkLock;
				const verdict = yield* inspect(file, "inspect");
				if (verdict._tag === "Live") return yield* busy(verdict.holder);
				if (verdict._tag === "Gone" ? yield* claim(file, "create") : yield* takeOver(verdict.raw)) return;
			}
			return yield* busy();
		});

		/**
		 * Date the lock now, if it is still this call's. The token is read and the record written through one handle, so a
		 * lock that is taken over in between is the renamed file this writes to, never the new holder's. The record is
		 * overwritten in one write that never shortens the file, spaces filling the rest, so a reader never finds it empty.
		 * Uninterruptible, so the release waits for a write that has started. A refusal is a refresh that failed: ignored.
		 */
		const refresh = Effect.andThen(
			checkDirectory,
			readCapped(
				fs,
				file,
				LOCK_BYTES,
				false,
				<B, R2>(_step: string, step: Effect.Effect<B, PlatformError.PlatformError, R2>) => step,
				{
					flag: "r+",
					settled: (_info, read) =>
						read === undefined || !mine(read.bytes)
							? Effect.void
							: Effect.gen(function* () {
									const next = new TextEncoder().encode(record(yield* Clock.currentTimeMillis));
									const padded = new Uint8Array(Math.max(next.length, read.bytes.length)).fill(0x20);
									padded.set(next);
									yield* read.handle.seek(0n, "start");
									yield* read.handle.writeAll(padded);
								}),
				},
			),
		).pipe(Effect.ignore, Effect.uninterruptible);

		// acquireRelease arms the release in the same uninterruptible step as the attempt that took the lock. The retry sits
		// outside it, so the wait stays interruptible, and the scope is this call's own, so the effect's is left alone.
		const held = Effect.acquireRelease(acquire, () => releaseMine(file));
		const timeout = options?.timeout;
		const waited =
			timeout === undefined
				? held
				: held.pipe(
						Effect.retry({
							schedule: (options?.retry ?? Schedule.spaced("25 millis")).pipe(Schedule.upTo({ duration: timeout })),
							while: (error) => error._tag === "AtomicFileLockBusyError",
						}),
					);
		// Acquired after the lock, so the scope stops it, and waits for it to end, before it releases the lock.
		const refreshed =
			refreshEvery === undefined
				? waited
				: Effect.andThen(
						waited,
						Effect.acquireRelease(
							Effect.forkDetach(refresh.pipe(Effect.delay(refreshEvery), Effect.forever)),
							Fiber.interrupt,
						),
					);
		return yield* Effect.acquireUseRelease(
			Scope.make(),
			(scope) => Effect.andThen(Scope.provide(refreshed, scope), effect),
			(scope, exit) => Scope.close(scope, exit),
		);
	});
