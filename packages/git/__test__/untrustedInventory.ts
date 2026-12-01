/**
 * What untrusted-repository mode does with each config key whose value git runs as a command or a program, built
 * from git-config(1) (`Documentation/config/*.adoc`, git 2.56). The structural test holds this list to the overrides
 * `Git.ts` actually writes, and to a list of the doc keys, so a new key or a dropped pin fails it. `<name>` stands for
 * a subsection (a driver, a remote, a hook's friendly name).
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
}

export const UNTRUSTED_PROGRAM_KEYS: ReadonlyArray<UntrustedProgramKey> = [
	{ key: "core.fsmonitor", disposition: "pinned", via: "fixed", why: "always false" },
	{ key: "core.hooksPath", disposition: "pinned", via: "fixed", why: "always /dev/null, so no hook directory runs" },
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
	{ key: "core.alternateRefsCommand", disposition: "pinned", via: "argv", why: "the user's value, else true" },
	{
		key: "submodule.<name>.update",
		disposition: "pinned",
		via: "argv",
		why: "a merge mode, never a !command",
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
	{ key: "include.path", disposition: "refused", why: "any include directive in local or worktree scope" },
	{ key: "includeIf.<condition>.path", disposition: "refused", why: "as include.path" },
	{
		key: "remote.<name>.url",
		disposition: "refused",
		why: "push to a local path or file:// URL the repository chose; network use otherwise left",
	},
	{ key: "remote.<name>.pushurl", disposition: "refused", why: "as remote.<name>.url" },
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
	{ key: "alias.<name>", disposition: "unreachable", why: "members run built-in commands, never an alias" },
	{ key: "interactive.diffFilter", disposition: "unreachable", why: "no member runs add --patch" },
	{ key: "trailer.<name>.cmd", disposition: "unreachable", why: "no member passes --trailer" },
	{ key: "difftool.<name>.cmd", disposition: "unreachable", why: "no member runs difftool" },
	{ key: "mergetool.<name>.cmd", disposition: "unreachable", why: "no member runs mergetool" },
	{ key: "man.<name>.cmd", disposition: "unreachable", why: "no member runs help" },
	{ key: "browser.<name>.cmd", disposition: "unreachable", why: "no member opens a browser" },
	{ key: "guitool.<name>.cmd", disposition: "unreachable", why: "no member runs git gui" },
	{ key: "uploadpack.packObjectsHook", disposition: "unreachable", why: "git honours it from protected config only" },
	{ key: "credential.helper", disposition: "left", why: "network members need the user's credentials" },
	{ key: "core.sshCommand", disposition: "left", why: "read to build the batch-mode ssh pin; GIT_SSH_COMMAND wins" },
	{ key: "remote.<name>.vcs", disposition: "left", why: "a remote helper the network members run" },
];
