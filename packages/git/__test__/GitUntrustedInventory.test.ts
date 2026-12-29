// The untrusted-mode inventory of program-running config keys (untrustedInventory.ts) held to two things: the keys
// git-config(1) documents as running a command, so a key added there without a disposition fails here; and the
// overrides the runner actually writes, so a pin dropped from Git.ts fails here. Over a scripted spawner; the
// behaviour against real git is integration/GitUntrusted*.int.test.ts.

import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Layer, Path } from "effect";
import type { RawScopedConfigEntry } from "../src/Git.js";
import { Git, GitCommandError, untrustedOverridesFor } from "../src/Git.js";
import type { ScriptResult } from "./fixtures.js";
import { scripted } from "./fixtures.js";
import { UNTRUSTED_PROGRAM_KEYS } from "./untrustedInventory.js";

const cwd = "/repo";

/**
 * The config keys git-config(1) (Documentation/config/*.adoc, git 2.56) documents as naming a command or program to
 * run, or as gating one. Taken from the docs once; a key git adds later belongs here and then in the inventory.
 */
const DOCUMENTED_PROGRAM_KEYS = [
	"branch.<name>.rebase",
	"submodule.<name>.url",
	"remote.<name>.promisor",
	"protocol.<name>.allow",
	"protocol.allow",
	"bundle.<name>.uri",
	"fetch.bundleURI",
	"extensions.partialClone",
	"credential.<name>.helper",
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

/** A concrete key for an inventory pattern, as git lists it: every placeholder becomes `x`, all lower case. */
const concrete = (key: string) => key.replace(/<[a-z]+>/g, "x").toLowerCase();

/** The `-c` pair the second layer must write when the repository sets `key`. */
const expectedPin = (key: string): string => {
	if (key.startsWith("hook.<name>.")) return "hook.x.enabled=false";
	if (key === "credential.<name>.helper") return "credential.helper=";
	if (key === "protocol.<name>.allow") return "protocol.x.allow=user";
	return `${concrete(key)}=`;
};

/** A hostile listing: every argv-pinned key set in local scope, beside a user-scope helper and a user-disabled hook. */
const HOSTILE: ReadonlyArray<RawScopedConfigEntry> = [
	{ scope: "global", key: "hook.y.enabled", value: "false" },
	{ scope: "global", key: "credential.helper", value: "user-helper" },
	...UNTRUSTED_PROGRAM_KEYS.filter((entry) => entry.via === "argv").map((entry) => ({
		scope: "local",
		key: concrete(entry.key),
		value: "hostile",
	})),
	{ scope: "local", key: "hook.y.enabled", value: "true" },
];

/** The `-c` pairs in an argv. */
const pairs = (args: ReadonlyArray<string>) =>
	args.filter((_, index) => args[index - 1] === "-c").map((pair) => pair.toLowerCase());

/** The listing a scripted checkout answers, as `git config --list --show-scope -z` prints it. */
const listing = (entries: ReadonlyArray<RawScopedConfigEntry>) =>
	entries.map((entry) => `${entry.scope}\0${entry.key}\n${entry.value}\0`).join("");

/** The environment of each `ls-files` spawn `underMode` made. */
const memberEnvs: Array<Readonly<Record<string, string | undefined>>> = [];

/** `lsFiles` under untrusted mode over a scripted checkout whose config lists `entries`. */
const underMode = (entries: ReadonlyArray<RawScopedConfigEntry>) =>
	Effect.flatMap(Git, (git) => Git.withRunOptions(git.lsFiles(cwd), { untrusted: true })).pipe(
		Effect.provide(Git.layer),
		Effect.provide(
			scripted((args, env): ScriptResult => {
				if (args.includes("ls-files")) memberEnvs.push(env);
				const rest = args.slice(args.findIndex((arg, index) => arg !== "-c" && args[index - 1] !== "-c"));
				if (rest[0] === "config" && rest[1] === "--list") return { stdout: listing(entries) };
				if (rest[0] === "rev-parse" && rest[1] === "--show-toplevel") {
					return { stdout: `${cwd}\n${cwd}/.git\ntrue\n` };
				}
				if (rest[0] === "config" && rest[1] === "--file") return { exit: 1 };
				return { stdout: "" };
			}),
		),
		Effect.provide(
			Layer.mergeAll(MemoryFileSystem.layerWith({ [`${cwd}/.git`]: MemoryFileSystem.directory() }), Path.layer),
		),
	);

/** What `git clone` writes for an ordinary checkout, which the allow-list must pass. */
const ORDINARY: ReadonlyArray<RawScopedConfigEntry> = [
	"core.repositoryformatversion=0",
	"core.filemode=true",
	"core.bare=false",
	"core.logallrefupdates=true",
	"core.ignorecase=true",
	"core.precomposeunicode=true",
	"remote.origin.url=https://github.com/a/r.git",
	"remote.origin.fetch=+refs/heads/*:refs/remotes/origin/*",
	"branch.main.remote=origin",
	"branch.main.merge=refs/heads/main",
	"user.email=a@example.com",
].map((pair) => {
	const [key = "", value = ""] = pair.split("=");
	return { scope: "local", key, value };
});

describe("untrusted mode's program-key inventory", () => {
	it("gives every documented program key a disposition", () => {
		const inventoried = new Set(UNTRUSTED_PROGRAM_KEYS.map((entry) => entry.key));
		for (const key of DOCUMENTED_PROGRAM_KEYS) assert.isTrue(inventoried.has(key), `${key} has no disposition`);
		assert.isAbove(UNTRUSTED_PROGRAM_KEYS.length, 50);
	});

	it.effect(
		"first layer: every inventoried key in repository scope is refused, an allowed one for its refused value",
		() =>
			Effect.gen(function* () {
				for (const entry of UNTRUSTED_PROGRAM_KEYS) {
					const key = concrete(entry.key);
					if (entry.allowed !== undefined && entry.allowed.refusedValue === undefined) {
						// Allowed with any value: it passes.
						yield* underMode([...ORDINARY, { scope: "local", key, value: "hostile" }]);
						continue;
					}
					const value = entry.allowed?.refusedValue ?? "hostile";
					const error = yield* Effect.flip(underMode([...ORDINARY, { scope: "local", key, value }]));
					assert.instanceOf(error, GitCommandError, entry.key);
					if (!(error instanceof GitCommandError)) continue;
					assert.strictEqual(error.reason, "repository-config", entry.key);
					assert.deepStrictEqual(error.keys, [key], entry.key);
				}
			}),
	);

	it.effect("first layer: what git writes for an ordinary checkout passes, worktree scope is held to it too", () =>
		Effect.gen(function* () {
			memberEnvs.length = 0;
			yield* underMode(ORDINARY);
			// The environment pins ride every spawn: no lazy fetch, no transport whose policy is user, no replace
			// object, and a grafts file that cannot exist.
			assert.strictEqual(memberEnvs.at(-1)?.GIT_NO_LAZY_FETCH, "1");
			assert.strictEqual(memberEnvs.at(-1)?.GIT_PROTOCOL_FROM_USER, "0");
			assert.strictEqual(memberEnvs.at(-1)?.GIT_NO_REPLACE_OBJECTS, "1");
			assert.strictEqual(memberEnvs.at(-1)?.GIT_GRAFT_FILE, "/dev/null/effected-git-no-grafts");
			const error = yield* Effect.flip(
				underMode([...ORDINARY, { scope: "worktree", key: "core.fsmonitor", value: "x" }]),
			);
			assert.instanceOf(error, GitCommandError);
			if (error instanceof GitCommandError) assert.deepStrictEqual(error.keys, ["core.fsmonitor"]);
			// The user's own config is never refused.
			yield* underMode([...ORDINARY, { scope: "global", key: "core.fsmonitor", value: "x" }]);
		}),
	);

	it.effect("first layer: a credential in a refused key's subsection is masked in keys and the message", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				underMode([
					...ORDINARY,
					{ scope: "local", key: "url.https://alice:TOKEN@github.com/.insteadof", value: "https://github.com/" },
				]),
			);
			assert.instanceOf(error, GitCommandError);
			if (!(error instanceof GitCommandError)) return;
			assert.deepStrictEqual(error.keys, ["url.https://<redacted>@github.com/.insteadof"]);
			assert.notInclude(error.message, "TOKEN");
			// The message is the display line: no key (a subsection is text git printed), neither the discovery read the
			// caller never ran, nor the repository's directory. The keys are on `keys` and in `messageWithOutput`.
			assert.strictEqual(error.message, error.display);
			assert.include(error.messageWithOutput(), "url.https://<redacted>@github.com/.insteadof");
			assert.notInclude(error.message, "--show-scope");
			assert.notInclude(error.message, error.cwd);
			// The display line counts the keys instead of naming them: a key's subsection is free text.
			assert.strictEqual(error.display, "untrusted mode refuses repository config outside its allow-list (1 key)");
		}),
	);

	it.effect("first layer: a credential holding whitespace in a refused key's subsection is masked too", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				underMode([...ORDINARY, { scope: "local", key: "url.https://u:to ken@h/.insteadof", value: "https://h/" }]),
			);
			assert.instanceOf(error, GitCommandError);
			if (!(error instanceof GitCommandError)) return;
			assert.deepStrictEqual(error.keys, ["url.https://<redacted>@h/.insteadof"]);
			assert.notInclude(error.message, "ken");
		}),
	);

	it.effect(
		"first layer: the keys admitted for ordinary checkouts pass, and each value-ruled one refuses a hostile value",
		() =>
			Effect.gen(function* () {
				const admitted: ReadonlyArray<readonly [string, string]> = [
					["pull.rebase", "true"],
					["pull.rebase", "merges"],
					["remote.origin.tagopt", "--no-tags"],
					["remote.origin.prune", "true"],
					["remote.origin.prunetags", "true"],
					["core.autocrlf", "input"],
					["lfs.repositoryformatversion", "0"],
					["branch.main.vscode-merge-base", "origin/main"],
					["branch.main.github-pr-owner-number", "acme#widget#12"],
					["core.eol", "lf"],
					["core.safecrlf", "warn"],
					["index.sparse", "false"],
					["index.version", "4"],
					["init.defaultbranch", "main"],
					["pull.ff", "only"],
					["commit.gpgsign", "true"],
					["tag.gpgsign", "true"],
					["core.hookspath", ".husky"],
					["filter.lfs.clean", "git-lfs clean -- %f"],
					["filter.lfs.smudge", "git-lfs smudge -- %f"],
					["filter.lfs.process", "git-lfs filter-process"],
					["filter.lfs.required", "true"],
				];
				yield* underMode([...ORDINARY, ...admitted.map(([key, value]) => ({ scope: "local", key, value }))]);
				const hostile: ReadonlyArray<readonly [string, string]> = [
					["pull.rebase", "interactive"],
					["pull.rebase", "i"],
					["remote.origin.tagopt", "--upload-pack=evil"],
					["filter.lfs.clean", "evil -- %f"],
					["filter.lfs.smudge", "git-lfs smudge -- %f; evil"],
					["filter.lfs.process", "evil"],
					["filter.lfs.required", "false"],
					["remote.origin.url", "/srv/local.git"],
					["remote.origin.url", "file:///srv/local.git"],
					["remote.origin.pushurl", "../sibling.git"],
					["submodule.m.url", "./vendor/m.git"],
				];
				for (const [key, value] of hostile) {
					const error = yield* Effect.flip(underMode([...ORDINARY, { scope: "local", key, value }]));
					assert.instanceOf(error, GitCommandError, `${key}=${value}`);
					if (error instanceof GitCommandError) assert.deepStrictEqual(error.keys, [key], `${key}=${value}`);
				}
			}),
	);

	it("second layer: writes a pin for every key the inventory says is pinned on the argv or fixed", () => {
		const { read, write } = untrustedOverridesFor(HOSTILE, []);
		for (const set of [read, write]) {
			const pins = pairs(set.args);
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
			// The credential reset comes after every other pin, the user's helper put back after it.
			assert.deepStrictEqual(pins.slice(-2), ["credential.helper=", "credential.helper=user-helper"]);
		}
	});
});
