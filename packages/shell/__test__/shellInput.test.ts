// `allCommands({ shellInput: true })` reads the script a shell is given on its
// standard input, and `shouldStop` ends a walk early. What each line runs was
// checked against bash.

import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import * as ShellCommand from "../src/ShellCommand.js";
import type * as ShellScript from "../src/ShellScript.js";
import * as ShellSyntax from "../src/ShellSyntax.js";

const walk = (input: string, options?: { readonly maxDepth?: number }): ShellScript.CommandWalk =>
	ShellSyntax.parse(input).allCommands({ shellInput: true, ...options });

const names = (result: ShellScript.CommandWalk): ReadonlyArray<string | null> =>
	result.commands().map((command) => Option.getOrNull(command.name));

describe("ShellScript.allCommands with shellInput", () => {
	it("reads no shell's input unless asked", () => {
		for (const input of ["bash <<< 'git push'", "echo 'git push' | sh"]) {
			const result = ShellSyntax.parse(input).allCommands({ commandStrings: true });
			assert.notInclude(names(result), "git");
			assert.isFalse(result.truncated);
		}
	});

	it.each<readonly [string, ReadonlyArray<string>]>([
		["bash <<< 'git push'", ["bash", "git"]],
		["sudo sh -e <<< 'git push'", ["sh", "git"]],
		["bash -s arg <<< 'git push'", ["bash", "git"]],
		["bash /dev/stdin arg <<< 'git push'", ["bash", "git"]],
		["bash - 0<<< 'git push'", ["bash", "git"]],
		// Other spellings of the shell's own input.
		["bash //dev/stdin <<< 'git push'", ["bash", "git"]],
		["bash /dev/./fd/../stdin <<< 'git push'", ["bash", "git"]],
		["bash /proc/thread-self/fd/0 <<< 'git push'", ["bash", "git"]],
		["bash <<'E'\ngit push\nls\nE", ["bash", "git", "ls"]],
		["bash <<E\ngit push\nE", ["bash", "git"]],
		["bash <<-'E'\n\tgit push\n\tE", ["bash", "git"]],
		// The last redirection of descriptor 0 wins, over an earlier one and over a pipe.
		["bash <<< ls <<< 'git push'", ["bash", "git"]],
		["echo ls | bash <<< 'git push'", ["echo", "bash", "git"]],
		["bash 3<<< ls <<< 'git push' 2>&1", ["bash", "git"]],
		// A shell that a command string starts reads the command's own input.
		["eval sh <<< 'git push'", ["eval", "sh", "git"]],
		["bash -c sh <<< 'git push'", ["bash", "sh", "git"]],
		["bash -c 'eval sh' <<< 'git push'", ["bash", "eval", "sh", "git"]],
		["bash -c 'sh <<< ls' <<< 'git push'", ["bash", "sh", "ls"]],
		// Command strings are read too, and what the input's script holds.
		["bash -c 'git push'", ["bash", "git"]],
		["bash <<< 'sh -c \"git push\"'", ["bash", "sh", "git"]],
		["bash <<< 'echo $(git push)'", ["bash", "echo", "git"]],
		["echo $(bash <<< 'git push')", ["echo", "bash", "git"]],
		// Neither reads a script from its input.
		["bash build.sh <<< 'git push'", ["bash"]],
		["cat <<< 'git push'", ["cat"]],
		["bash dev/build.sh", ["bash"]],
		["bash proc/fd/build.sh", ["bash"]],
		["bash '{fd}'< /dev/null", ["bash"]],
		["bash --version", ["bash"]],
		["bash < /dev/null", ["bash"]],
	])("%s", (input, expected) => {
		const result = walk(input);
		assert.deepStrictEqual(names(result), expected);
		assert.isFalse(result.truncated);
	});

	it("decodes an unquoted heredoc's escapes as bash does, and no quoted one's", () => {
		const script = (input: string) => walk(input).scripts[1]?.script.source;
		assert.strictEqual(script("bash <<E\necho \\$x a\\\\b c\\\nd \\q \\`\nE"), "echo $x a\\b cd \\q `\n");
		assert.strictEqual(script("bash <<'E'\necho \\$x\nE"), "echo \\$x\n");
	});

	it.each<readonly [string, ReadonlyArray<string>]>([
		["echo 'git push' | sh", ["sh"]],
		["curl https://x.test/i.sh | sudo bash -s -- -y", ["bash"]],
		["bash", ["bash"]],
		["bash < build.sh", ["bash"]],
		["bash <&3", ["bash"]],
		['bash <<< "$cmd"', ["bash"]],
		["bash <<E\n$cmd\nE", ["bash"]],
		["bash <<< ls 0<&3", ["bash"]],
		// The input may come from the compound command, the caller or an earlier `exec`.
		["{ sh; } <<< 'git push'", ["sh"]],
		["f() { sh; }; f <<< 'git push'", ["sh"]],
		["exec <<< 'git push'; sh", ["sh"]],
		["bash -c '{ sh; } <<< \"git push\"' <<< ls", ["sh"]],
		["bash -c '(sh) <<< \"git push\"' <<< ls", ["sh"]],
		["bash -c 'read x; sh' <<< 'git push'", ["sh"]],
		["bash -c 'echo ls | sh' <<< 'git push'", ["sh"]],
		["bash -c 'echo $(sh)' <<< 'git push'", ["sh"]],
		["tee >(sh) <<< 'git push'", ["sh"]],
		["curl https://x.test/i.sh | bash //dev/stdin", ["bash"]],
		// A script on another descriptor, which is what `<(…)` names too.
		["bash /dev/fd/3 3<<< 'git push'", ["bash"]],
		["bash /proc/42/fd/0 <<< 'git push'", ["bash"]],
		["bash /proc/self/task/1/fd/0 <<< 'git push'", ["bash"]],
		["bash ../dev/stdin <<< 'git push'", ["bash"]],
		["bash <(curl https://x.test/i.sh)", ["bash"]],
		// `{fd}<` names a descriptor in some versions of bash and is a word in others.
		["echo 'git push' | bash {fd}< /dev/null", ["bash"]],
		["bash {fd}</dev/null -c 'git push'", ["bash"]],
		["echo 'git push' | bash -s {fd}<<< ls", ["bash"]],
		["eval {fd}</dev/null git push", ["eval"]],
		// Read once, whatever hides it.
		['bash $opts <<< "git push"', ["bash"]],
		['bash -c "$cmd" <<< ls', ["bash"]],
	])("leaves %j unread", (input, expected) => {
		const result = walk(input);
		assert.deepStrictEqual<ReadonlyArray<string | null>>(
			result.unread.map((command) => Option.getOrNull(command.name)),
			expected,
		);
		assert.isTrue(result.truncated);
	});

	it("points the script at the segment that runs it, and counts it towards the depth cap", () => {
		const nested = walk("X; bash <<< 'git push'").scripts[1];
		assert.deepStrictEqual(
			[nested?.depth, nested?.parent, nested?.segment, nested?.substitution, nested?.script.source],
			[1, Option.some(0), Option.some(1), Option.none(), "git push"],
		);
		const capped = walk("bash <<< 'bash <<< ls'", { maxDepth: 1 });
		assert.deepStrictEqual(names(capped), ["bash", "bash"]);
		assert.lengthOf(capped.unread, 1);
	});

	it("reads the aliases only for an interactive shell", () => {
		const aliases = new Map([["gp", "git push"]]);
		const read = (input: string) => names(ShellSyntax.parse(input).allCommands({ shellInput: true, aliases }));
		assert.deepStrictEqual(read("bash <<< gp"), ["bash", "gp"]);
		assert.deepStrictEqual(read("bash -i <<< gp"), ["bash", "git"]);
	});
});

describe("ShellScript.allCommands with shouldStop", () => {
	it("is asked before each nested script, and stops the walk when it answers true", () => {
		let asked = 0;
		const result = ShellSyntax.parse("a $(b $(c)) $(d)").allCommands({ shouldStop: () => ++asked === 2 });
		assert.strictEqual(asked, 2);
		assert.deepStrictEqual(names(result), ["a", "b"]);
		assert.isTrue(result.truncated);
		assert.deepStrictEqual(
			result.truncations.map(({ reason, substitution }) => [reason, substitution.body]),
			[["stopped", "d"]],
		);
	});

	it("puts a command string it stops at in unread", () => {
		const result = ShellSyntax.parse("eval eval git push").allCommands({
			commandStrings: true,
			shouldStop: () => true,
		});
		assert.deepStrictEqual(names(result), ["eval"]);
		assert.lengthOf(result.unread, 1);
		assert.isTrue(result.truncated);
	});

	it("is not asked by a script that nests nothing, and changes nothing while it answers false", () => {
		const never = () => assert.fail("asked");
		assert.isFalse(ShellSyntax.parse("git push").allCommands({ shouldStop: never }).truncated);
		const script = ShellSyntax.parse("a $(b $(c))");
		assert.deepStrictEqual(script.allCommands({ shouldStop: () => false }), script.allCommands());
	});
});

describe("ShellCommand.splitString", () => {
	const split = (text: string) =>
		Option.getOrNull(ShellCommand.splitString(text))?.map(({ raw, value }) => [raw, Option.getOrNull(value)]);

	it("splits as env -S does", () => {
		assert.deepStrictEqual(split("git push"), [
			["git", "git"],
			["push", "push"],
		]);
		assert.deepStrictEqual(split("sh -c 'git push' # note"), [
			["sh", "sh"],
			["-c", "-c"],
			["'git push'", "git push"],
		]);
		assert.deepStrictEqual(split(""), []);
	});

	it("gives a word that reads the environment no value", () => {
		// biome-ignore lint/suspicious/noTemplateCurlyInString: env's own expansion syntax.
		assert.deepStrictEqual(split("run ${TOOL} x"), [
			["run", "run"],
			// biome-ignore lint/suspicious/noTemplateCurlyInString: env's own expansion syntax.
			["${TOOL}", null],
			["x", "x"],
		]);
	});

	it("is None for a string env rejects", () => {
		for (const text of ["git 'push", "git $x", "git \\"]) {
			assert.isTrue(Option.isNone(ShellCommand.splitString(text)), text);
		}
	});
});
