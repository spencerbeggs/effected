import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import type { ShellSegment } from "../src/index.js";
import { ShellCommand, ShellSyntax } from "../src/index.js";

const resolve = (
	input: string,
): { name: string | null; args: ReadonlyArray<string>; wrappers: ReadonlyArray<string> } => {
	const segment = ShellSyntax.parse(input).segments[0] as ShellSegment;
	const command = ShellCommand.fromSegment(segment);
	return { name: Option.getOrNull(command.name), args: command.args.map((a) => a.raw), wrappers: command.wrappers };
};

describe("ShellCommand.fromSegment", () => {
	it("reads a plain command", () => {
		assert.deepStrictEqual(resolve("git commit -m x"), { name: "git", args: ["commit", "-m", "x"], wrappers: [] });
	});

	it("reads a quoted command name through its literal", () => {
		assert.deepStrictEqual(resolve("'git' \"commit\""), { name: "git", args: ['"commit"'], wrappers: [] });
	});

	it("stops with no name at a word that is not literal, keeping it in args", () => {
		assert.deepStrictEqual(resolve("$GIT commit"), { name: null, args: ["$GIT", "commit"], wrappers: [] });
		assert.deepStrictEqual(resolve("g{it,} commit"), { name: null, args: ["g{it,}", "commit"], wrappers: [] });
		assert.deepStrictEqual(resolve("sudo $CMD x"), { name: null, args: ["$CMD", "x"], wrappers: ["sudo"] });
	});

	it("resolves an assignment-only or redirection-only segment to no name", () => {
		assert.deepStrictEqual(resolve("FOO=1"), { name: null, args: [], wrappers: [] });
		assert.deepStrictEqual(resolve("> out"), { name: null, args: [], wrappers: [] });
	});

	it("unwraps sudo with its option arguments and assignments", () => {
		assert.deepStrictEqual(resolve("sudo -u root -g wheel -E -- git push"), {
			name: "git",
			args: ["push"],
			wrappers: ["sudo"],
		});
		assert.deepStrictEqual(resolve("sudo -Eu root VAR=1 git push"), {
			name: "git",
			args: ["push"],
			wrappers: ["sudo"],
		});
		assert.deepStrictEqual(resolve("sudo -uroot git push"), { name: "git", args: ["push"], wrappers: ["sudo"] });
		assert.deepStrictEqual(resolve("sudo --user root --chdir=/tmp git push"), {
			name: "git",
			args: ["push"],
			wrappers: ["sudo"],
		});
		assert.deepStrictEqual(resolve('sudo -u "$USER" git push'), { name: "git", args: ["push"], wrappers: ["sudo"] });
		// An unquoted value may split into more words than the option takes.
		assert.strictEqual(resolve("sudo -u $USER git push").name, null);
	});

	it("unwraps env with -i, -, -u, -C and assignments, including quoted expanding ones", () => {
		assert.deepStrictEqual(resolve('env -i - -u HOME -C /tmp A=1 B="$X" git status'), {
			name: "git",
			args: ["status"],
			wrappers: ["env"],
		});
		assert.deepStrictEqual(resolve("env --unset HOME --unset=PATH git status"), {
			name: "git",
			args: ["status"],
			wrappers: ["env"],
		});
		assert.deepStrictEqual(resolve("env a-b=c git status"), { name: "git", args: ["status"], wrappers: ["env"] });
		// An unquoted expansion in an assignment may split off a command.
		assert.strictEqual(resolve("env B=$X git status").name, null);
	});

	it("stops with no name at env -S, which splits a string into a command line", () => {
		assert.deepStrictEqual(resolve("env -S 'git push' x"), {
			name: null,
			args: ["-S", "'git push'", "x"],
			wrappers: ["env"],
		});
		assert.deepStrictEqual(resolve("env --split-string='git push'"), {
			name: null,
			args: ["--split-string='git push'"],
			wrappers: ["env"],
		});
	});

	it("unwraps command -p but not command -v or -V", () => {
		assert.deepStrictEqual(resolve("command -p git push"), { name: "git", args: ["push"], wrappers: ["command"] });
		assert.deepStrictEqual(resolve("command -v git"), { name: "command", args: ["-v", "git"], wrappers: [] });
		assert.deepStrictEqual(resolve("command -pV git"), { name: "command", args: ["-pV", "git"], wrappers: [] });
	});

	it("unwraps exec, nohup and time", () => {
		assert.deepStrictEqual(resolve("exec -cl -a name git push"), { name: "git", args: ["push"], wrappers: ["exec"] });
		assert.deepStrictEqual(resolve("nohup -- git push"), { name: "git", args: ["push"], wrappers: ["nohup"] });
		assert.deepStrictEqual(resolve("time -p -f %e -o out git push"), {
			name: "git",
			args: ["push"],
			wrappers: ["time"],
		});
	});

	it("chains wrappers, outermost first", () => {
		assert.deepStrictEqual(resolve("sudo env FOO=1 command nohup time git push"), {
			name: "git",
			args: ["push"],
			wrappers: ["sudo", "env", "command", "nohup", "time"],
		});
	});

	it("reports a wrapper with nothing after it as no name", () => {
		assert.deepStrictEqual(resolve("sudo -u"), { name: null, args: [], wrappers: ["sudo"] });
		assert.deepStrictEqual(resolve("env"), { name: null, args: [], wrappers: ["env"] });
	});

	it("does not unwrap commands outside the list", () => {
		assert.deepStrictEqual(resolve("nice -n 5 git push"), {
			name: "nice",
			args: ["-n", "5", "git", "push"],
			wrappers: [],
		});
		assert.deepStrictEqual(resolve("xargs git commit"), { name: "xargs", args: ["git", "commit"], wrappers: [] });
	});

	it("skips leading reserved words written bare, and only before any wrapper", () => {
		assert.deepStrictEqual(resolve("! git diff --quiet"), { name: "git", args: ["diff", "--quiet"], wrappers: [] });
		assert.deepStrictEqual(resolve("then do git push"), { name: "git", args: ["push"], wrappers: [] });
		assert.deepStrictEqual(resolve("'if' x"), { name: "if", args: ["x"], wrappers: [] });
		assert.deepStrictEqual(resolve("\\if x"), { name: "if", args: ["x"], wrappers: [] });
		assert.deepStrictEqual(resolve("sudo if x"), { name: "if", args: ["x"], wrappers: ["sudo"] });
		assert.deepStrictEqual(resolve("for x in a b"), { name: "for", args: ["x", "in", "a", "b"], wrappers: [] });
	});

	it("keeps the segment it resolved", () => {
		const segment = ShellSyntax.parse("sudo git push").segments[0] as ShellSegment;
		assert.strictEqual(ShellCommand.fromSegment(segment).segment, segment);
	});

	it("publishes its wrapper and reserved-word lists", () => {
		assert.deepStrictEqual(ShellCommand.wrapperNames, ["sudo", "env", "command", "exec", "nohup", "time"]);
		assert.include(ShellCommand.reservedWords, "then");
		assert.notInclude(ShellCommand.reservedWords, "for");
	});

	it("lists the [[ … ]] and (( … )) words it evaluates in evaluated, skipped or named", () => {
		const evaluated = (input: string): { name: string | null; evaluated: ReadonlyArray<string> } => {
			const command = ShellCommand.fromSegment(ShellSyntax.parse(input).segments[0] as ShellSegment);
			return { name: Option.getOrNull(command.name), evaluated: command.evaluated.map((w) => w.raw) };
		};
		// Run on into `then` or `do`: skipped on the way to the command, and listed.
		assert.deepStrictEqual(evaluated("if [[ x -eq 0 ]] then git commit; fi"), {
			name: "git",
			evaluated: ["[[", "x", "-eq", "0", "]]"],
		});
		assert.deepStrictEqual(evaluated("while (( x )) do git commit; done"), { name: "git", evaluated: ["(( x ))"] });
		assert.deepStrictEqual(evaluated("for (( i = x; i < 1; i++ )) do git commit; done"), {
			name: "git",
			evaluated: ["(( i = x; i < 1; i++ ))"],
		});
		// bash 5.3 runs `git` here: two conditionals, then the command.
		assert.deepStrictEqual(evaluated("if [[ a ]] then while (( c )) do git x; done; fi"), {
			name: "git",
			evaluated: ["[[", "a", "]]", "(( c ))"],
		});
		assert.deepStrictEqual(evaluated("time (( c ))"), { name: "((", evaluated: ["(( c ))"] });
		// The whole command: named, and listed too.
		assert.deepStrictEqual(evaluated("[[ x -eq 0 ]]"), { name: "[[", evaluated: ["[[", "x", "-eq", "0", "]]"] });
		assert.deepStrictEqual(evaluated("(( x ))"), { name: "((", evaluated: ["(( x ))"] });
		// Split on `||`, the first segment's `[[` runs to the segment's end.
		assert.deepStrictEqual(evaluated("[[ 0 == 1 || x -eq 0 ]]"), { name: "[[", evaluated: ["[[", "0", "==", "1"] });
		// Nothing evaluated: quoted, an argument, or no conditional at all.
		assert.deepStrictEqual(evaluated("'[[' x ]]"), { name: "[[", evaluated: [] });
		assert.deepStrictEqual(evaluated("echo [[ x ]]"), { name: "echo", evaluated: [] });
		assert.deepStrictEqual(evaluated("git status"), { name: "git", evaluated: [] });
	});

	it("does not resolve an inherited Object.prototype member as a wrapper", () => {
		assert.deepStrictEqual(resolve("constructor x"), { name: "constructor", args: ["x"], wrappers: [] });
		assert.deepStrictEqual(resolve("__proto__ x"), { name: "__proto__", args: ["x"], wrappers: [] });
	});
});

describe("ShellScript.commands", () => {
	it("resolves one command per segment, in order", () => {
		const commands = ShellSyntax.parse("cd x && sudo git commit; FOO=1 env -i make").commands();
		assert.deepStrictEqual(
			commands.map((c) => [Option.getOrNull(c.name), c.wrappers]),
			[
				["cd", []],
				["git", ["sudo"]],
				["make", ["env"]],
			],
		);
	});
});

// Option reading is `internal_getopt`'s, and `associativeFrom` is
// `fix_assignment_words`', each checked against GNU bash 5.3.20.
describe("ShellCommand.assignmentBuiltin", () => {
	const view = (input: string) => {
		// The first segment that is an assignment builtin: `if declare …; then :; fi` ends in `fi`.
		const found = Option.firstSomeOf(
			ShellSyntax.parse(input).segments.map((segment) => ShellCommand.fromSegment(segment).assignmentBuiltin),
		);
		return Option.map(found, (b) => ({
			builtin: b.builtin,
			options: b.options.map((w) => w.raw),
			operands: b.operands.map((w) => w.raw),
			resolved: b.resolved,
			associativeFrom: Option.getOrNull(b.associativeFrom),
		}));
	};
	const some = (input: string) => Option.getOrThrow(view(input));

	it("is None for any other command, a non-literal name, or a path", () => {
		for (const input of ["git commit", "echo declare -i x", "$d -i x=1", "/bin/export x=1", "declare=1", "FOO=1"]) {
			assert.isTrue(Option.isNone(view(input)), input);
		}
	});

	it("splits options from operands where getopt stops, for each of the five builtins", () => {
		for (const builtin of ["declare", "typeset", "local", "export", "readonly"] as const) {
			assert.deepStrictEqual(
				some(`${builtin} -a -x y=1 z`),
				{ builtin, options: ["-a", "-x"], operands: ["y=1", "z"], resolved: true, associativeFrom: null },
				builtin,
			);
		}
		// Bundled options are one word; `--` ends the options and is in neither list.
		assert.deepStrictEqual(some("declare -ix -- -a y=1"), {
			builtin: "declare",
			options: ["-ix"],
			operands: ["-a", "y=1"],
			resolved: true,
			associativeFrom: null,
		});
		// The first operand ends them: `declare y=1 -i` assigns y and rejects `-i` as a name.
		assert.deepStrictEqual(some("declare y=1 -i").operands, ["y=1", "-i"]);
		// A lone `-` is an operand, and so is everything after it.
		assert.deepStrictEqual(some("declare - -i y").options, []);
	});

	it("reads an option after quote removal, as getopt sees it", () => {
		assert.deepStrictEqual(some(`declare "-i" '-x' \\-a y`).options, [`"-i"`, `'-x'`, "\\-a"]);
	});

	it("reads +options for declare, typeset and local, but not export or readonly", () => {
		assert.deepStrictEqual(some("declare +i -a y").options, ["+i", "-a"]);
		assert.deepStrictEqual(some("local +x y").options, ["+x"]);
		// `export +x y=1` reports `+x` as not a valid identifier.
		assert.deepStrictEqual(some("export +x -a y").options, []);
		assert.deepStrictEqual(some("readonly +x y").operands, ["+x", "y"]);
	});

	it("is unresolved from the first word in option position that may expand to an option", () => {
		// `o=-i; declare $o y=2+3` makes y an integer; an empty `$o` vanishes.
		assert.deepStrictEqual(some(`declare -x "$o" -i y`), {
			builtin: "declare",
			options: ["-x"],
			operands: [`"$o"`, "-i", "y"],
			resolved: false,
			associativeFrom: null,
		});
		assert.isFalse(some("declare -[i] y").resolved);
		assert.isFalse(some("declare -{i,x} y").resolved);
		// Past the options, an expansion is an operand like any other.
		assert.isTrue(some("declare y=1 $o").resolved);
	});

	it("is read through the wrappers that run a builtin", () => {
		assert.deepStrictEqual(some("command declare -i y=1").options, ["-i"]);
	});

	it("marks string keys from the operand after a word whose text starts - and holds an A", () => {
		// bash reads the word as written, before quote removal, whatever getopt makes of it.
		for (const [input, from] of [
			["declare -A y=([k]=1)", 0],
			["declare -xA y=([k]=1)", 0],
			['declare -x"A" y=([k]=1)', 0],
			// `-x$A` may expand, so it is unresolved and the first operand.
			["declare -x$A y=([k]=1)", 1],
			["declare -\\\nA y=([k]=1)", 0],
			["declare -- -A y=([k]=1)", 1],
			["declare x=1 -A y=([k]=1)", 2],
			["declare y=([k]=1) -A z=([k]=1)", 2],
			["declare -Ax y=([k]=1) -a z=([k]=1)", 0],
			["FOO=1 declare -A y=([k]=1)", 0],
			["if declare -A y=([k]=1); then :; fi", 0],
		] as const) {
			assert.strictEqual(some(input).associativeFrom, from, input);
		}
	});

	it("marks no string keys for a quoted, escaped or expanded -A, a +A, or a trailing one", () => {
		// Each of these ran the key's `$(cmd)` under bash 5.3.
		for (const input of [
			'declare "-A" y=([k]=1)',
			"declare \\-A y=([k]=1)",
			"declare $o y=([k]=1)",
			"declare +A y=([k]=1)",
			"declare y=([k]=1) -A",
			"declare -a y=([k]=1)",
			"command declare -A y",
			"\\declare -A y",
		]) {
			assert.isNull(some(input).associativeFrom, input);
		}
	});
});

describe("ShellCommand.commandString", () => {
	const commandString = (input: string, vars?: ReadonlyMap<string, string>): string | null => {
		const [command] = ShellSyntax.parse(input).commands();
		if (command === undefined) throw new Error(`no command in ${JSON.stringify(input)}`);
		return Option.getOrNull(ShellCommand.commandString(command, vars));
	};

	// Each was checked against GNU bash 5.3: the script is the first word
	// after the options once -c is among them.
	it.each([
		["bash -c", "bash -c 'git commit'", "git commit"],
		["sh -c", 'sh -c "rm x"', "rm x"],
		["dash, zsh and ksh", "zsh -c 'rm x'", "rm x"],
		["a path to the shell", "/bin/bash -c 'rm x'", "rm x"],
		["a cluster ending in c", "bash -ec 'rm x'", "rm x"],
		["a cluster starting with c", "bash -cx 'rm x'", "rm x"],
		["-lc", "bash -lc 'rm x'", "rm x"],
		["an option after -c", "bash -c -e 'rm x'", "rm x"],
		["-- after -c", "bash -c -- 'rm x'", "rm x"],
		["- after -c", "bash -c - 'rm x'", "rm x"],
		["-o and its argument", "bash -o pipefail -c 'rm x'", "rm x"],
		["-o in a cluster with c", "bash -co pipefail 'rm x'", "rm x"],
		["-O and its argument", "bash -O extglob -c 'rm x'", "rm x"],
		["a + option", "bash +e -c 'rm x'", "rm x"],
		["a long option", "bash --norc -c 'rm x'", "rm x"],
		["--rcfile and its argument", "bash --rcfile /dev/null -c 'rm x'", "rm x"],
		["arguments after the script", "bash -c 'rm $1' sh x", "rm $1"],
		["a wrapped shell", "sudo -u root bash -c 'rm x'", "rm x"],
		["eval", "eval 'rm x'", "rm x"],
		["eval's words joined", "eval rm 'x y'", "rm x y"],
		["eval after --", "eval -- 'rm x'", "rm x"],
		["eval with nothing", "eval", ""],
	])("reads %s", (_, input, expected) => {
		assert.strictEqual(commandString(input), expected);
	});

	it.each([
		["a shell with no -c", "bash script.sh"],
		["-c with no script", "bash -c"],
		["a script that is not literal", 'bash -c "$cmd"'],
		["an option that is not literal", "bash $opt -c 'rm x'"],
		["an option argument that is not literal", "bash -o $o -c 'rm x'"],
		["an eval word that is not literal", "eval rm $x"],
		["an eval option", "eval -x 'rm x'"],
		["another command", "git -c x=y commit"],
		["a command with no name", "$sh -c 'rm x'"],
	])("is None for %s", (_, input) => {
		assert.isNull(commandString(input));
	});

	it("substitutes known variables through literalWith", () => {
		const vars = new Map([["cmd", "rm x"]]);
		assert.strictEqual(commandString('bash -c "$cmd"', vars), "rm x");
		assert.strictEqual(commandString('eval "$cmd" y', vars), "rm x y");
		assert.isNull(commandString('bash -c "$other"', vars));
	});
});
