// A system keychain in memory behind `ScriptedSpawner`, which answers as the two real ones were seen to.
import { ScriptedSpawner } from "@effected/commands/testing";
import { Effect, Stream } from "effect";

/** What is wrong with the keychain. `locked` is a keyring that answers a lookup as if the item were not there. */
export type Fault = "none" | "locked" | "no_session" | "not_installed" | "hangs" | "killed";

/** Text that a program prints and nobody may repeat. */
export const NOISE = "secret-noise";

/** What `spawn` gives its child on stdin. */
export const stdinOf = (spawn: ScriptedSpawner.SpawnRecord | undefined): string => {
	const stdin = spawn?.options.stdin;
	return Stream.isStream(stdin)
		? Effect.runSync(Stream.mkString(Stream.decodeText(stdin as Stream.Stream<Uint8Array>)))
		: "";
};

export const fakeKeychain = () => {
	/** Every item, by its name and account. */
	const items = new Map<string, string>();
	/** `during` runs while a program does, which is when another process may change the disk. */
	const state: { fault: Fault; refusesNew: boolean; keepsWrong: boolean; during: () => void } = {
		fault: "none",
		refusesNew: false,
		keepsWrong: false,
		during: () => {},
	};

	const failure = (command: string): ScriptedSpawner.ScriptResult | undefined => {
		switch (state.fault) {
			case "not_installed":
				return ScriptedSpawner.notFound(command);
			case "hangs":
				return { hang: true, stdout: NOISE };
			case "killed":
				return { signal: "SIGKILL", stdout: NOISE, stderr: NOISE };
			case "no_session":
				return { exit: command === "secret-tool" ? 1 : 36, stderr: `Cannot autolaunch D-Bus ${NOISE}` };
			default:
				return undefined;
		}
	};
	const keep = (item: string, key: string): ScriptedSpawner.ScriptResult => {
		if (state.refusesNew) return { exit: 1, stderr: NOISE };
		items.set(item, state.keepsWrong ? "0".repeat(64) : key);
		return {};
	};

	const macos = (args: ReadonlyArray<string>): ScriptedSpawner.ScriptResult => {
		if (args[0] === "-i") {
			const [, name, account, key] =
				/^add-generic-password -s "([^"]+)" -a "([^"]+)" -w "([^"]+)"\n$/.exec(stdinOf(spawns.at(-1))) ?? [];
			if (key === undefined) return { exit: 1, stderr: "unknown command" };
			return items.has(`${name}/${account}`) ? { exit: 45 } : keep(`${name}/${account}`, key);
		}
		const [verb, , name, , account, ...rest] = args;
		const item = `${name}/${account}`;
		const key = items.get(item);
		if (args[1] !== "-s" || args[3] !== "-a") return { exit: 2 };
		if (key === undefined || state.fault === "locked") return { exit: 44, stderr: `not found ${NOISE}` };
		if (verb === "find-generic-password" && rest.join() === "-w") return { stdout: `${key}\n` };
		if (verb === "delete-generic-password") return items.delete(item) ? { stdout: NOISE } : {};
		return { exit: 2 };
	};

	const linux = (args: ReadonlyArray<string>): ScriptedSpawner.ScriptResult => {
		const [verb, ...rest] = args;
		const label = verb === "store" ? rest.shift() : undefined;
		const [service, name, word, account] = rest;
		const item = `${name}/${account}`;
		if (service !== "service" || word !== "account" || rest.length !== 4) return { exit: 2 };
		if (state.fault === "locked") return { exit: 1, ...(verb === "store" ? { stderr: "Object does not exist" } : {}) };
		const key = items.get(item);
		if (verb === "store" && label === `--label=${name}`) return keep(item, stdinOf(spawns.at(-1)));
		if (key === undefined) return { exit: 1 };
		if (verb === "lookup") return { stdout: key };
		if (verb === "clear") return items.delete(item) ? {} : { exit: 1 };
		return { exit: 2 };
	};

	const { layer, spawns } = ScriptedSpawner.make((command, args) => {
		state.during();
		const broken = failure(command);
		if (broken !== undefined) return broken;
		if (command === "/usr/bin/security") return macos(args);
		if (command === "secret-tool") return linux(args);
		throw new Error(`the store ran ${command}`);
	});
	/** What each spawn was for, in order. */
	const steps = () =>
		spawns.map(({ args }) => {
			const verb = String(args[0]);
			if (verb === "-i" || verb === "store") return "add";
			return verb.startsWith("delete") || verb === "clear" ? "remove" : "find";
		});
	return { items, state, layer, spawns, steps };
};
