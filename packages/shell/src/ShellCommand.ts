/**
 * The command a segment runs: its name, its arguments, and the wrappers such as `sudo` and `env` unwrapped on the way.
 *
 * @packageDocumentation
 */

import * as Option from "effect/Option";
import { splitEnvString } from "./internal/envSplit.js";
import { NO_VARS, SHELL_RESERVED_WORDS } from "./internal/raw.js";
import {
	ShellCommand,
	WRAPPERS,
	namesDescriptor,
	readCommandString,
	readings,
	resolve,
	sameWord,
} from "./internal/shellCommand.js";
import type { ShellSegment } from "./internal/shellSegment.js";

export { ShellCommand } from "./internal/shellCommand.js";

/**
 * One word of an `env -S` string, from {@link ShellCommand.splitString}.
 *
 * @public
 */
export interface SplitWord {
	/** The word as written in the string. */
	readonly raw: string;
	/**
	 * Its text after `env`'s quotes and escapes, or `None` when it holds a
	 * `${NAME}`, which `env` reads from its own environment. A word that is
	 * nothing else may be no word at all.
	 */
	readonly value: Option.Option<string>;
}

/**
 * The wrapper commands {@link ShellCommand.fromSegment} unwraps.
 *
 * @remarks
 * `sudo` (sudo 1.9's options and `NAME=value` words), `env` (GNU
 * coreutils 9.x, whose `-a NAME` / `--argv0` is new in 9.x, with BSD's
 * `-P DIR` and FreeBSD's `-L` and `-U`, `-`, and `NAME=value` words),
 * `command` (`-p`), `exec` (`-a NAME`, `-c`, `-l`), `nohup` and `time`
 * (the reserved word's `-p`, GNU and BSD `time`'s options, and unquoted
 * assignments, since `time` is a reserved word). Each option table is the
 * union of those implementations, so no option one of them reads with an
 * argument is read as a flag.
 *
 * Options are read as `getopt_long` reads them: a long option is its
 * exact name or a unique prefix of one (`env --unse FOO` is `--unset`,
 * `sudo --us root` is `--user`), clustered short options end at the
 * first that takes an argument, and an option the table does not know,
 * or a prefix of more than one name (`env --i`), stops resolution with no
 * name, since it may take the word after it. `env` reads options up to
 * `--` or its first other word, and from there every word holding an `=`
 * is an assignment, so `env -- -x=1 git` and `env =x git` unwrap to `git`
 * while `env A=1 -i git` runs `-i`; a lone `-` is skipped without ending
 * the options, as BSD `env` reads it. `sudo` reads a `NAME=value` word
 * among its options, but never one whose first character is `/` or `=`,
 * and never one right after an argv word that is exactly `--`, an
 * option's value included, so `sudo /opt/x=1/git`, `sudo =x` and
 * `sudo -p -- A=1 git` run that word. A `NAME=value` word counts after
 * quote removal for `env` and `sudo`, as they read their argv, so
 * `env "FOO=a b" git` unwraps to `git`; a quoted option (`env "-i"`) is an
 * option too. A word a wrapper steps over, an option's separate value or a
 * `NAME=value` word, that may not reach it as exactly one argv word stops
 * resolution with no name: an unquoted expansion, brace or glob
 * (`env -u $v git`, `exec -a {x,y} git`), or a double-quoted `"$@"`, since
 * bash splits it and the wrapper may run a word the analyzer never sees.
 * A double-quoted `"$v"` is one word, so `env -u "$v" git` unwraps. A
 * wrapper is recognized by its last path segment, so `/usr/bin/env`
 * unwraps. `command -v` and `command -V` only look a name up, so they do
 * not unwrap: the command is `command`. Other wrappers (`nice`,
 * `xargs`, `timeout`, `stdbuf`) are reported as the command.
 *
 * `env -S STRING`, `--split-string=STRING` and a cluster such as `-iS`
 * split the string by `env`'s own rules, which are not the shell's, and
 * read the result as more of `env`'s arguments: blanks separate, `'…'` and
 * `"…"` quote, `\_` is a blank (a separator outside quotes), `\c` and a `#`
 * that would start an argument drop the rest, `\f`, `\n`, `\r`, `\t`, `\v`,
 * `\"`, `\#`, `\$`, `\'` and `\\` name a character, and `${NAME}` is
 * `env`'s own variable, never split. Those are the rules GNU coreutils and
 * the BSD `env` of macOS share. A string with no literal, one `env` rejects
 * (an unclosed quote, `$NAME`, an unknown escape), one only BSD accepts (a
 * backslash before a blank), a `${NAME}` before the command's name, and a
 * seventeenth `-S` in one segment all stop resolution with no name.
 *
 * @public
 */
export const wrapperNames: ReadonlyArray<string> = [...WRAPPERS.keys()];

/**
 * The reserved words skipped before a command name.
 *
 * @remarks
 * `!`, `{`, `}`, `if`, `then`, `elif`, `else`, `fi`, `do`, `done`,
 * `while`, `until`, `esac` and `coproc`, recognized only when written
 * bare. They precede (or close around) a command, so skipping them finds
 * the command in `if git diff --quiet; then git commit; fi`.
 *
 * Also skipped, because the shell lets a compound command's closing word
 * run straight into `then`, `do` or `{`: a whole `[[ … ]]`, the arithmetic
 * command `((…))`, `for NAME` and `select NAME` when `do` or `{` follows
 * (and `for ((…))`), `function NAME`, the `NAME` of `coproc NAME` before a
 * compound command, and unquoted assignments after any of these. So
 * `if [[ -n x ]] then FOO=1 git commit; fi` resolves to `git`. A
 * `for NAME in WORDS` list and a `case WORD in` head name no command and
 * are reported as `for` and `case`.
 *
 * @public
 */
export const reservedWords: ReadonlyArray<string> = SHELL_RESERVED_WORDS;

/**
 * The command string a shell or `eval` would run: the script of
 * `bash -c '…'` or `sh -c '…'`, or the words of `eval '…'` joined by
 * spaces, for the caller to parse with `ShellSyntax.parse`.
 *
 * @remarks
 * A shell is `bash`, `sh`, `dash`, `zsh` or `ksh`, matched by the name's
 * last path segment and reached through any wrapper
 * (`sudo bash -c '…'`). Its options are read as bash reads them: a
 * cluster such as `-ec`, `-lc` or `-cx` sets `-c` wherever the `c` sits,
 * each `o` or `O` in a cluster takes the next word (`-o pipefail`,
 * `-co pipefail`), `--rcfile`, `--init-file` and zsh's `--emulate` take the
 * next word, other long options take none, and `--` or a lone `-` ends them. The script is
 * the first word after the options, so `bash -c -e '…'` and
 * `bash -c -- '…'` read it too; the words after it are its `$0`, `$1`
 * and on. `eval` skips one leading `--`.
 *
 * The shells read some spellings differently, and one of them would hide
 * the script, so each of these is `None`: an `o` with more of the word
 * after it, or an `O`, outside bash and dash (`zsh -oerrexit -c '…'`), a
 * lone `+`, `+c`, a long option after one dash (`bash -login -c '…'`),
 * and, for `ksh` and `sh`, a script file whose name a shell would expand,
 * because ksh93 runs it as text (`ksh 'git push'`). A walk with
 * `commandStrings` lists the command in `unread`.
 *
 * Every word read on the way must have a value, through
 * `ShellWord.literalWith(word, vars)` (`ShellWord.ShellWord.literal` with no
 * `vars`), so `bash -c "$cmd"` is `None` unless `vars` holds `cmd`.
 * `None` too for a shell with no `-c` (`bash script.sh`), a `-c` with no
 * script, an option `eval` does not take, a command with no name, and
 * any other command. `eval` with no words is `Some("")`.
 *
 * @example
 * ```ts
 * import { ShellCommand, ShellSyntax } from "@effected/shell";
 * import { Option } from "effect";
 *
 * const [command] = ShellSyntax.parse("sudo bash -ec 'rm -rf build'").commands();
 * console.log(Option.getOrNull(ShellCommand.commandString(command!)));
 * // => rm -rf build
 * ```
 *
 * @param command - The resolved command.
 * @param vars - Variables whose plain `$NAME` / `${NAME}` the words may hold.
 * @returns The command string, or `None` when it is not known.
 *
 * @public
 */
export function commandString(
	command: ShellCommand,
	vars: ReadonlyMap<string, string> = NO_VARS,
): Option.Option<string> {
	const string = readCommandString(command, vars);
	return string.kind === "read" ? Option.some(string.script) : Option.none();
}

/**
 * Split a string into words as `env -S` does.
 *
 * @remarks
 * For a command that hands `env -S` its string without the shell running
 * that `env` itself, such as `xargs env -S '…'` or
 * `find . -exec env -S '…' ;`: {@link ShellCommand.fromSegment} reports
 * those as `xargs` and `find`. It is `env`'s own grammar (quotes, escapes,
 * `#` comments), not the shell's.
 *
 * `None` when `env` rejects the string, or GNU and BSD `env` read it
 * differently: an open quote, a `$` that opens no `${NAME}`, an escape only
 * one of them takes. A guard must refuse it.
 *
 * @example
 * ```ts
 * import { ShellCommand } from "@effected/shell";
 * import { Option } from "effect";
 *
 * const words = ShellCommand.splitString("git commit -m 'a b'");
 * console.log(Option.getOrThrow(words).map((word) => Option.getOrNull(word.value)));
 * // => [ 'git', 'commit', '-m', 'a b' ]
 * ```
 *
 * @param text - The string `env -S` is given, after the shell's own quote removal.
 * @returns The words, or `None` when they are not known.
 *
 * @public
 */
export function splitString(text: string): Option.Option<ReadonlyArray<SplitWord>> {
	return Option.map(Option.fromUndefinedOr(splitEnvString(text)), (words) =>
		words.map(({ raw, value }) => ({ raw, value: Option.fromUndefinedOr(value) })),
	);
}

/**
 * Resolve the command a segment runs.
 *
 * @example
 * ```ts
 * import { ShellCommand, ShellSyntax } from "@effected/shell";
 * import { Option } from "effect";
 *
 * const [segment] = ShellSyntax.parse("sudo -u root FOO=1 git commit -m wip").segments;
 * const command = ShellCommand.fromSegment(segment!);
 * console.log(Option.getOrUndefined(command.name), command.wrappers);
 * // => git [ 'sudo' ]
 * ```
 *
 * @param segment - The segment to resolve.
 * @returns The resolved command; pure and total.
 *
 * @public
 */
export function fromSegment(segment: ShellSegment): ShellCommand {
	const { command, words } = resolve(segment, segment.words);
	if (!namesDescriptor(command)) return command;
	// When a descriptor's name changes which word is the command, it has no name.
	const { held, named, without, every } = readings(segment);
	// Where the name itself is the command, the other shells find none to run.
	const harmless = every[0] !== undefined && named.includes(every[0]);
	const agreed = sameWord(words[0], without[0]) && (harmless || sameWord(words[0], every[0]));
	// Nor has it one when an argument may be a descriptor: `git {a[$i]}<file push`.
	if (agreed && !words.some((word) => held.has(word))) return command;
	const { evaluated, wrappers } = command;
	// No name with no arguments would say that no shell runs anything.
	const args = [words, without, every].find((each) => each.length > 0) ?? [];
	return ShellCommand.make({ segment, name: Option.none(), args, wrappers, evaluated });
}
