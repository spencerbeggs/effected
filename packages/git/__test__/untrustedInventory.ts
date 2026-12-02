/**
 * What untrusted-repository mode does with each config key whose value git runs as a command or a program, built
 * from git-config(1) (`Documentation/config/*.adoc`, git 2.56). The structural test holds this list to the overrides
 * `Git.ts` actually writes, and to a list of the doc keys, so a new key or a dropped pin fails it. `<name>` stands for
 * a subsection (a driver, a remote, a hook's friendly name).
 *
 * Two layers. The first is the allow-list: a key in the repository's own config (local or worktree scope) that is not
 * on it refuses every member before it spawns; `allowed` marks the few program keys that are on it, each with a value
 * rule. The second, `disposition`, is what the mode does with the key where it still reaches git anyway (the user's
 * own config, a legacy remotes file, a hole in the first layer).
 *
 * - `"pinned"`: overridden on every spawn under the mode. `via` says how: a `-c` pair (`"argv"`, the only kind the
 *   test can see from a repository entry alone), a flag after the subcommand, or the spawn's environment.
 * - `"refused"`: the member fails before it spawns.
 * - `"unreachable"`: no member makes git read the key.
 * - `"left"`: a member can still run it; the TSDoc lists these members.
 */
export interface UntrustedProgramKey {
	readonly key: string;
	readonly disposition: "pinned" | "refused" | "unreachable" | "left";
	readonly via?: "argv" | "flag" | "env" | "fixed";
	readonly why: string;
	/** On the allow-list, with the value that the first layer refuses for it (none: any value passes). */
	readonly allowed?: { readonly refusedValue?: string };
}

export const UNTRUSTED_PROGRAM_KEYS: ReadonlyArray<UntrustedProgramKey> = [
	{ key: "core.fsmonitor", disposition: "pinned", via: "fixed", why: "always false" },
	{
		key: "core.hooksPath",
		disposition: "pinned",
		via: "fixed",
		why: "always /dev/null, so no hook directory runs; allowed in the repository's config for that reason",
		allowed: {},
	},
	{
		key: "hook.<name>.command",
		disposition: "pinned",
		via: "argv",
		why: "hook.<name>.enabled=false for each name the repository sets a command or event for",
	},
	{ key: "hook.<name>.event", disposition: "pinned", via: "argv", why: "as hook.<name>.command" },
	{
		key: "hook.<name>.enabled",
		disposition: "pinned",
		via: "argv",
		why: "back to the user's value when the repository flips a switch the user set",
	},
	{ key: "filter.<name>.clean", disposition: "pinned", via: "argv", why: "the user's command, else emptied" },
	{ key: "filter.<name>.smudge", disposition: "pinned", via: "argv", why: "the user's command, else emptied" },
	{ key: "filter.<name>.process", disposition: "pinned", via: "argv", why: "the user's command, else emptied" },
	{ key: "merge.<name>.driver", disposition: "pinned", via: "argv", why: "the user's command, else git merge-file" },
	{ key: "gpg.program", disposition: "pinned", via: "argv", why: "the user's value, else git's default" },
	{ key: "gpg.openpgp.program", disposition: "pinned", via: "argv", why: "the user's value, else git's default" },
	{ key: "gpg.x509.program", disposition: "pinned", via: "argv", why: "the user's value, else git's default" },
	{ key: "gpg.ssh.program", disposition: "pinned", via: "argv", why: "the user's value, else git's default" },
	{ key: "gpg.ssh.defaultKeyCommand", disposition: "pinned", via: "argv", why: "the user's value, else false" },
	{
		key: "core.alternateRefsCommand",
		disposition: "pinned",
		via: "argv",
		why: "on every spawn: the user's value, else true",
	},
	{
		key: "submodule.<name>.update",
		disposition: "pinned",
		via: "argv",
		why: "a merge mode, never a !command",
		allowed: { refusedValue: "!sh -c x" },
	},
	{ key: "core.gitProxy", disposition: "pinned", via: "env", why: "an empty GIT_PROXY_COMMAND makes git skip it" },
	{ key: "core.askPass", disposition: "pinned", via: "env", why: "GIT_ASKPASS is empty on every spawn" },
	{ key: "remote.<name>.uploadpack", disposition: "pinned", via: "flag", why: "--upload-pack=git-upload-pack" },
	{ key: "remote.<name>.receivepack", disposition: "pinned", via: "flag", why: "--receive-pack=git-receive-pack" },
	{ key: "core.editor", disposition: "pinned", via: "fixed", why: "always :" },
	{ key: "sequence.editor", disposition: "pinned", via: "fixed", why: "always :" },
	{ key: "log.showSignature", disposition: "pinned", via: "fixed", why: "always false, so log runs no gpg" },
	{ key: "protocol.ext.allow", disposition: "pinned", via: "fixed", why: "always never: ext:: runs its URL" },
	{ key: "protocol.fd.allow", disposition: "pinned", via: "fixed", why: "always never" },
	{
		key: "gc.recentObjectsHook",
		disposition: "unreachable",
		why: "maintenance.auto=false and gc.auto=0 are fixed pins, so no gc runs",
	},
	{ key: "maintenance.strategy", disposition: "unreachable", why: "no maintenance runs under the fixed pins" },
	{
		key: "include.path",
		disposition: "refused",
		why: "any include directive in local or worktree scope under the allow-list; followed under pin, its keys pinned",
	},
	{ key: "includeIf.<condition>.path", disposition: "refused", why: "as include.path" },
	{
		key: "remote.<name>.url",
		disposition: "refused",
		why: "push to a local path or file:// URL the repository names, resolved by git; network use otherwise left",
		allowed: { refusedValue: "pwn::x" },
	},
	{
		key: "remote.<name>.pushurl",
		disposition: "refused",
		why: "as remote.<name>.url",
		allowed: { refusedValue: "pwn://x" },
	},
	{
		key: "submodule.<name>.url",
		disposition: "left",
		why: "cloned from, which runs nothing of it",
		allowed: { refusedValue: "ext::sh" },
	},
	{
		key: "branch.<name>.rebase",
		disposition: "unreachable",
		why: "pull always spells --rebase or pull.rebase=false",
		allowed: { refusedValue: "interactive" },
	},
	{
		key: "alias.<name>",
		disposition: "pinned",
		via: "argv",
		why: "emptied: remote-<helper> and lfs lookups find none",
	},
	{
		key: "protocol.allow",
		disposition: "pinned",
		via: "argv",
		why: "the user's value, else user with the safe four pinned",
	},
	{
		key: "protocol.<name>.allow",
		disposition: "pinned",
		via: "argv",
		why: "the user's value, else git's built-in default",
	},
	{
		key: "credential.helper",
		disposition: "pinned",
		via: "argv",
		why: "reset with an empty value, then the user's helpers put back",
	},
	{ key: "credential.<name>.helper", disposition: "pinned", via: "argv", why: "as credential.helper" },
	{
		key: "remote.<name>.vcs",
		disposition: "pinned",
		via: "env",
		why: "GIT_PROTOCOL_FROM_USER=0 refuses a helper whose policy is user; repository aliases emptied",
	},
	{ key: "extensions.partialClone", disposition: "pinned", via: "env", why: "GIT_NO_LAZY_FETCH=1: no lazy fetch runs" },
	{ key: "remote.<name>.promisor", disposition: "pinned", via: "env", why: "as extensions.partialClone" },
	{
		key: "fetch.bundleURI",
		disposition: "unreachable",
		why: "probed: a fetch with a helper bundle URI from config runs nothing",
	},
	{ key: "bundle.<name>.uri", disposition: "unreachable", why: "as fetch.bundleURI" },
	{
		key: "url.<name>.insteadOf",
		disposition: "refused",
		why: "as remote.<name>.url, when it rewrites to a local target",
	},
	{ key: "url.<name>.pushInsteadOf", disposition: "refused", why: "as url.<name>.insteadOf" },
	{ key: "core.pager", disposition: "unreachable", why: "every spawn's stdout is a pipe" },
	{ key: "pager.<name>", disposition: "unreachable", why: "every spawn's stdout is a pipe" },
	{
		key: "diff.external",
		disposition: "unreachable",
		why: "patch members pass --no-ext-diff; the rest print no patch",
	},
	{ key: "diff.<name>.command", disposition: "unreachable", why: "as diff.external" },
	{ key: "diff.<name>.textconv", disposition: "unreachable", why: "patch members pass --no-textconv" },
	{ key: "interactive.diffFilter", disposition: "unreachable", why: "no member runs add --patch" },
	{ key: "trailer.<name>.cmd", disposition: "unreachable", why: "no member passes --trailer" },
	{ key: "difftool.<name>.cmd", disposition: "unreachable", why: "no member runs difftool" },
	{ key: "mergetool.<name>.cmd", disposition: "unreachable", why: "no member runs mergetool" },
	{ key: "man.<name>.cmd", disposition: "unreachable", why: "no member runs help" },
	{ key: "browser.<name>.cmd", disposition: "unreachable", why: "no member opens a browser" },
	{ key: "guitool.<name>.cmd", disposition: "unreachable", why: "no member runs git gui" },
	{ key: "uploadpack.packObjectsHook", disposition: "unreachable", why: "git honours it from protected config only" },
	{ key: "core.sshCommand", disposition: "left", why: "read to build the batch-mode ssh pin; GIT_SSH_COMMAND wins" },
];
