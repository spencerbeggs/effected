// The untrusted-mode inventory of program-running config keys (untrustedInventory.ts) held to two things: the keys
// git-config(1) documents as running a command, so a key added there without a disposition fails here; and the
// overrides the runner actually writes, so a pin dropped from Git.ts fails here. Over a scripted spawner; the
// behaviour against real git is integration/GitUntrusted*.int.test.ts.

import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, Path } from "effect";
import { Git } from "../src/Git.js";
import type { ScriptResult } from "./fixtures.js";
import { scripted } from "./fixtures.js";
import { UNTRUSTED_PROGRAM_KEYS } from "./untrustedInventory.js";

const cwd = "/repo";

/**
 * The config keys git-config(1) (Documentation/config/*.adoc, git 2.56) documents as naming a command or program to
 * run, or as gating one. Taken from the docs once; a key git adds later belongs here and then in the inventory.
 */
const DOCUMENTED_PROGRAM_KEYS = [
	"alias.<name>",
	"browser.<name>.cmd",
	"core.alternateRefsCommand",
	"core.askPass",
	"core.editor",
	"core.fsmonitor",
	"core.gitProxy",
	"core.hooksPath",
	"core.pager",
	"core.sshCommand",
	"credential.helper",
	"diff.<name>.command",
	"diff.<name>.textconv",
	"diff.external",
	"difftool.<name>.cmd",
	"filter.<name>.clean",
	"filter.<name>.process",
	"filter.<name>.smudge",
	"gc.recentObjectsHook",
	"gpg.openpgp.program",
	"gpg.program",
	"gpg.ssh.defaultKeyCommand",
	"gpg.ssh.program",
	"gpg.x509.program",
	"guitool.<name>.cmd",
	"hook.<name>.command",
	"hook.<name>.enabled",
	"hook.<name>.event",
	"include.path",
	"includeIf.<condition>.path",
	"interactive.diffFilter",
	"log.showSignature",
	"maintenance.strategy",
	"man.<name>.cmd",
	"merge.<name>.driver",
	"mergetool.<name>.cmd",
	"pager.<name>",
	"protocol.ext.allow",
	"protocol.fd.allow",
	"remote.<name>.pushurl",
	"remote.<name>.receivepack",
	"remote.<name>.uploadpack",
	"remote.<name>.url",
	"remote.<name>.vcs",
	"sequence.editor",
	"submodule.<name>.update",
	"trailer.<name>.cmd",
	"uploadpack.packObjectsHook",
	"url.<name>.insteadOf",
	"url.<name>.pushInsteadOf",
];

/** A concrete key for an inventory pattern: every placeholder becomes `x`. */
const concrete = (key: string) => key.replace(/<[a-z]+>/g, "x");

/** The `-c` pair untrusted mode must write when the repository sets `key` (and, for a switch, the user sets it too). */
const expectedPin = (key: string): string => {
	if (key === "hook.<name>.command" || key === "hook.<name>.event" || key === "hook.<name>.enabled") {
		return "hook.x.enabled=false";
	}
	return `${concrete(key)}=`;
};

/** The scoped listing a hostile checkout answers: every argv-pinned key set in local scope, a user-disabled hook. */
const HOSTILE = [
	"global\0hook.y.enabled\nfalse\0",
	...UNTRUSTED_PROGRAM_KEYS.filter((entry) => entry.via === "argv").map(
		(entry) => `local\0${concrete(entry.key).toLowerCase()}\nhostile\0`,
	),
	"local\0hook.y.enabled\ntrue\0",
].join("");

/** The `-c` pairs in front of an argv. */
const overrides = (args: ReadonlyArray<string>) => {
	const out: Array<string> = [];
	for (let index = 0; args[index] === "-c"; index += 2) out.push(args[index + 1] ?? "");
	return out;
};

const commitSpawn = Effect.gen(function* () {
	const seen: Array<ReadonlyArray<string>> = [];
	const byArgs = (args: ReadonlyArray<string>): ScriptResult => {
		seen.push(args);
		const rest = args.slice(overrides(args).length * 2);
		if (rest[0] === "config" && rest[1] === "--list") return { stdout: HOSTILE };
		if (rest[0] === "rev-parse" && rest[1] === "--show-toplevel") {
			return { stdout: rest.includes("--is-inside-work-tree") ? `${cwd}\n${cwd}/.git\ntrue\n` : `${cwd}\n` };
		}
		if (rest[0] === "config" && rest[1] === "--file") return { exit: 1 };
		return { stdout: "" };
	};
	yield* Effect.flatMap(Git, (git) => Git.withRunOptions(git.commit(cwd, "msg"), { untrusted: true })).pipe(
		Effect.provide(Git.layer),
		Effect.provide(scripted(byArgs)),
		Effect.provide(
			Layer.mergeAll(MemoryFileSystem.layerWith({ [`${cwd}/.git`]: MemoryFileSystem.directory() }), Path.layer),
		),
	);
	const commit = seen.findLast((args) => args[overrides(args).length * 2] === "commit");
	assert.isDefined(commit, "the commit spawned");
	return overrides(commit ?? []).map((pair) => pair.toLowerCase());
});

describe("untrusted mode's program-key inventory", () => {
	it("gives every documented program key a disposition", () => {
		const inventoried = new Set(UNTRUSTED_PROGRAM_KEYS.map((entry) => entry.key));
		for (const key of DOCUMENTED_PROGRAM_KEYS) assert.isTrue(inventoried.has(key), `${key} has no disposition`);
		assert.isAbove(UNTRUSTED_PROGRAM_KEYS.length, 40);
	});

	it.effect("writes a pin for every key the inventory says is pinned on the argv or fixed", () =>
		Effect.gen(function* () {
			const pins = yield* commitSpawn;
			for (const entry of UNTRUSTED_PROGRAM_KEYS) {
				if (entry.via !== "argv" && entry.via !== "fixed") continue;
				const pin = entry.via === "fixed" ? `${entry.key.toLowerCase()}=` : expectedPin(entry.key).toLowerCase();
				assert.isTrue(
					pins.some((pair) => pair.startsWith(pin)),
					`${entry.key}: no ${pin} pin among ${pins.join(" ")}`,
				);
			}
			// A switch the user set goes back to the user's value; the repository's re-enable does not stick.
			assert.include(pins, "hook.y.enabled=false");
		}),
	);
});
