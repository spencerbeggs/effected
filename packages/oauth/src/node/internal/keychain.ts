// The system keychain, where a store keeps the key of its encrypted file. What its programs print never leaves this module.
import * as Run from "@effected/commands/Run";
import * as Effect from "effect/Effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import * as Redacted from "effect/Redacted";
import * as Stream from "effect/Stream";

/** One entry of the keychain, by the two names both systems give one. Neither is a secret: they are in process arguments. */
export interface KeychainItem {
	readonly name: string;
	readonly account: string;
}

/**
 * What a look at the keychain says. `Absent` on Linux may also be a keyring that is locked: `secret-tool` answers both
 * with exit 1 and no text. So it is never proof that a key is gone.
 */
export type Lookup =
	| { readonly _tag: "Found"; readonly key: Redacted.Redacted<string> }
	| { readonly _tag: "Absent" }
	| { readonly _tag: "Unreachable" };

/** A keychain, through the programs of one system. */
export interface Keychain {
	readonly find: (item: KeychainItem) => Effect.Effect<Lookup, never, ChildProcessSpawner.ChildProcessSpawner>;
	/** Whether the program says that it stored `key`. Read it back before relying on it. */
	readonly add: (
		item: KeychainItem,
		key: Redacted.Redacted<string>,
	) => Effect.Effect<boolean, never, ChildProcessSpawner.ChildProcessSpawner>;
	/** Removes the item if it can. */
	readonly remove: (item: KeychainItem) => Effect.Effect<void, never, ChildProcessSpawner.ChildProcessSpawner>;
}

interface Answer {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
}

/**
 * Runs one program and answers what it said, or `undefined` where it did not start, was killed or took too long: it may
 * be waiting for a prompt that nobody sees. A failure is dropped whole, since `Run`'s errors hold what the child wrote.
 */
const ask = (
	command: string,
	args: ReadonlyArray<string>,
	input?: string,
): Effect.Effect<Answer | undefined, never, ChildProcessSpawner.ChildProcessSpawner> =>
	Run.collect(
		ChildProcess.make(command, args, {
			stdin: input === undefined ? "ignore" : Stream.make(new TextEncoder().encode(input)),
		}),
		{ timeout: "30 seconds", killGrace: "1 second", maxOutputBytes: 64 * 1024 },
	).pipe(
		// The cause and not the error: a finalizer that dies turns `Run`'s failure, output and all, into a defect. An
		// interruption of the caller is not caught here.
		Effect.catchCause(() => Effect.succeed(undefined)),
	);

/** The lookup in `answer`. Only the exit code for "no such item", with nothing on stderr where that tells, is `Absent`. */
const lookupOf = (answer: Answer | undefined, isAbsent: (answer: Answer) => boolean): Lookup => {
	if (answer === undefined) return { _tag: "Unreachable" };
	const key = answer.stdout.trim();
	if (answer.exitCode === 0 && /^[0-9a-f]{64}$/.test(key)) return { _tag: "Found", key: Redacted.make(key) };
	return { _tag: isAbsent(answer) ? "Absent" : "Unreachable" };
};

const SECURITY = "/usr/bin/security";

const macos: Keychain = {
	find: ({ name, account }) =>
		Effect.map(ask(SECURITY, ["find-generic-password", "-s", name, "-a", account, "-w"]), (answer) =>
			lookupOf(answer, ({ exitCode }) => exitCode === 44),
		),
	// Without `-U` an item that is there already is an error and stays as it is.
	add: ({ name, account }, key) =>
		Effect.map(
			ask(SECURITY, ["-i"], `add-generic-password -s "${name}" -a "${account}" -w "${Redacted.value(key)}"\n`),
			(answer) => answer?.exitCode === 0,
		),
	remove: ({ name, account }) => Effect.asVoid(ask(SECURITY, ["delete-generic-password", "-s", name, "-a", account])),
};

const attributesOf = ({ name, account }: KeychainItem) => ["service", name, "account", account];

const linux: Keychain = {
	find: (item) =>
		Effect.map(ask("secret-tool", ["lookup", ...attributesOf(item)]), (answer) =>
			// With text it is a failure, such as no D-Bus session.
			lookupOf(answer, ({ exitCode, stderr }) => exitCode === 1 && stderr.trim() === ""),
		),
	// It replaces an item that is there already, without a word.
	add: (item, key) =>
		Effect.map(
			ask("secret-tool", ["store", `--label=${item.name}`, ...attributesOf(item)], Redacted.value(key)),
			(answer) => answer?.exitCode === 0,
		),
	remove: (item) => Effect.asVoid(ask("secret-tool", ["clear", ...attributesOf(item)])),
};

/** The keychain of `platform`, as `process.platform` spells it, or `undefined` where this package knows none. */
export const keychainOf = (platform: string): Keychain | undefined =>
	platform === "darwin" ? macos : platform === "linux" ? linux : undefined;
