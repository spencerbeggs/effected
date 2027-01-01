# @effected/shell

[![npm](https://img.shields.io/npm/v/@effected%2Fshell?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/shell)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

A tolerant shell-syntax lexer and segmenter for guards and agent tooling. It answers one question about an untrusted command string: which simple commands would this run, and with which words? Nothing is expanded and nothing is executed, and the parse never fails.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, still in `0.x`
> development. It peers on `effect`; its one runtime dependency is `@effected/telemetry`.
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version. Full
> policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/shell

An agent hook that inspects a Bash tool call before it runs has to find every command in the string, not just the first one. Splitting with a general-purpose tokenizer and reading the first words misses `git add -A && git commit -m "…"`, so the guard never sees the commit. Reading a word as a literal when the shell would expand it is the other way to fall open: `git {commit,}` runs `git commit`.

This package segments a command string on its control operators, records how every word is quoted, marks every expansion instead of performing it, and skips heredoc bodies so the text inside one is never read as commands. Input it cannot finish becomes an opaque part and a diagnostic, never an exception.

## Install

```bash
npm install @effected/shell effect
```

```bash
pnpm add @effected/shell effect
```

Requires Node.js >=24.11.0. `effect` is a peer dependency and `@effected/telemetry` the one runtime dependency. ESM-only: import it from an ES module.

## Usage

### A guard that sees every command

```ts
import { ShellSyntax } from "@effected/shell";
import type { ShellCommand, ShellScript, ShellWord } from "@effected/shell";
import { Option } from "effect";

// git's global options that take a separate argument: `git -C dir commit`.
const GIT_OPTIONS_WITH_ARGUMENT: ReadonlySet<string> = new Set([
  "-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env",
]);

// git's subcommand; `undefined` for another command, `null` when unreadable.
const gitSubcommand = (command: ShellCommand.ShellCommand): string | null | undefined => {
  const name = Option.getOrUndefined(command.name);
  // `name` is as written: compare its last path segment, so /usr/bin/git counts.
  if (name === undefined || name.slice(name.lastIndexOf("/") + 1) !== "git") return undefined;
  const args = command.args.map((word) => Option.getOrNull(word.literal));
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === undefined || arg === null) return null;
    if (GIT_OPTIONS_WITH_ARGUMENT.has(arg)) i += 1;
    else if (!arg.startsWith("-")) return arg;
  }
  return undefined;
};

// bash evaluates what these read as arithmetic or code, where a quoted
// 'a[$(cmd)]', or a variable holding one, still runs cmd. The parse cannot see
// inside that evaluation, so refuse them (see "Known limits").
const ARITHMETIC_TESTS: ReadonlySet<string> = new Set(["-eq", "-ne", "-lt", "-le", "-gt", "-ge", "-v"]);
// Arithmetic over a name; `${!x}`, `${x@P}` and a subscript over one; and a
// substring offset or length over one, special parameters included (`${s:x}`,
// `${@:x}`, `${-:x}`, `${a[@]: -x}`), which the `:-`, `:=`, `:?` and `:+`
// operators are not.
const EVALUATES_A_NAME =
  /(?:\$\(\(|\$\[|\(\()[^A-Za-z_]*[A-Za-z_]|\$\{(?:!|[^}]*@P|(?:[@*#?$!0-9-]|\w+(?:\[[^\]]*\])?):(?![-=?+])[^}]*[A-Za-z_$])/;
// A subscript over a name in a parameter expansion (`${a[x]}`, `${#a[x]}`),
// read to its matching `]` at any nesting depth (`${a[0[0]+x]}`).
const expandsASubscriptOverAName = (text: string): boolean => {
  for (const match of text.matchAll(/\$\{#?\w*\[/g)) {
    let depth = 0;
    for (let i = match.index + match[0].length - 1; i < text.length; i += 1) {
      const c = text[i] as string;
      if (c === "[") depth += 1;
      else if (c === "]") {
        depth -= 1;
        if (depth === 0) break;
      } else if (/[A-Za-z_$]/.test(c)) return true;
    }
  }
  return false;
};
// A subscript over a name: in an assignment's name, or an array literal's key
// (`a=([x]=1)`): a letter, `_` or `$` anywhere inside `[ … ]`, at any nesting
// depth, so `a=([1[0]+x]=1)` counts as well.
const subscriptOverAName = (text: string): boolean => {
  let depth = 0;
  for (const c of text) {
    if (c === "[") depth += 1;
    else if (c === "]") depth = Math.max(0, depth - 1);
    else if (depth > 0 && /[A-Za-z_$]/.test(c)) return true;
  }
  return false;
};
// Commands that change how bash parses or what a name runs, and commands that
// run a command they are given (unmodelled wrappers among them).
const REFUSED_COMMANDS: ReadonlySet<string> = new Set([
  "shopt", "alias", "hash", "enable", "builtin", "eval", "source", ".", "bash", "sh",
  "su", "ssh", "xargs", "nice", "timeout", "stdbuf", "setsid", "doas", "chroot",
]);
// PS4 is prompt-expanded before every command xtrace traces; POSIXLY_CORRECT
// switches the parser to POSIX mode, which also expands aliases; BASH_ALIASES
// and BASH_CMDS are the alias and command-hash tables, so a write to either
// makes a name run something else. `${NAME:=…}`, `for NAME` and a brace word
// write them with no assignment token, so refuse any mention of one, read with
// quotes and backslashes removed (`POSIX''LY_CORRECT` is the same name).
const REFUSED_VARIABLE = /(?<!\w)(?:PS4|POSIXLY_CORRECT|BASH_ALIASES|BASH_CMDS)(?!\w)/;

// The name an assignment builtin's argument assigns, as written before its
// first `=`; `null` when a variable, a substitution or a brace may supply it.
const assignedName = (word: ShellWord.ShellWord): string | null => {
  const literal = Option.getOrNull(word.literal);
  if (literal !== null) return literal.split("=", 1)[0] ?? "";
  const head = word.joined.split("=", 1)[0] ?? "";
  return /[$`{]/.test(head) ? null : head.replace(/["'\\]/g, "");
};

// An argument's array value, `declare -a x=( … )`: an `opaque` part opening `(`.
const arrayValue = (word: ShellWord.ShellWord): string | undefined =>
  word.parts.find((part) => part.kind === "opaque" && part.raw.startsWith("("))?.raw;

// With an array target the builtin re-reads a quoted or expanded value as a
// compound assignment, so `declare -a 'x=($(cmd))'` and `v='($(cmd))';
// declare -a x="$v"` run cmd. Whether `word` assigns a value bash may re-read
// that way: one not literal, or holding `=(` once quotes are removed, unless
// it is the parse's own unquoted `x=( … )` array.
const mayRereadAsArray = (word: ShellWord.ShellWord): boolean => {
  if (!word.joined.includes("=")) return false;
  const literal = Option.getOrNull(word.literal);
  if (literal !== null) return literal.includes("=(");
  const last = word.parts[word.parts.length - 1];
  const parsedArray =
    last?.kind === "opaque" &&
    last.raw.startsWith("(") &&
    word.parts.slice(0, -1).every((part) => part.kind === "bare");
  return !parsedArray;
};

// An arithmetic test inside a `[[ … ]]` the command evaluates. The parse splits
// one into segments on `&&` and `||`, so a test can sit in a later segment than
// its `[[`: follow an unclosed one into the segments after it.
const arithmeticTest = (commands: ReadonlyArray<ShellCommand.ShellCommand>): boolean => {
  let inTest = false;
  for (const command of commands) {
    for (const word of inTest ? command.segment.words : command.evaluated) {
      if (word.joined === "[[") inTest = true;
      else if (word.joined === "]]") inTest = false;
      else if (inTest && ARITHMETIC_TESTS.has(Option.getOrElse(word.literal, () => ""))) return true;
    }
  }
  return false;
};

const evaluatesText = (command: ShellCommand.ShellCommand): boolean => {
  const { segment } = command;
  // bash removes a backslash-newline before it reads a token, so every text
  // test reads `joined`, never `raw`.
  const texts = [
    ...segment.words.map((word) => word.joined),
    ...segment.assignments.map((assignment) => assignment.joined),
    ...segment.redirections.map(({ target }) =>
      target.kind === "heredoc" ? (target.quoted ? "" : target.joined) : target.joined,
    ),
  ];
  if (texts.some((text) => EVALUATES_A_NAME.test(text) || expandsASubscriptOverAName(text))) return true;
  if (texts.some((text) => REFUSED_VARIABLE.test(text.replace(/["'\\]/g, "")))) return true;
  for (const { name, value } of segment.assignments) {
    if (subscriptOverAName(name)) return true;
    if (value.joined.startsWith("(") && subscriptOverAName(value.joined)) return true;
  }
  // A descriptor stored in an array element: `{a[x]}<file`.
  for (const { variable } of segment.redirections) {
    if (subscriptOverAName(Option.getOrElse(variable, () => ""))) return true;
  }
  const name = Option.getOrUndefined(command.name);
  const base = name?.slice(name.lastIndexOf("/") + 1);
  if (base !== undefined && REFUSED_COMMANDS.has(base)) return true;
  const args = command.args.map((word) => Option.getOrNull(word.literal));
  // An indexed array evaluates each key as arithmetic, so `declare -a x=([k]=1)`
  // runs what `k` holds. Keys are strings only from the operand
  // `associativeFrom` names: bash reads the `-A` as written, so a quoted or
  // expanded one (`"-A"`, `\-A`, `$o`) leaves them arithmetic.
  const builtin = Option.getOrUndefined(command.assignmentBuiltin);
  const stringKeysFrom = builtin === undefined ? undefined : Option.getOrUndefined(builtin.associativeFrom);
  const indexedKeyOverAName = command.args.some((word) => {
    const value = arrayValue(word);
    if (value === undefined || !subscriptOverAName(value)) return false;
    const at = builtin?.operands.findIndex((operand) => operand.start === word.start) ?? -1;
    return stringKeysFrom === undefined || at === -1 || at < stringKeysFrom;
  });
  // `-i` evaluates every value as arithmetic, and `-n` makes a nameref, in
  // any spelling: bundled (`-ix`), after `--`, or as `+i`.
  const integerOrNameref = args.some((arg) => arg !== null && /^[-+][A-Za-z]*[in]/.test(arg));
  // An `a` or `A` option, or a word an expansion supplies that may be one.
  const arrayOption = command.args.some((word) => {
    const literal = Option.getOrNull(word.literal);
    return literal === null ? !word.joined.includes("=") : /^[-+][A-Za-z]*[aA]/.test(literal);
  });
  // What an assignment builtin's arguments assign, past its options.
  const assigned = command.args
    .filter((word) => !/^[-+]/.test(Option.getOrElse(word.literal, () => "")))
    .map(assignedName);
  switch (base) {
    case "let":
    case "read":
    case "trap":
      return true;
    case "declare":
    case "typeset":
    case "local":
      // These evaluate a subscript in the name they assign: `declare 'a[$(cmd)]=1'`.
      // They re-read a value as an array whenever the target already is one,
      // for `local`, one already local to the same function.
      return (
        indexedKeyOverAName ||
        integerOrNameref ||
        command.args.some(mayRereadAsArray) ||
        assigned.some((assignee) => assignee === null || assignee.includes("["))
      );
    case "export":
    case "readonly":
      return (
        indexedKeyOverAName ||
        integerOrNameref ||
        (arrayOption && command.args.some(mayRereadAsArray)) ||
        assigned.some((assignee) => assignee === null)
      );
    case "set":
      // Turning on xtrace (PS4 may be inherited) or POSIX mode.
      return args.some((arg) => arg === null || /^-[A-Za-z]*x/.test(arg) || arg === "xtrace" || arg === "posix");
    case "printf":
      return args[0]?.startsWith("-v") === true;
    case "test":
    case "[":
      return args.includes("-v");
    case "find":
      return args.some((arg) => arg === null || /^-(?:exec|execdir|ok|okdir)$/.test(arg));
    default:
      return false;
  }
};

// Refuse a commit, and refuse anything the guard cannot vouch for, at every
// depth of substitution.
const refuses = (script: ShellScript.ShellScript): boolean => {
  const walk = script.allCommands();
  // A substitution too deep to parse is a refusal, never a silent pass.
  if (walk.truncated) return true;
  return walk.scripts.some(({ script: nested }) => {
    const commands = nested.commands();
    if (nested.diagnostics.length > 0 || arithmeticTest(commands)) return true;
    return commands.some((command) => {
      // No name WITH args is a command it cannot name (`$GIT commit`, or a
      // wrapper option it does not know). No name and no args is a segment that
      // runs nothing, such as `fi`.
      if (Option.isNone(command.name) && command.args.length > 0) return true;
      if (evaluatesText(command)) return true;
      const subcommand = gitSubcommand(command);
      return subcommand === null || subcommand === "commit";
    });
  });
};

// Refuse input past a size the hook can afford to parse before its timeout.
// Agent Bash commands top out near 50 KB; a megabyte of densely packed
// substitutions costs about a second to parse and walk.
const MAX_INPUT = 256 * 1024;
const guard = (input: string): boolean => input.length > MAX_INPUT || refuses(ShellSyntax.parse(input));

console.log(guard('git add -A && git commit -m "feat: x"'));
// => true
console.log(guard("if git diff --quiet; then git status; fi"));
// => false
```

The size gate is the guard's, not the package's. `parse` and `allCommands` are linear and never refuse, so their cost is bounded only by the input. How much a guard can spend is set by its hook's timeout, and how long real commands run is set by its agent. Measured on Apple silicon (CPU time, `process.cpuUsage`), the costliest shapes take about 250 ms at 256 KB and about 1 s at 1 MB, while the longest of 56,176 recorded agent Bash commands is 48.7 KB. A guard whose hook falls open on a timeout needs the gate most, since a slow refusal there becomes a pass.

`allCommands()` is the guard's view of the whole string: the script and the body of every command and process substitution in it, parsed and walked to `maxDepth` (16 unless given), each nested script with its own `commands()` and `diagnostics`. A substitution whose body sits deeper than the cap is not parsed but recorded in `truncations` with the reason `"depth"`, never dropped, so the guard refuses when `truncated` is `true`. Each distinct substitution is parsed once, at the shallowest depth it is reached, and the walk enforces a budget: the bodies it lexes total at most `maxDepth` times the input (and at most `ShellScript.WALK_CHARACTER_LIMIT`, 64 MiB), in at most `ShellScript.WALK_RECORD_LIMIT` (10,000) records, scripts and truncations together. The substitution that would pass it is recorded as a truncation with the reason `"budget"` and the walk stops, so the guard refuses that too. The walk is breadth first, holds its work on a queue rather than the call stack, and never throws. A `maxDepth` that is not a non-negative number reads as 0.

### What does this run?

`allCommands({ commandStrings: true })` answers it in one walk: through wrappers, `env -S` strings, substitutions, `bash -c` and `eval`, at any depth. Refuse when `truncated` is `true`, when a nested script has a diagnostic, and when a command has no `name` but has `args`; every other command is one of `commands()`.

A shell can also take its script on standard input, as in `bash <<< 'git push'`. Pass `shellInput: true` to read those too. It parses a literal here-string or heredoc, and a shell whose input it cannot know (`curl … | sh`) makes the walk `truncated`. A guard with a time limit passes `shouldStop`, a function asked before each nested script; a walk it stops is `truncated` as well.

```ts
import { ShellSyntax } from "@effected/shell";
import { Option } from "effect";

const script = ShellSyntax.parse("sudo env -S 'bash -c \"gp --force\"'; eval gp");
const walk = script.allCommands({
  commandStrings: true,
  aliases: new Map([["gp", "git push"]]),
});
console.log(walk.commands().map((c) => Option.getOrUndefined(c.name)), walk.truncated);
// => [ 'bash', 'eval', 'gp', 'git' ] false
```

- **Command strings.** Each script a `bash -c` (or `sh`, `dash`, `zsh`, `ksh`) or an `eval` runs is a nested script with no `substitution`. One the walk cannot read, such as `bash -c "$cmd"`, puts its command in `walk.unread` and makes the walk `truncated`. So does an option the shells read differently, where one of them would hide the script: `zsh -oerrexit -c '…'`, `bash +c '…'`, `bash -login -c '…'`, and `ksh 'git push'`, which ksh93 runs with no `-c` at all. A shell with no `-c` runs a file or its input, which the walk does not see: it is only the name `bash`.
- **`env -S`.** `ShellCommand` splits the string by `env`'s own rules, in every call, so `env -S 'git push'` is `git`. A string `env` rejects, one with no literal, and one only BSD `env` accepts have no name.
- **`aliases`.** Off unless given, and `commands({ aliases })` takes them too. They expand as bash expands them: a bare word in command position, or after an alias whose body ends in a blank, and never inside its own expansion. The scripts then hold the expanded text, and offsets are into it. They reach substitutions and `eval`, and a new shell's `-c` only with `-i`. A use that cannot be expanded exactly (a body with an open quote, a compound command, a trailing operator, and so on) has no name, and its script an `UnreadAlias` diagnostic.

`commands()` resolves each segment. It skips the words that name no command: reserved words (`if`, `then`, `!`, `{`, `coproc` and the rest), a whole `[[ … ]]`, the arithmetic command `(( … ))`, `for NAME` before `do`, `function NAME`, and assignments, because bash lets `if [[ 1 ]] then git commit; fi` run `git` with no separator. A reserved word counts only as a command's first word: after an assignment or a redirection bash runs it as a command name, so `FOO=1 [[ a || git commit ]]` runs a command named `[[`, which fails, and then `git`. `commands()` names `[[` there and reports `git`, and the same holds for `>/dev/null [[`, `FOO=1 coproc`, `FOO=1 !` and every other reserved word. When a `[[ … ]]` or `(( … ))` is the whole command, as in `[[ -n $x ]]` or `for ((i = 0; i < n; i++))`, it is the name: `[[` or `((`, since bash evaluates it. Skipped or named, every `[[ … ]]` and `(( … ))` the segment evaluates is listed, word by word, in `evaluated`. It then unwraps `sudo`, `env`, `command`, `exec`, `nohup` and `time` with their options, so `sudo -u root env "FOO=a b" git commit` resolves to `git` with `wrappers: ["sudo", "env"]`; a wrapper is matched by its last path segment, so `/usr/bin/env` unwraps too. Long options resolve by unique prefix, as `getopt_long` reads them (`env --unse FOO git` is `--unset`), and an option the wrapper's table does not know, or an ambiguous prefix, stops resolution with no name, because it may take the word after it. `env` reads options up to `--` or its first other word, and from there every word holding an `=` is an assignment (`env -- -x=1 git`, `env =x git`). `sudo` reads one among its options, never one starting `/` or `=`, and never one right after an argv word that is exactly `--`, an option's value included, as its `parse_args.c` does: `sudo A=1 -u root git` and `sudo -p-- A=1 git` run `git`, but `sudo /opt/x=1/git`, `sudo =x`, `sudo -- A=1 git` and `sudo -p -- A=1 git` run that word. A word before it that may expand to `--` (`sudo -p "$p" A=1 git`) resolves to `None`. So does any word a wrapper steps over, an option's separate value or an `env`/`sudo` `NAME=value` word, that may not reach it as exactly one argv word: an unquoted expansion, brace or glob (`env -u $v git`, `env A=$v git`, `sudo -u {root,x} git`, `exec -a $v git`), or a double-quoted `"$@"` or `"${a[@]}"`. bash splits it, so `env -u $v git status` runs `c1` when `v` is `X c1`. A double-quoted `"$v"` is one word, so `env -u "$v" git` still resolves to `git`. A command name that is not a literal (`$GIT commit`) resolves to `None` with the words as `args`. The guard above is pinned by the package's own tests against every bypass shape they hold. A real guard also refuses, or interprets, commands that run a command string, such as `bash -c`, `eval`, `su -c` and `xargs`, and the argv wrappers this package does not unwrap: `nice`, `timeout`, `stdbuf`, `setsid`, `doas`, `chroot`, `builtin` and the like (`ionice`, `taskset`, `flock`, `unbuffer`, `runuser`). Each of those is reported as the command name, with the command it runs among its `args`. The guard above refuses a short list of them by name; a real one needs the full list for the platforms it runs on.

### Words, quoting and literals

```ts
import { ShellSyntax } from "@effected/shell";
import { Option } from "effect";

const [segment] = ShellSyntax.parse(`FOO=1 git commit -m "fix: $(date)" > log.txt`).segments;

segment?.assignments.map((a) => [a.name, a.value.raw]);
// => [ [ 'FOO', '1' ] ]
segment?.words.map((w) => Option.getOrNull(w.literal));
// => [ 'git', 'commit', '-m', null ]
segment?.words[3]?.parts.map((p) => p.kind);
// => [ 'doubleQuoted' ]
segment?.redirections.map((r) => [r.operator, r.target.kind === "word" ? r.target.raw : "heredoc"]);
// => [ [ '>', 'log.txt' ] ]
```

`ShellWord.ShellWord.literal` is `Some` only when the shell would pass the word unchanged: every part bare, single-quoted, ANSI-C quoted (decoded), or double-quoted with no expansion inside.

A caller that knows some variables, such as a tracked `cd` target or an earlier assignment, reads the word with `ShellWord.literalWith(word, vars)`:

```ts
import { ShellSyntax, ShellWord } from "@effected/shell";
import { Option } from "effect";

const vars = new Map([["dir", "/tmp/out"]]);
const [segment] = ShellSyntax.parse(`cp a.txt "$dir/a.txt" '$dir' $HOME`).segments;

segment?.words.map((w) => Option.getOrNull(ShellWord.literalWith(w, vars)));
// => [ 'cp', 'a.txt', '/tmp/out/a.txt', '$dir', null ]
```

It substitutes a plain `$NAME` or `${NAME}` that `vars` holds, bare or inside double quotes, and reads every other part as `literal` does, so `'$dir'` and `\$dir` stay literal text. Any other expansion makes it `None`: a name `vars` lacks, `${x:-y}` and the other operator forms, `$1`, `$@` and the other special parameters, a substitution, arithmetic, a glob, a brace span or a tilde. `vars` is a `ReadonlyMap`; from a record, pass `new Map(Object.entries(record))`. A substituted value is literal text and is never read again. Unquoted, bash splits and globs it, so an unquoted value holding a blank, `*`, `?`, `[` or an extglob opener gives `None`, and so does a word that is only unquoted expansions whose values are all empty, since bash then passes no word. With an empty map it is exactly `literal`.

An assignment's value is not split or globbed, so read it in the assignment context: `ShellWord.literalWith(word, vars, { context: "assignment" })`, or `ShellAssignment.valueWith(assignment, vars)` for a leading `X=…`. There a value holding blanks or pattern characters is substituted whole, an empty one stays `""`, and an unquoted glob is its text (`X=*` assigns `*`). A brace span is still `None`, and so is a tilde. bash expands a `~` after the first `=` and each unquoted `:` of any word written `NAME=…`, not only a leading assignment (`make PREFIX=~/x`, `export PATH=~/bin`), and the parse marks it there, so `literal` and `literalWith` are `None` for such a word:

```ts
import { ShellAssignment, ShellSyntax, ShellWord } from "@effected/shell";
import { Option } from "effect";

const vars = new Map([["y", "a  b *"]]);
const [assignment] = ShellSyntax.parse(`X=$y make`).segments[0]?.assignments ?? [];
Option.getOrNull(ShellAssignment.valueWith(assignment!, vars));
// => 'a  b *'

const [, operand] = ShellSyntax.parse(`export PATH=~/bin:$y`).segments[0]?.words ?? [];
Option.getOrNull(ShellWord.literalWith(operand!, vars, { context: "assignment" }));
// => null: bash expands the ~
```

Pass the assignment context for a `declare`, `typeset`, `local`, `export` or `readonly` argument only when it is written as an assignment, an unquoted `NAME=` first, and the builtin is the command as written: bash splits `export $y`, `export "X"=$y` and `command export X=$y`, and `env X=$y` is an ordinary argument.

A double-quoted part's `value` keeps each expansion's source text beside the decoded text, so an escaped `\$b` and an expansion `$c` read alike in it. Read the two apart through `ShellWordPart.ShellDoubleQuotedPart.pieces`: the text runs, escapes removed, as strings, and each expansion as its part, in source order.

### Writes, groups and pipelines

A guard that asks which files a command writes, and in which directory, reads three more things off each segment: the redirections that write, the `( … )` group it runs in, and whether a pipeline or a trailing `&` puts it in a subshell.

```ts
import { ShellCommand, ShellSyntax } from "@effected/shell";
import { Option } from "effect";

const script = ShellSyntax.parse(`(cd build && make > log.txt 2>&1); [[ $v > 1 ]] && cmd | tee out.txt`);

script.segments.map((s) => [s.words[0]?.raw, Option.getOrNull(s.group), s.inPipeline]);
// => [ [ 'cd', 0, false ], [ 'make', 0, false ], [ '[[', null, false ], [ 'cmd', null, true ], [ 'tee', null, true ] ]
script.segments.flatMap((s) => s.redirections.filter((r) => r.writes).map((r) => r.target.kind === "word" ? r.target.raw : ""));
// => [ 'log.txt' ]

const [shell] = ShellSyntax.parse(`sudo bash -ec 'rm -rf dist'`).commands();
Option.getOrNull(ShellCommand.commandString(shell!));
// => rm -rf dist
```

- **Redirections.** `ShellRedirection.ShellRedirection.mode` classifies each one, and `writes` is `true` for `"output"`, `"append"` and `"readWrite"`. `2>&1`, `>&2` and `>&-` are `"duplicate"` and write nothing. `>&out` writes `out`, as bash reads it. A `>&` target with no literal (`>&$fd`) may be a file, so it counts as a write. Inside `[[ … ]]`, `<` and `>` compare strings and are words of the test, never redirections.
- **Named descriptors.** In `{fd}</dev/null git push` the command is `git`, and the redirection's `variable` is `fd`. bash 3.2, the `/bin/bash` of macOS, looks for a command called `{fd}` there instead. The command has no name when the two would run different commands (`env -u {fd}<file git push`), or when the subscript before it holds a `$` or a backtick (`{a[$i]}<file git push`, `git {a[$i]}<file push`).
- **Groups.** `ShellSegment.ShellSegment.group` names the innermost `( … )` subshell the segment runs in, as an index into `ShellScript.ShellScript.groups`, where each `ShellGroup.ShellGroup` has its span and its `parent`. `(cd a); (rm x)` puts the two segments in different groups, and `(cd a; rm x)` puts them in one. A `case` pattern's `)`, the parentheses of `[[ ( … ) ]]` and a function definition's `NAME()` open no group.
- **Pipelines and the background.** `inPipeline` and `background` say whether bash runs the segment in a subshell because of a `|` or `|&` on either side, or a trailing `&`. They also hold for every segment of a compound command that is piped or backgrounded, such as `{ cd a; b; } | c`, `a | while read l; do cd "$l"; done` or `if …; fi &`. A `cd` in such a segment changes nothing after it. `coproc` is a reserved word that `ShellCommand` skips, so `coproc cd d` names `cd`. bash runs a coprocess asynchronously in a subshell, so its segment is marked `background`, and so is every segment of the compound command it runs (`coproc NAME { cd x; }`, `coproc ( … )`).
- **Function definitions.** A definition runs nothing where it stands: bash stores the body and runs it when the function is called. `ShellScript.ShellScript.functions` lists every `NAME() body` and `function NAME body` as a `ShellFunction.ShellFunction` (`name`, `start`, `end`, `parent`, `closed`), and `ShellSegment.ShellSegment.function` names the innermost definition a segment sits in, its head segment included. `commands()` still reports the body's commands: a guard that refuses them refuses the definition, which fails closed, and one that skips them by `function` must then treat a call to a name the script defines as running that body.
- **Roles.** `ShellSegment.ShellSegment.role` is `"command"` for a simple command. It is `"conditional"` for a `[[ … ]]`'s operands after the `&&` or `||` that split it, and `"casePattern"` for a `case` clause's patterns. `ShellCommand.fromSegment` names no command for the last two.
- **Nested scripts.** `ShellScript.NestedScript.segment` is the index of the parent segment that holds the substitution, so the directory in effect where a `$( … )` appears is a lookup. A substitution in a heredoc body belongs to the segment whose `<<` introduced it.
- **Command strings.** `ShellCommand.commandString(command, vars?)` returns the script of `bash -c '…'` (also `sh`, `dash`, `zsh` and `ksh`) or the joined words of `eval '…'`. It reads option clusters such as `-ec`, `-lc` and `-co pipefail`, `--` and the first word after the options, and returns `None` when a word on the way has no literal.

### A commit message from a heredoc

```ts
import { ShellSyntax } from "@effected/shell";

const script = ShellSyntax.parse(`git commit -m "$(cat <<'EOF'
feat: add x

It's done.
EOF
)"`);

const [substitution] = script.substitutions();
const nested = ShellSyntax.parse(substitution?.body ?? "");
console.log(JSON.stringify(nested.segments[0]?.heredocs[0]?.body));
// => "feat: add x\n\nIt's done.\n"
```

### Tracing

`ShellSyntax.parseEffect(input)` is `parse` behind the `ShellSyntax.parseEffect` span. Its error channel is `never`.

## API

Each module is a namespace, from the root (`import { ShellSyntax } from "@effected/shell"`) or from its own subpath (`import * as ShellSyntax from "@effected/shell/ShellSyntax"`). The class a module is named after is a member of it, so as a type it is written `ShellScript.ShellScript`. An esbuild consumer imports the module subpath to drop unused members: esbuild keeps every member of a namespace it reaches through the root.

| Export | What it is |
| --- | --- |
| `ShellSyntax` | `parse(input): ShellScript.ShellScript`, total and synchronous; `parseEffect(input)`, the same behind a span. |
| `ShellScript.ShellScript` | `source`, `segments`, `groups`, `comments`, `diagnostics`; `commands()`, `substitutions()` and `allCommands({ maxDepth })`; `commands({ aliases })` and `allCommands({ commandStrings, shellInput, aliases, shouldStop })` read more (see above). |
| `ShellScript.DEFAULT_MAX_DEPTH`, `ShellScript.WALK_RECORD_LIMIT`, `ShellScript.WALK_CHARACTER_LIMIT` | The walk's limits: depth 16 unless given, 10,000 scripts and truncations together, and 64 MiB. |
| `ShellScript.CommandWalk`, `ShellScript.NestedScript`, `ShellScript.Truncation` | What `allCommands` returns: `scripts` (each with `depth`, `script`, `substitution`, `parent`, and `segment`, the parent segment holding the substitution), `truncations` (each with `reason`, `"depth"`, `"budget"` or `"stopped"`, and `depth`, `substitution`, `parent`, `segment`), `maxDepth`, `truncated`, and `commands()` across every script. |
| `ShellSegment.ShellSegment`, `ShellSegment.Operator`, `ShellSegment.Role` | One simple command: `words`, `assignments`, `redirections`, `operator: Option<ShellSegment.Operator>` (`&&`, `\|\|`, `;`, `;;`, `;&`, `;;&`, `\|`, `\|&`, `&`, `"newline"`), `groupDepth`, `group: Option<number>` (its innermost `( … )`, an index into `ShellScript.ShellScript.groups`), `role` (`"command"`, `"conditional"` for a `[[ … ]]`'s operands after `&&` or `\|\|`, `"casePattern"`), `inPipeline`, `background`, `start`, `end`; the `heredocs` getter. |
| `ShellGroup.ShellGroup` | One `( … )` subshell: `start`, `end`, `parent: Option<number>`, `closed`. |
| `ShellWord.ShellWord`, `ShellWord.literalWith`, `ShellWord.Context`, `ShellWord.LiteralWithOptions` | `start`, `end`, `raw`, `parts`; `joined` (`raw` without its backslash-newlines) and `literal: Option<string>`; `literalWith(word, vars, { context? })`, `literal` with known plain variables substituted, read as a command's argument (`"word"`) or an assignment's value (`"assignment"`). |
| `ShellWordPart.ShellWordPart` and its twelve classes | `bare`, `singleQuoted`, `doubleQuoted` (with `expansions`, and `pieces`, its decoded text and expansions apart), `ansiC`, `variable`, `commandSubstitution`, `arithmetic` (`$(( … ))` and `$[ … ]`; `command` is `true` for a `(( … ))` command), `processSubstitution`, `glob`, `brace`, `tilde`, `opaque`, discriminated on `kind`. `variable`, `arithmetic`, `brace` and `opaque` carry the `substitutions` inside them. `ShellWordPart.ExpansionPart` is the variable / substitution / arithmetic union; `ShellWordPart.SubstitutionPart` the command / process substitution union. A backtick substitution's `body` is the text after bash's escape removal, which is what bash runs. |
| `ShellAssignment.ShellAssignment`, `ShellAssignment.valueWith` | `name`, `append`, `value: ShellWord.ShellWord`, `subscript`, `start`, `end`, `raw`; `joined`; `valueWith(assignment, vars?)`, the value bash assigns. |
| `ShellAssignmentBuiltin.ShellAssignmentBuiltin` | `ShellCommand.ShellCommand.assignmentBuiltin` for `declare`, `typeset`, `local`, `export` and `readonly`: `builtin`, `options` and `operands` split as the builtin's getopt splits them, `resolved` (`false` when a word in option position may expand to an option), and `associativeFrom: Option<number>`, the first operand whose array keys bash reads as strings. |
| `ShellRedirection.ShellRedirection`, `ShellRedirection.Operator`, `ShellRedirection.Mode` | `fd: Option<number>`, `variable: Option<string>`, `operator`, `target: ShellWord.ShellWord \| ShellHeredoc.ShellHeredoc`, `start`, `end`. `2>&1` is `fd` 2, operator `>&`, target `1`; `{log}>out` has `variable` `log`. The `mode` getter (`"output"`, `"append"`, `"input"`, `"readWrite"`, `"duplicate"`, `"heredoc"`, `"hereString"`) and the `writes` getter. |
| `ShellHeredoc.ShellHeredoc` | `delimiter`, `quoted`, `stripTabs`, `body`, `start`, `end`, `terminated`, `expansions`; `text` strips `<<-` tabs, and `joined` is the body as bash reads it, backslash-newlines removed from an unquoted one. |
| `ShellComment.ShellComment` | `text`, `start`, `end`. |
| `ShellDiagnostic.ShellDiagnostic`, `ShellDiagnostic.Code` | `code`, `offset`, `length`, and a derived `message`. |
| `ShellCommand.ShellCommand` | `segment`, `name`, `args`, `wrappers`, `evaluated` (the words of every `[[ … ]]` and `(( … ))` the segment evaluates); `assignmentBuiltin: Option<ShellAssignmentBuiltin.ShellAssignmentBuiltin>`. |
| `ShellCommand.fromSegment`, `ShellCommand.commandString`, `ShellCommand.splitString`, `ShellCommand.SplitWord`, `ShellCommand.wrapperNames`, `ShellCommand.reservedWords` | Resolve a segment to its command, read the script a shell or `eval` would run, and split a string as `env -S` does, into `SplitWord`s. The two lists name the wrappers and reserved words that resolution steps over. |

Every offset is a UTF-16 index into `ShellScript.ShellScript.source`. To turn one into a line and character, use `@effected/source`'s `LineIndex`.

## The contract

- **Never evaluates.** No variable, tilde, brace, glob, arithmetic or command-substitution expansion, and no execution. An expansion is a marked part with its span, and its body is opaque text.
- **Never fails.** `parse` returns for every string, in time linear in its length, and never throws. An unterminated quote, substitution or heredoc becomes an `opaque` part running to the end of the input, plus a `ShellDiagnostic.ShellDiagnostic`.
- **Fails closed.** Where the grammar is not modelled (a `[[ … ]]` or `case` the lexer cannot follow, such as one bash rejects), the segmenter over-splits, reporting a command the shell might not run rather than hiding one. It never reads a heredoc that may not be there. `<<` is a shift in every arithmetic context: `(( … ))`, `$(( … ))`, the legacy `$[ … ]`, and the `[ … ]` subscript of a command-position word that starts `NAME[`, which bash reads as a matched pair with or without an `=` after it. So `(( x = 1 << 2 ))`, `echo $[1 << 2]` and `a[1 << 2]=x` hide no line after them, and a `#` inside a subscript starts no comment. Inside `$( … )` a subscript is read at every word start, not only in command position, which can only over-report. Command position follows bash's own rule, so `a[$(x)]=1 b[1<<2]=y`, `time -p a[1<<2]=x`, `function f { a[1<<2]=x` and `if [[ x ]] then a[1<<2]=x` hide nothing either. A backslash-newline is gone before any token is read, as in bash: `a\⏎[`, `$\⏎[`, `(\⏎(`, `<\⏎<` and a delimiter line written `E\⏎ND` all mean what they mean joined; a backslash before a CRLF escapes the CR, so the LF still ends the command. A heredoc delimiter holding a `$(`, `$((`, `$[`, `${`, backtick, `<(` or `>(` reads no body and records `ExpansionInHeredocDelimiter`, because bash rebuilds a `$( … )` from its parse and the delimiter line cannot be known. Any `$` or backtick that reaches a `${ … }`, an arithmetic expression or a subscript quoted or escaped records `QuotedSubstitutionInExpansion`, whatever follows it: in a `'…'` run, in a `$'…'` run after decoding, as a literal `$` in a `"…"` run (`"$"`, not the `$` of `"$HOME"`), or after a backslash (`\$`), and so does a bare `$` before an escaped `(` or backtick (`$\(`), since removing the backslash leaves `$(`. `$$` and the other special parameters are expansions, not literal `$`s. bash honours that quoting to find the closer, then, inside a double-quoted or heredoc `${ … }`, in arithmetic and in an indexed array's key, removes it and reads the text again, so the `$` joins whatever follows it: `echo "${x:-'$(cmd)'}"`, `echo "${x:-"$"(cmd)}"`, `"${x:-$'\x24(cmd)'}"`, `(( '$(cmd)' ))`, `x=(['$'(cmd)]=1)` and `x=([\$\(cmd\)]=1)` run `cmd`. Which operator and quoting keep the text literal (`"${x//a/'$(cmd)'}"` runs nothing), and what the `$` joins, are not modelled, so every such `$` is reported and no substitution part is placed for it. A quoted `$` inside an expansion is rare in real commands, so the over-report costs little. A top-level word is not read again: `$'\x24(cmd)'`, `"$""(cmd)"` and `\$'(cmd)'` stay the literal `$(cmd)`. Honouring those quotes to find the closer is bash's default mode: POSIX mode (`set -o posix`, or an inherited `POSIXLY_CORRECT`) takes a `'` inside a double-quoted `${ … }` for an ordinary character, so in `echo "${x:-'}"; cmd; echo "'}"` the first `}` closes the expansion and `cmd` runs, where the default mode runs nothing. A run inside a double-quoted or heredoc expansion whose text that reading would not leave balanced (a `}` or `]` it takes as the closer, or a `"`, `${` or `$[` left open) records `QuotedCloserInExpansion`; a balanced run such as `'${y:-v}'` reads the same in both modes and records nothing. An array value is read as bash reads it: `x=( … )` in command position, and an argument `NAME=( … )`, `NAME+=( … )` or `NAME[…]=( … )` after `declare`, `typeset`, `local`, `export`, `readonly`, `alias`, `eval` or `let` written bare as the command word, until a redirection follows it. So `declare -A h=([k]=1)` is one word, `h=([k]=1)`, whose array is an `opaque` part holding its elements' substitutions, and the elements of `declare y=(a⏎cmd⏎)` are not commands. Only that unquoted spelling is read as an array: a quoted, escaped or expanded value (`declare -a 'x=( … )'`, `declare -a x="$v"`) is an ordinary word, which the builtin may re-read as an array when it runs (see "Known limits"). Anywhere else (`echo x=(a)`, `\declare x=(a)`, `declare 2>/dev/null x=(a)`) bash rejects the `(`, and the parse splits it off as a subshell, over-reporting. bash reads on after the array's `)` into the same word, so the `#` of `x=(a)#; cmd` starts no comment and `cmd` is reported. A metacharacter inside `x=( … )` is a syntax error after which bash discards that line and runs the next, so the array ends at that newline with a diagnostic. A CRLF line break counts as a line break for the same reason. A script records at most 1000 diagnostics, then one `DiagnosticLimitReached`.
- **Not an execution vocabulary.** The result types are deliberately not core `CommandLine`'s, so analyzer output cannot be handed straight to a spawner. Validate, then build what you run with `CommandLine`.

Commands that take a command string (`bash -c`, `eval`, `xargs`, `find -exec`, `ssh`) are reported as their own name; interpreting their arguments is the caller's job. For a shell's `-c` and `eval`, `ShellCommand.commandString(command)` returns the string, when every word on the way is literal, for the caller to parse.

The other shells' grammars are not read. `fish -c`, `csh -c`, `tcsh -c`, `pwsh -Command`, `powershell` and `cmd /c` are reported as their own name with their string as an argument, in every mode of the walk, so a guard must refuse them by name.

### Known limits

This was checked against GNU bash 5.3 only, with the reviewed shapes, every position of a backslash-newline in them, and a random differential fuzz. That is evidence, not proof. dash and zsh were not tested, and POSIX-mode bash only for the quote rule above. A guard must not treat `commands()` as a complete gate until these are closed. Three parser modes hide a command with no diagnostic:

- Under `shopt -s extglob` (or an inherited `BASHOPTS`), `echo @(<<E)` and `cat <<E@(x)` read a heredoc bash does not.
- Under `shopt -s expand_aliases`, an alias the script defines is never read (`alias c='git commit'`, then `c`). Aliases the caller knows are read when passed as `aliases`.
- POSIX mode (`set -o posix`, or an inherited `POSIXLY_CORRECT`) was checked only for the quote rule above. It also expands aliases in a non-interactive shell, so `BASH_ALIASES[1]=cmd` on one line and `1` on the next runs `cmd` with no `alias` command anywhere.

So refuse `shopt`, `alias`, `set -o posix` and any write to `POSIXLY_CORRECT`, and control the environment, which an inherited `POSIXLY_CORRECT` or `BASHOPTS` belongs to. Not every write is an assignment token: `: ${POSIXLY_CORRECT:=1}`, `for POSIXLY_CORRECT in 1`, `select POSIXLY_CORRECT in 1` and a brace word such as `declare {POSIXLY_CORRECT,y}=1` (or `{POSIX''LY_CORRECT,y}`) each turned POSIX mode on under bash 5.3, so the guard above refuses any word that mentions the name once its quotes and backslashes are removed. A name can also be made to run something else: `hash -p /path/to/cmd ls` makes `ls` run `cmd`, `enable -n printf` makes `printf` run the first `printf` on `PATH`, and a write to `BASH_CMDS` (the table `hash -p` writes) or `BASH_ALIASES` (the alias table) does the same with any key, one with no letter included: `BASH_CMDS[1]=/path/to/cmd; 1` runs `cmd`, and so do `BASH_CMDS+=([1]=…)` and `BASH_CMDS=([1]=…)`. These are reported as `hash`, `enable` or an assignment, then the rebound name, so refuse them beside `alias`: the guard above refuses any mention of `BASH_CMDS` or `BASH_ALIASES`.

A guard that matches text must match `joined`, never `raw`. bash removes each backslash-newline before it reads a token, and the parse joins them too (`[\⏎[` resolves to `[[`), but `raw` keeps them, so `[\⏎[ x -eq 0 ]]`, `(\⏎( x ))`, `$\⏎{!x}` and `"${y@\⏎P}"` slip past a pattern that reads `raw` as written. `ShellWord.ShellWord.joined` and `ShellAssignment.ShellAssignment.joined` remove them where bash does, keeping one inside a top-level single-quoted or ANSI-C part; inside a substitution, expansion, brace span or array value they remove every one, which only joins quoted text bash would keep split there. `ShellHeredoc.ShellHeredoc.joined` removes them from an unquoted body and keeps them in a quoted one, as bash does, and for `<<-` strips the tabs from each joined line, so a continued line keeps its own.

Text handed to another parser is not read: `eval`, `bash -c`, `source`, `xargs`, `find -exec` and `ssh` are reported as their own name. Nor is text bash evaluates as arithmetic, a name or a prompt, where a quoted `'a[$(cmd)]'`, or a variable holding one, runs `cmd`. Each of these ran `cmd` under bash 5.3, and a guard must refuse them, as the one above does:

- `let 'a[$(cmd)]'`, `trap 'cmd' EXIT` and `read 'a[$(cmd)]'`.
- `declare -i v='a[$(cmd)]'`, likewise `typeset -i`, `local -i`, `export -i` and `readonly -i` (`export -i x=(k)`, `readonly -ai x=(k)` with `k='a[$(cmd)]'`), a nameref (`declare -n r='a[$(cmd)]'`), and any later assignment to an integer variable. The guard above refuses an `i` or `n` in any option word of these five builtins, bundled (`-ix`), after `--` or as `+i`.
- A subscripted name given to `declare`, `typeset` or `local`, with any options: `declare 'a[$(cmd)]=1'`, `declare -g "a[\$(cmd)]=1"`, `declare a\[\$\(cmd\)\]=1`, `declare "a[x]=1"` over `x='a[$(cmd)]'`, and a name a variable supplies (`declare "$x"`, `declare "$x=1"`). `export` and `readonly` run nothing for the same word.
- `printf -v 'a[$(cmd)]' %s 1`, `[ -v 'a[$(cmd)]' ]` and `test -v 'a[$(cmd)]'`.
- `[[ 'a[$(cmd)]' -eq 0 ]]` and the other arithmetic tests (`-ne`, `-lt`, `-le`, `-gt`, `-ge`), bare names included (`[[ x -eq 0 ]]`), and `[[ -v 'a[$(cmd)]' ]]`. This parse splits a `[[ … ]]` into segments on `&&` and `||`, so an operand can sit in a later segment: `[[ 0 == 1 || 'a[$(cmd)]' -eq 0 ]]` is a `[[` command and a `"conditional"` segment that names no command and lists its words in `evaluated`. A guard must follow a `[[` to its unquoted `]]` across segments, as the one above does.
- Arithmetic over a variable: `x='a[$(cmd)]'`, then `(( x ))`, `$(( x ))`, `$(( $x ))`, `$[ x ]` or `for ((i = x; …))`.
- A variable as a subscript, an array literal's key, a substring offset or length, or an indirection: `${a[x]}`, `a[x]=2`, a descriptor's `{a[x]}<file` (in the redirection's `variable`), `a=([x]=1)`, `a+=([$x]=1)`, `${a:x}`, `${@:x}`, `${a[@]:x}`, `${s: -x}`, `${s:0:-x}`, `${!x}`, and a special parameter's substring (`${-:x}`, `${?:x}`, `${$:x}`, `${#:x}`).
- Prompt expansion. One form is `x='$(cmd)'`, then `"${x@P}"`. Another is `PS4`, which bash expands before every command that xtrace traces: `PS4='$(cmd)'; set -x; :`, likewise `set -o xtrace`, `shopt -so xtrace` and `bash -x`, or an inherited `PS4` or `SHELLOPTS`. The guard above refuses both halves, turning xtrace on and any mention of `PS4`.
- A quoted, escaped or expanded value an assignment builtin re-reads as an array. With an array target (an `a` or `A` option; for `declare` and `typeset`, a variable that already is an array; for `local`, a name already a local array in the same function, such as `f(){ local -a x; local x='($(cmd))'; }`) the builtin reads a value that looks like `( … )` as a compound assignment and expands its elements and keys again, so a single-quoted `$( … )` runs: `declare -a 'x=($(cmd))'`, `declare -A 'h=([k]=$(cmd))'`, `declare -a x=\(\$\(cmd\)\)`, `v='($(cmd))'; declare -a x="$v"`, and `x=(); declare x='($(cmd))'` with no option. The parse cannot see this, since the text is quoted, so the guard above refuses, for `declare`, `typeset` and `local`, every assignment whose value is not literal or holds `=(` after quote removal, since it cannot see what the variable or the enclosing function already declared, and for `export` and `readonly` the same only when an option word holds `a` or `A` or an expansion may supply one (bash re-read nothing for them otherwise). That over-refuses `declare x="$1"` and `local p="$PATH:…"`, which run nothing for a scalar; `export PATH="$PATH:…"` stays allowed.
- An indexed array's key over a name in an assignment builtin's array value: `declare -a x=([k]=1)`, `declare x=([k]=1)`, `export x=([k]=1)` and `local`, `typeset` and `readonly` likewise, with `k='a[$(cmd)]'`. bash makes the keys strings, which it does not evaluate, for every value after a word written with a leading `-` and an `A` (`declare -A h=([k]=1)`, `-xA`, `-x"A"`, and even `declare -- -A h=…`, where getopt reads no `-A`). It reads the word as written, before quote removal, so `declare "-A" x=([k]=1)` and `declare \-A x=([k]=1)` evaluate `k`, and so do an `-A` after the value (`declare x=([k]=1) -A`) and `+A`. `ShellCommand.ShellCommand.assignmentBuiltin`'s `associativeFrom` names the first operand bash marks. A quoted substitution in an indexed key (`declare -a x=(['$(cmd)']=1)`) records `QuotedSubstitutionInExpansion`, and an unquoted one is a substitution like any other.

`[[ … ]]` and `(( … ))` resolve to the names `[[` and `((` when they are the whole command, so a refusal list can match them. Run straight into `then` or `do` in one segment, they resolve to the command after them (`if [[ x -eq 0 ]] then git commit; fi` names `git`). Either way their words are in `ShellCommand.ShellCommand.evaluated`, so read that list for them, as the guard above does; for a `[[` the segmenter split, follow it into the segments after it. An option or operator a variable supplies (`[ "$op" x ]`, `declare "$o" v=…`) is read only when bash runs the command, so a guard that matches the literal forms must also refuse those. A script with any diagnostic may hide a command (`x=$(echo a[ )` swallows the lines after it as one unterminated substitution), so treat every diagnostic as a refusal, as the guard above does, in every script `allCommands()` walks.

`allCommands()` stops at `maxDepth` and at its budget: a body it did not parse is never read, so a walk with `truncated` set says nothing about what that body runs, and a guard must refuse it, as the one above does. A body is re-lexed at each depth, so the budget grows with the cap: `maxDepth` times the input, up to 64 MiB of bodies and 10,000 records (scripts and truncations together), whatever the cap, `Infinity` included. Hostile nesting of substitutions that overlap (a `$((a) …)` that falls back to a command substitution inside arithmetic or a subscript is listed beside the substitutions inside it) reaches the budget and is refused rather than walked.

## License

[MIT](./LICENSE)
