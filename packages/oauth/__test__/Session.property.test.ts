// @module-tag property
// Three programs that share one stored sign-in, driven at random: what they do, when, and what fails. The model has a
// store and a lock of its own, so that a program can die, sleep for a day or lose its lock, which the real ones allow.
import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import type { Duration, Fiber } from "effect";
import { Clock, Context, Effect, Exit, Layer, Option, Redacted } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import type { SignInRecord } from "../src/node.js";
import { Session, TokenStore, TokenStoreError } from "../src/node.js";
import * as OAuthClient from "../src/OAuthClient.js";
import * as Pkce from "../src/Pkce.js";
import type { TestAuthBehaviour } from "../src/testing.js";
import { TestAuthServer } from "../src/testing.js";
import { CLIENT_ID, REDIRECT_URI } from "./support/client.js";
import { agedLock } from "./support/lock.js";
import { Crypto } from "./support/store.js";

/**
 * Seeds count up from 1, so the sample is the first of the full run and a seed in a message replays its case.
 *
 * A seed costs about 70 ms of CPU and some 2,300 turns of the event loop, one for each sleep the test clock wakes, so
 * on a busy machine the run waits for the CPU many times longer than it uses it. The sample is therefore small. Each
 * thing that `happened` must hold is in at least 5 of the first 30 seeds, and all are there by seed 9.
 */
const SEEDS = Depth.pick({ sample: 30, full: 2_000 });
/** The control's seeds: without the lock, the issuer ends a sign-in in 7 of the first 30. */
const CONTROL_SEEDS = Depth.pick({ sample: 30, full: 40 });
const TIMEOUT = Depth.pick({ sample: 60_000, full: 600_000 });
const STEPS = 30;
const SIGN_INS = 6;
const HOUR = 3_600_000;

/** A small seeded generator. */
const random = (seed: number) => () => {
	seed = (seed * 1664525 + 1013904223) % 4294967296;
	return seed / 4294967296;
};

const BEHAVIOURS: ReadonlyArray<TestAuthBehaviour> = [
	"drop_answer",
	"offline",
	"refuse",
	"hang",
	{ status: 502, body: "bad gateway" },
];

/** What one run found wrong, and what happened in it, which shows that a run is not empty. */
interface Report {
	readonly broken: ReadonlyArray<string>;
	readonly happened: ReadonlySet<string>;
}

/** One case. With `lock: false` the lock lets everybody in at once. */
const simulate = (seed: number, { lock }: { readonly lock: boolean }) =>
	Effect.gen(function* () {
		const next = random(seed);
		const below = (n: number) => Math.floor(next() * n);
		const chance = (p: number) => next() < p;
		const broken: Array<string> = [];
		const happened = new Set<string>();

		// Every other issuer forgives nothing, and there no session sends a token again. The rest forgive one second use.
		const strict = seed % 2 === 1;
		// Half of them give tokens that outlast the run, so that a sign-in brought back after a day still shows.
		const server = TestAuthServer.make({
			grace: strict ? 0 : "1 minute",
			expiresIn: seed % 4 < 2 ? 3_600 : 90 * 86_400,
		});
		const issuer = Context.get(yield* Layer.build(server.layer), HttpClient.HttpClient);
		/** The sign-in that each token belongs to, by the number that the server gives it. */
		const signInOf = new Map<string, number>();
		const numberOf = (token: string) => token.replace(/^\D+/, "");
		const signInOfToken = (token: string) => signInOf.get(numberOf(token)) ?? assert.fail(`nobody issued ${token}`);

		const clientOver = (http: HttpClient.HttpClient) =>
			OAuthClient.make({
				issuer: server.issuer,
				clientId: CLIENT_ID,
				scopes: ["read"],
				endpoints: {
					authorization: `${server.issuer}/oauth/authorize`,
					token: `${server.issuer}/oauth/token`,
					revocation: `${server.issuer}/oauth/revoke`,
				},
			}).pipe(Effect.provideService(HttpClient.HttpClient, http));

		// Every sign-in the run may use is made before it, and stored by it.
		const plain = yield* clientOver(issuer);
		const signIns = yield* Effect.forEach(Array.from({ length: SIGN_INS }), (_, index) =>
			Effect.gen(function* () {
				const { verifier, challenge } = yield* Pkce.make;
				const url = plain.authorizeUrl({ challenge, state: "the-state", redirectUri: REDIRECT_URI });
				const { code } = yield* server.authorize(url);
				const tokens = yield* plain.exchange({ code: Redacted.make(code), verifier, redirectUri: REDIRECT_URI });
				signInOf.set(numberOf(Redacted.value(tokens.accessToken)), index);
				return tokens;
			}),
		);

		// The one place all of them share.
		let stored: SignInRecord | undefined;
		const shared = agedLock({ works: lock });
		/** The sign-ins that somebody cleared: no call that begins after that answers a token of one. */
		const over = new Set<number>();

		/** The numbers of the refresh tokens that a request took to the issuer. */
		const reached = Effect.map(
			server.requests,
			(requests) =>
				new Set(
					requests.flatMap(({ operation, form }) =>
						operation === "refresh" && typeof form.refresh_token === "string" ? [numberOf(form.refresh_token)] : [],
					),
				),
		);
		/** Those that may be in doubt although no request took them: a program died, slept or failed with them pending. */
		const excused = new Set<string>();
		const numberStored = () => numberOf(Redacted.value(stored?.tokens.accessToken ?? Redacted.make("")));
		const excuse = () => {
			if (stored?.pending !== undefined) excused.add(numberStored());
		};

		/** The wall clock that the programs share: now and then somebody sets it, by up to 2 seconds. */
		const base = yield* Clock.Clock;
		let offset = 0;
		const wall: Clock.Clock = {
			currentTimeMillisUnsafe: () => base.currentTimeMillisUnsafe() + offset,
			currentTimeMillis: Effect.sync(() => base.currentTimeMillisUnsafe() + offset),
			currentTimeNanosUnsafe: () => base.currentTimeNanosUnsafe() + BigInt(offset) * 1_000_000n,
			currentTimeNanos: Effect.sync(() => base.currentTimeNanosUnsafe() + BigInt(offset) * 1_000_000n),
			monotonicTimeNanosUnsafe: () => base.monotonicTimeNanosUnsafe(),
			monotonicTimeNanos: base.monotonicTimeNanos,
			sleep: (duration) => base.sleep(duration),
		};

		/** What the programs do when the laptop wakes. */
		let ending = false;
		let woken: () => Effect.Effect<void> = () => Effect.void;

		/** One program from its start to its death. */
		const start = (resendWithin: Duration.Input | undefined) =>
			Effect.gen(function* () {
				const program = { dead: false, signingOut: false, revoked: new Set<string>() };
				const whileAlive = Effect.suspend(() => (program.dead ? Effect.never : Effect.void));
				/** Takes a moment, in which the program can die. */
				const moment = Effect.andThen(
					Effect.suspend(() => {
						if (chance(0.03)) {
							happened.add("the clock was set");
							offset += below(4_001) - 2_000;
						}
						return chance(0.4) ? Effect.sleep(below(4_000)) : Effect.void;
					}),
					whileAlive,
				);
				const failing = Effect.suspend(() =>
					chance(0.12) ? Effect.fail(TokenStoreError.make({ reason: "io", message: "the disk is full" })) : Effect.void,
				).pipe(Effect.tapError(() => Effect.sync(excuse)));
				/** The laptop sleeps, for a day or less, and when it wakes the other programs go on beside this one. */
				const sleeping = (likely: number) =>
					Effect.suspend(() => {
						if (ending || !shared.isHeld() || !chance(likely)) return Effect.void;
						happened.add("slept");
						// Also with nothing pending yet: the time can run out in the write of `pending`, which then stays, unsent.
						if (stored !== undefined) excused.add(numberStored());
						return Effect.sleep((23 + below(4)) * HOUR).pipe(
							Effect.andThen(whileAlive),
							Effect.andThen(Effect.suspend(() => woken())),
						);
					});
				const store = TokenStore.of({
					read: Effect.gen(function* () {
						yield* moment;
						yield* sleeping(stored?.pending === undefined ? 0.02 : 0.4);
						const found = Option.fromUndefinedOr(stored);
						yield* sleeping(0.02);
						return found;
					}),
					write: (record) =>
						Effect.gen(function* () {
							yield* moment;
							yield* failing;
							stored = record;
							yield* moment;
						}),
					clear: Effect.gen(function* () {
						yield* moment;
						const access = stored === undefined ? undefined : Redacted.value(stored.tokens.accessToken);
						yield* Effect.tapError(failing, () =>
							Effect.sync(() => {
								if (access !== undefined && program.signingOut) program.revoked.add(access);
							}),
						);
						if (access !== undefined) over.add(signInOfToken(access));
						stored = undefined;
						yield* moment;
					}),
					withLock: (effect) => shared.withLock(effect, { owner: program, released: whileAlive }),
					protection: Effect.succeed("memory"),
				});
				const http = HttpClient.make((request) =>
					Effect.gen(function* () {
						yield* moment;
						const answer = yield* issuer.execute(request);
						const text = yield* answer.text;
						const issued = /"test-refresh-token-(\d+)"/.exec(text)?.[1];
						if (issued !== undefined && request.body._tag === "Uint8Array") {
							const form = new URLSearchParams(new TextDecoder().decode(request.body.body));
							signInOf.set(issued, signInOfToken(form.get("refresh_token") ?? ""));
							happened.add("refreshed");
						}
						yield* moment;
						return HttpClientResponse.fromWeb(
							request,
							new Response(text, { status: answer.status, headers: { ...answer.headers } }),
						);
					}),
				);
				const session = yield* Session.make({
					client: yield* clientOver(http),
					...(resendWithin === undefined ? {} : { resendWithin }),
				}).pipe(Effect.provideService(TokenStore, store));
				return { program, session, store };
			});
		type Program = Effect.Success<ReturnType<typeof start>>;

		/** Asks for a token, and checks that it may be answered. */
		const ask = ({ program, session }: Program, refused: string | undefined) =>
			Effect.gen(function* () {
				const overBefore = new Set(over);
				const revokedBefore = new Set(program.revoked);
				const exit = yield* Effect.exit(
					refused === undefined ? session.accessToken : session.replaceToken(Redacted.make(refused)),
				);
				if (Exit.isFailure(exit)) {
					const [reason] = exit.cause.reasons;
					if (reason?._tag === "Die") broken.push(`a call died: ${String(reason.defect)}`);
					if (reason?._tag === "Fail") {
						const { _tag, reason: why } = reason.error;
						happened.add(`${_tag} ${why}`);
						const number = numberStored();
						if (why === "in_doubt" && stored?.pending !== undefined && !excused.has(number)) {
							if (!(yield* reached).has(number)) broken.push(`sign-in ${number} is in doubt, and nothing was sent`);
						}
					}
					return;
				}
				const token = Redacted.value(exit.value);
				happened.add("answered");
				if (token === refused) broken.push(`${token} was answered to the one who said it was refused`);
				if (overBefore.has(signInOfToken(token))) broken.push(`${token} was answered after its sign-in was cleared`);
				if (revokedBefore.has(token)) broken.push(`${token} was answered by the session that had revoked it`);
			});

		const graces: ReadonlyArray<Duration.Input | undefined> = strict
			? [undefined, undefined, undefined]
			: [undefined, "30 seconds", "10 seconds"];
		const programs: Array<Program> = [];
		for (const grace of graces) programs.push(yield* start(grace));
		const fibers: Array<{ readonly program: Program; readonly fiber: Fiber.Fiber<unknown, unknown> }> = [];
		let signedIn = 0;

		const run = (effect: Effect.Effect<unknown, unknown>, program: Program) =>
			Effect.map(
				Effect.forkDetach(Effect.provideService(effect, Clock.Clock, wall)),
				(fiber) => void fibers.push({ program, fiber }),
			);
		const signOut = ({ program, session }: Program) =>
			Effect.suspend(() => {
				program.signingOut = true;
				// Whatever becomes of the revocation, the sign-in that was there is over once this has not failed on the store.
				const there = stored === undefined ? undefined : signInOfToken(Redacted.value(stored.tokens.accessToken));
				const isOver = Effect.sync(() => {
					if (there !== undefined) over.add(there);
				});
				return session.signOut.pipe(
					Effect.tap(() => isOver),
					Effect.tapError((error) => (error._tag === "OAuthRequestFailedError" ? isOver : Effect.void)),
					Effect.ensuring(
						Effect.sync(() => {
							program.signingOut = false;
						}),
					),
				);
			});
		woken = () =>
			Effect.gen(function* () {
				for (const each of programs) yield* run(chance(0.5) ? signOut(each) : ask(each, undefined), each);
			});

		for (let step = 0; step < STEPS; step++) {
			const index = below(programs.length);
			const program = programs[index] ?? assert.fail("no such program");
			const action = next();
			if (step === 0 || (action < 0.1 && signedIn < SIGN_INS)) {
				const tokens = signIns[signedIn++] ?? assert.fail("no sign-in is left");
				happened.add("signed in");
				yield* run(program.store.withLock(Effect.uninterruptible(program.store.write({ tokens }))), program);
			} else if (action < 0.18) {
				happened.add("signed out");
				yield* run(signOut(program), program);
			} else if (action < 0.24) {
				// The program dies wherever it is, and starts again. Its lock is free at once, which is told by its process id.
				happened.add("died");
				program.program.dead = true;
				excuse();
				if (shared.free(program.program)) happened.add("died at work");
				programs[index] = yield* start(graces[index]);
			} else if (action < 0.44) {
				const behaviour = BEHAVIOURS[below(BEHAVIOURS.length)] ?? "offline";
				yield* server.next(behaviour);
			} else if (action < 0.6 && stored !== undefined) {
				// One API refuses the token of all of them, or the token has ended for all of them.
				const refused = Redacted.value(stored.tokens.accessToken);
				for (const each of programs) yield* run(ask(each, refused), each);
			} else {
				for (const each of programs) yield* run(ask(each, undefined), each);
			}
			const wait = next();
			if (wait < 0.8) yield* TestClock.adjust(below(3_000));
			else if (wait < 0.97) yield* TestClock.adjust("1 hour");
			else yield* TestClock.adjust("25 hours");
		}

		// Whatever is still going on ends by itself, but for what a dead program had begun.
		ending = true;
		yield* TestClock.adjust("5 days");
		for (const { program, fiber } of fibers) {
			if (!program.program.dead && fiber.pollUnsafe() === undefined) broken.push("a call never ended");
		}
		if (yield* server.signInEnded) broken.push("the issuer saw a refresh token used twice");
		return { broken, happened } satisfies Report;
	}).pipe(Effect.scoped, Effect.provide(Crypto), Effect.provide(TestClock.layer()));

describe("three programs with one sign-in, at random", () => {
	it.live(
		`${SEEDS} runs never use a token twice, answer none that was signed out of, and never get stuck`,
		() =>
			Effect.gen(function* () {
				const happened = new Set<string>();
				for (let seed = 1; seed <= SEEDS; seed++) {
					const report = yield* simulate(seed, { lock: true });
					assert.deepStrictEqual(report.broken, [], `seed ${seed}`);
					for (const what of report.happened) happened.add(what);
				}
				for (const what of [
					"answered",
					"refreshed",
					"slept",
					"the clock was set",
					"signed out",
					"died at work",
					"SignInRequiredError none",
					"SignInRequiredError in_doubt",
					"OAuthRequestFailedError not_sent",
					"OAuthRequestFailedError no_answer",
					"OAuthRequestFailedError refused",
					"TokenStoreError io",
					"TokenStoreError busy",
				]) {
					assert.isTrue(happened.has(what), `no run had this: ${what}`);
				}
			}),
		TIMEOUT,
	);

	it.live(
		"the control: with a lock that does nothing, the issuer ends a sign-in",
		() =>
			Effect.gen(function* () {
				let ended = 0;
				for (let seed = 1; seed <= CONTROL_SEEDS; seed++) {
					const { broken } = yield* simulate(seed, { lock: false });
					if (broken.includes("the issuer saw a refresh token used twice")) ended += 1;
				}
				// Far fewer than there are, so that a small change to the session does not decide this.
				assert.isAtLeast(ended, 3);
			}),
		TIMEOUT,
	);
});
