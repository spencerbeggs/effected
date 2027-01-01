---
type: Module
title: "@effected/shell"
description: "A tolerant shell-syntax lexer and segmenter for guards and agent tooling: which simple commands an untrusted command string would run, with which words and from which spans, as pure Schema classes that never fail and never evaluate."
status: draft
x-okfit-kind: package
resource: ../../packages/shell
tags:
  - architecture
  - dx
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-11-06T00:00:00Z
  - id: issue-1204
    resource: https://github.com/spencerbeggs/effected/issues/1204
    title: "shell syntax: a tolerant command-string lexer and segmenter for guards and agent tooling"
  - id: systems-guard
    resource: https://github.com/savvy-web/systems/blob/main/packages/silk-effects/src/commitlint/hook/parse-bash-command.ts
    title: "savvy-web/systems commit and PR-body guard, the first consumer"
  - id: issue-1266
    resource: https://github.com/spencerbeggs/effected/issues/1266
    title: "shell: ShellScript.allCommands({ maxDepth }) over substitutions"
  - id: bash-manual
    resource: https://www.gnu.org/software/bash/manual/bash.html
    title: "GNU Bash Reference Manual: shell syntax, quoting, expansions, redirections"
generated:
  by: "claude-code/opus-5.5"
  at: 2027-01-01T05:01:26Z
x-okfit-integrity:
  generated:
    body: cd1109f7a264bdb9
---

# @effected/shell

`@effected/shell` answers one question about an untrusted command string:
**which simple commands would this run, and with which words?** Agent-hook
guards and MCP tooling that inspect a Bash tool call before it runs need that
answer, and nothing in the kit or in Effect core gave it.[^issue-1204] The
first consumer is savvy-web/systems' commit and PR-body guard, which tokenized
with `shell-quote`, dropped the operator tokens and so classified
`git add -A && git commit -m "…"` as unknown, skipping the guard.[^systems-guard]
The owner ruled for a new pure package (option 2 of the issue) on
2026-11-06.[^owner] Why a package, why not core `CommandLine`, and the
never-fail, never-evaluate contract are recorded in
[shell syntax is its own package](../decisions/shell-syntax-package.md).

## Dependencies and IO

`effect` is the only peer, the one
runtime dependency is [`@effected/telemetry`](telemetry.md) (which itself depends only on `effect`), no `node:` import, no service and no layer.
`"sideEffects": false`. Line and character positions are deliberately left to
the caller: every span is a pair of UTF-16 offsets into `ShellScript.ShellScript.source`,
which `@effected/source`'s `LineIndex` converts if a consumer wants them, so
this package takes no edge for it.

## The contract

- **Lex and segment, never evaluate.** No variable, tilde, brace, glob,
  arithmetic or command-substitution expansion happens, and nothing executes.
  Expansions are recorded as marked parts with their source spans.
- **Never fail.** `ShellSyntax.parse` is total and synchronous and never
  throws. Input it cannot finish (an unterminated quote, `$(`, `((`,
  backtick, `${`, heredoc) becomes an `opaque` part running to the end of the
  input, plus a `ShellDiagnostic.ShellDiagnostic` on the script. A guard must never crash or
  fall open on odd input. A script records at most 1000 diagnostics, then one
  `DiagnosticLimitReached`.
- **Fail closed.** `ShellWord.ShellWord.literal` is `Some` only when every part of the
  word is bare, single-quoted, double-quoted without expansions, or ANSI-C
  quoted, so a guard reading `git commit` reads exactly what the shell would
  pass. Anything the shell would expand makes it `None`, including brace
  expansion (`git {commit,}` runs `git commit`) and tilde expansion. Where
  the grammar is missing, the segmenter over-splits. It never reads a heredoc
  that is not there: a spurious heredoc would hide the lines after it, while
  a missed one only reports its body as commands.
  `ShellWord.literalWith(word, vars)` keeps the rule when a caller knows
  some variables: it substitutes a plain `$NAME` or `${NAME}` found in
  `vars` (a `ReadonlyMap`, so no key resolves through a prototype) and is
  `None` for every other expansion: an operator form, a positional or
  special parameter, a substitution, arithmetic, a glob, brace or tilde. It
  is structural: inside a double-quoted part it decodes the source runs
  between the expansions' spans with the lexer's escape rule
  (`removeDoubleQuoteEscapes`, pinned to the lexer by the property test),
  never a find-and-replace on `value`. A substituted value is literal text,
  never re-read. Unquoted, bash would split and glob it, so the result is
  `None` when the value holds a blank, `*`, `?`, `[` or an extglob opener,
  and when the word is only unquoted expansions that are all empty, since
  bash then passes no word (#1522). With `{ context: "assignment" }` it
  reads an assignment's value, which bash neither splits nor globs: those
  refusals lift, an empty value stays `""` and a glob part is its text, and
  nothing else does. A brace span stays `None` (bash brace-expands a
  declaration builtin's argument, `export X=a{b,c}`), and so does a tilde
  part. The lexer marks a tilde after the first `=` and each unquoted `:` of
  any word written `NAME=…` or `NAME+=…` (subscripted names included), an
  argument or a redirection target, not only a leading assignment: bash 5.3
  expands those in every command outside POSIX mode (`echo X=~/a`,
  `make PREFIX=~/x`, `command export X=~/a`, `> X=~/r`), and not in
  `"X"=~/a`, `X\=~/a`, `a.b=~/a`, `-X=~/a`, after a second `=`, or in
  `X=~"/a"`. Before this, `literal` read `export X=~/a` as `X=~/a`, a value
  bash never passes. POSIX mode expands only a declaration builtin's, so the
  parse over-reports there.
  `ShellAssignment.valueWith(assignment, vars)` is that reading of a leading
  `X=…`. No `ShellAssignmentBuiltin` helper reads its operands so, because
  `ShellCommand` unwraps `command` and bash splits `command export X=$y`
  (bash 5.3, probed); the caller passes the context for an operand written
  as `NAME=` under the builtin as written.
  `ShellWordPart.ShellDoubleQuotedPart.pieces` gives a double-quoted part's content as
  decoded text runs (strings) and its expansion parts in source order, since
  `value` keeps each expansion's source beside decoded text and an escaped
  `\$b` reads like `$c` there; `literalWith` reads its parts through it.
- **Not `CommandLine.Word`.** The result types are deliberately not core's
  `CommandLine` vocabulary, so analyzer output cannot be handed straight to a
  spawner. Anything to execute goes through `CommandLine` after validation.

## The surface

Each module is a namespace, listed by the index and published at its own
subpath (`@effected/shell/ShellScript`). A class named after its module is
reached through it, as `ShellScript.ShellScript`, and what only named a class is
a function of the module. Exports are written without the module.

| Module | Exports | Concept |
| --- | --- | --- |
| `ShellSyntax` | `parse`, `parseEffect` | `parse(input): ShellScript.ShellScript`, total and synchronous; `parseEffect(input)`, the same behind the `ShellSyntax.parseEffect` span with no failure channel. |
| `ShellScript` | `ShellScript`, `CommandWalk`, `NestedScript`, `Truncation`, `DEFAULT_MAX_DEPTH`, `WALK_RECORD_LIMIT`, `WALK_CHARACTER_LIMIT` | `source`, `segments`, `groups`, `comments`, `diagnostics`; `commands()` resolves each segment to a `ShellCommand.ShellCommand`; `substitutions()` lists every command and process substitution at this level in source order; `commands({ aliases })` and `allCommands({ commandStrings, shellInput, aliases, shouldStop })` read more; `allCommands({ maxDepth })` parses every distinct substitution body to `maxDepth` (default `ShellScript.DEFAULT_MAX_DEPTH`, 16), within an enforced budget (`WALK_CHARACTER_LIMIT`, `WALK_RECORD_LIMIT`), into a `ShellScript.CommandWalk`: `scripts` (a `ShellScript.NestedScript` per parsed script, breadth first, with `depth`, `script`, `substitution`, `parent` and `segment`, the index of the parent segment holding the substitution), `truncations` (a `ShellScript.Truncation` per substitution not parsed, with `reason` `"depth"` or `"budget"`, `depth`, `substitution`, `parent` and `segment`), `truncated`, and `commands()` across every script. |
| `ShellSegment` | `ShellSegment`, `Operator`, `Role` | One simple command: `words`, `assignments` (leading `FOO=1` prefixes), `redirections`, `operator: Option<ShellSegment.Operator>` joining it to the next segment, `groupDepth` (parenthesis nesting), `group: Option<number>` (the innermost `( … )`, an index into `ShellScript.ShellScript.groups`), `role` (`"command"`, `"conditional"` for a `[[ … ]]`'s operands after a split, `"casePattern"`), `inPipeline`, `background`, `start`, `end`; a `heredocs` getter. |
| `ShellGroup` | `ShellGroup` | One `( … )` subshell: `start`, `end`, `parent: Option<number>`, `closed`. Groups are numbered in opening order, so a parent precedes its children. |
| `ShellWord` | `ShellWord`, `literalWith`, `Context`, `LiteralWithOptions` | `start`, `end`, `raw`, `parts`; the derived `joined` (`raw` without the backslash-newlines bash removes, kept only inside a top-level `'…'` or `$'…'` part) and `literal: Option<string>` with ANSI-C escapes decoded; `literalWith(word, vars, { context? })` substitutes known plain variables, `context` `"assignment"` (type `Context`) reading an assignment's value, which bash neither splits nor globs. |
| `ShellWordPart` | twelve part classes, `ShellWordPart`, `ExpansionPart`, `SubstitutionPart` | Quoting provenance on a domain `kind` discriminant: `bare`, `singleQuoted`, `doubleQuoted` (with its `expansions`, and `pieces`: decoded text runs and expansions apart), `ansiC`, `variable`, `commandSubstitution`, `arithmetic` (the `$((…))` expansion, or with `command` `true` the `((…))` command), `processSubstitution`, `glob`, `brace`, `tilde`, `opaque`. `variable`, `arithmetic`, `brace` and `opaque` carry the `substitutions` inside them. |
| `ShellAssignment` | `ShellAssignment`, `valueWith` | `name`, `append` (`+=`), `value: ShellWord.ShellWord`, `subscript`, `start`, `end`, `raw`, and the derived `joined`; `valueWith(assignment, vars?)`, `literalWith` over `value` in the assignment context. |
| `ShellRedirection` | `ShellRedirection`, `Operator`, `Mode` | `fd: Option<number>`, `variable: Option<string>` (the name in `{fd}<file`), `operator`, `target: ShellWord.ShellWord \| ShellHeredoc.ShellHeredoc`, `start`, `end`; the `mode` getter (`output`, `append`, `input`, `readWrite`, `duplicate`, `heredoc`, `hereString`) and `writes` (output, append, readWrite). `>&` is a duplicate when its fd is not 1 (bash: `2>&f` is an ambiguous redirect and writes nothing) or its literal target is a descriptor (`2`, `2-`, `-`, quoted or escaped); otherwise it writes the file, `>&$x` included (bash 5.3, probed). |
| `ShellHeredoc` | `ShellHeredoc` | `delimiter`, `quoted`, `stripTabs` (`<<-`), `body` with `start`/`end` offsets, `terminated`, and `expansions` for an unquoted body; a `text` getter strips `<<-` tabs, and `joined` is the body as bash reads it (backslash-newlines removed from an unquoted body before `<<-` strips each joined line's tabs, kept in a quoted one). |
| `ShellAssignmentBuiltin` | `ShellAssignmentBuiltin` | `ShellCommand.ShellCommand.assignmentBuiltin` for `declare`, `typeset`, `local`, `export`, `readonly`: `builtin`, `options` and `operands` as `internal_getopt` splits them (`+` options for the first three only, `--` in neither list), `resolved` (`false` from a word in option position with no literal), and `associativeFrom: Option<number>`, the first operand whose array keys bash reads as strings, from `fix_assignment_words`' scan of the words as written. |
| `ShellComment` | `ShellComment` | A `#` comment's `text`, `start`, `end`. |
| `ShellDiagnostic` | `ShellDiagnostic`, `Code` | `code`, `offset`, `length`, a derived `message`; the `offset`/`length` pair satisfies `@effected/source`'s `SourceRange`. |
| `ShellCommand` | `ShellCommand`, `fromSegment`, `commandString`, `splitString`, `SplitWord`, `wrapperNames`, `reservedWords` | `segment`, `name: Option<string>`, `args`, `wrappers`, `evaluated` (the words of every `[[ … ]]` and `((…))` the segment evaluates, skipped or named), `assignmentBuiltin`; `ShellCommand.fromSegment(segment)` unwraps `sudo`, `env`, `command`, `exec`, `nohup` and `time` (matched by last path segment), and skips the words that name no command: reserved words (`!`, `{`, `}`, `if`, `then`, `elif`, `else`, `fi`, `do`, `done`, `while`, `until`, `esac`, `coproc`), `[[ … ]]`, `((…))`, `for`/`select NAME` before `do` or `{`, `function NAME`, and assignments; a `"conditional"` segment names nothing up to its `]]` and a `"casePattern"` segment nothing at all. `ShellCommand.commandString(command, vars?)` returns the script of a shell's `-c` (`bash`, `sh`, `dash`, `zsh`, `ksh`: option clusters, `-o`/`-O` arguments, `--rcfile`, `--` and a lone `-` read) or the space-joined words of `eval`, through `literalWith`, `None` on any non-literal word on the way. |

### Operators and segments

Segments split on the control operators `&&`, `||`, `;`, `;;`, `;&`, `;;&`,
`|`, `|&`, `&` and an unquoted newline (reported as `"newline"`). `(` and `)`
end a segment and move `groupDepth` without being operators: the operator a
segment reports is the next control operator after it, so in
`(cd dir; make) && git commit` the `make` segment reports `&&`. Each `(`
opens a numbered `ShellGroup`, so `(cd a); (rm x)` and `(cd a; rm x)` differ
by `group`. A function definition's `NAME()` opens none.

Inside `[[ … ]]` a lone `<`, `>`, `(` or `)` is a word of the test (bash
compares strings; `[[ a>b ]]` creates no file), never a redirection or a
group. The test still splits on `&&` and `||`, which bash allows a newline
after; its later segments carry `role` `"conditional"`, and the lexer's
`conditional` flag ends at `]]`, at any other control operator, or at a
newline anywhere else, which bash rejects, so the flag never outlives a test
bash would accept.

A `case` is a state stack (subject, `in`, patterns, body), each entry at the
group depth it opened in, so a group that closes drops a case left open
inside it. A pattern's `(`, `|` and `)` are pattern syntax and move no group;
the patterns form a `"casePattern"` segment ending at the `)`, and `;;`,
`;&` and `;;&` go back to the patterns. The nested scanner keeps a `CASE`
frame for a `case` word at a command start, so `$(case x in a) b;; esac)`
ends at its own `)`. A `case` the nested scanner does not recognise (one
preceded by a word longer than a reserved word, for example) ends the
substitution at the pattern's `)`, which over-reports.

`inPipeline` and `background` hold when the segment's own operator or the
one before it is `|`/`|&` (or its own is `&`), and for every segment inside
a compound command (`{ }`, `if`, `while`, `until`, `for`, `select`, `case`,
a group, `[[ ]]`) that is piped or backgrounded as a whole. Both are summed
over difference arrays, linear in the segments. `coproc` is a reserved word,
not a wrapper: `ShellCommand` skips it (and `coproc NAME` before a compound),
so `coproc cd d` names `cd`. A `coproc` runs asynchronously in a subshell, so its
segment and every segment of the compound it runs (`coproc NAME { … }`,
`coproc ( … )`) are `background`: the lexer's `asyncRanges` feed the same difference array
as a trailing `&`. A reserved word is recognised only as a command's first
word: an assignment or redirection sets `RawSegment.prefixed`, after which
`[[`, `case`, `{`, `coproc` and the rest are command names, as in bash
(`FOO=1 [[ a || rm x ]]` runs `[[`, which fails, then `rm`); `ShellCommand`
checks the same by the prefix offsets between words, and the nested scanner's
`commandStart` never treats a `>&`, `<&` or `>|` target as a command start.
Function definitions are tracked in the lexer: a `()` after a command word, or a
first-word `function`, opens a `RawFunction` whose body is the next compound
command (closed with the compound stack), or which is abandoned, unclosed, at
whatever comes instead: a word, an assignment, a redirection or a control
operator other than a newline, all of which bash rejects, or a `[[ … ]]` or
`(( … ))` body, which bash accepts and the lexer leaves unmarked
(over-reporting). Segments carry the innermost one in
`ShellSegment.ShellSegment.function`, and `commands()` still reports body commands, which
fails closed. A segment with
no word, assignment or redirection is dropped. An operator with no command
before it (`&& b`) records an `EmptyCommand` diagnostic.

### Heredocs

`<<` and `<<-` register a pending heredoc; at the next unquoted newline its
body is consumed through the delimiter line, so operators inside the body are
never split on.[^bash-manual] A CRLF line break counts as a line break, at segment level and
when matching a delimiter line: a guard over-reporting a command the shell
would not run is the safe direction. Inside `$(…)` the nested scanner skips
heredoc bodies the same way, which is what keeps the apostrophe in
`git commit -m "$(cat <<'EOF' … it's … EOF)"` from opening a quote.

Inside arithmetic, `<<` is a shift. A `((` is lexed as the arithmetic
command, one word with an `arithmetic` part, until its `))`, and a `$((` or
the legacy `$[` as the arithmetic expansion; none registers a heredoc, at top
level or in the nested scanner, so `(( x = 1 << 2 ))` or `echo $[1 << 2]`
followed by a line `2` hides nothing. The `[ … ]` subscript of a
command-position word that starts `NAME[` is arithmetic too, and bash reads
it as a matched pair, spaces, newlines and `#` included, whether or not an
`=` follows. The lexer does the same: `a[1 << 2]=x` is an assignment, and
`a[1<<2]` with no `=` a word whose subscript is one `opaque` part. A
subscript holding a substitution is still an assignment, with the substitution
on its `subscript` field, so `ShellScript.ShellScript.substitutions` lists it and command
position continues past it. The nested scanner, which does not track command position, reads
a subscript at every word start inside `$(…)`, which can only over-report.
When the second parenthesis closes with no `)` right after it (`((cmd) )`),
the text is two subshells, as bash decides: `$((` becomes a command
substitution, and a top-level `((` is re-lexed as groups. Inside that span a
`<<` opens no heredoc, which only over-reports, and keeps the lexer linear on
a megabyte of `((`. A plain `let x=1<<2` is still a heredoc, as in bash.

Command position is bash's `reserved_word_acceptable`, carried by the lexer's
`Follows` states: `time -p` and `time --` keep it, the word after `function NAME`
or `coproc NAME` gets it back, and so does a reserved word after `]]`, `((…))` or
`for NAME`. Over-arming only stops a `<<` from opening a heredoc.

A backslash-newline is removed before bash tokenizes, so `skipContinuations`
sits at every lookahead that joins two characters into a token, in both scanners
and in delimiter reading. It stays literal in a comment, in single quotes, after
an escaping backslash, and in a quoted heredoc body; under an unquoted delimiter
two lines are joined before the delimiter comparison, so `E\⏎ND` ends `<<END`. A
backslash before a CRLF escapes the CR, and the LF ends the command.

A delimiter holding `$(`, `$((`, `$[`, `${`, a backtick, `<(` or `>(` reads no
body and records `ExpansionInHeredocDelimiter`: bash reads the word as a matched
pair and rebuilds a `$( … )` from its parse, so `<<$(  true  )` ends at a line
`$(true)` and the delimiter line cannot be known. `$'…'` and `$"…"` delimiters
are their quoted text.

Any `$` or backtick that reaches `${…}`, an arithmetic expression or a
subscript (an array value's `[key]=` included) quoted or escaped records
`QuotedSubstitutionInExpansion`, whatever follows it: in a `'…'` run, in a
`$'…'` run after decoding, as a literal `$` in a `"…"` run directly inside the
frame (`"$"`, `"a$"`, not the `$` of `"$HOME"` or `"$$"`), or after a
backslash (`\$`, `` \` ``). So does a bare `$` before an escaped `(` or
backtick (`x=([$\(cmd\)]=1)`, where removing the backslash leaves `$(`;
`$\n` and a top-level `echo $\(cmd\)` run nothing). bash honours the
quoting while it finds the closer, then, in a double-quoted or heredoc
`${…}`, in any arithmetic and in an indexed array's key, removes it and
reads the text again, so the `$` joins whatever follows it, the next run
included: `echo "${x:-'$(cmd)'}"`, `"${x:-"$"(cmd)}"`,
`"${x:-$'\x24'(cmd)}"`, `x=(['$'(cmd)]=1)` and `x=([\$\(cmd\)]=1)` all run
`cmd`. The operator and quoting that keep the text literal
(`"${x//a/'$(cmd)'}"` runs nothing), and what the `$` joins, are not
modelled, so every such `$` is reported, and no substitution part is placed
for it. A quoted `$` inside an expansion is rare in real commands, and an
over-report beats a hide. A top-level word is not read again: `$'\x24(cmd)'`,
`"$""(cmd)"` and `\$'(cmd)'` keep the literal `$(cmd)` and nothing is
recorded.

Honouring the quote to find the closer is bash's default mode only. POSIX mode
(`set -o posix`, or an inherited `POSIXLY_CORRECT`) takes a `'` inside a
double-quoted `${…}` for an ordinary character, so in
`echo "${x:-'}"; cmd; echo "'}"` the first `}` closes the expansion and `cmd`
runs, where the default mode runs nothing. The nested scanner tracks, per frame,
whether it sits in double quotes or a heredoc body, and a run there whose text
the POSIX reading leaves unbalanced (a `}` or `]` it takes as the closer, or a
`"`, `${` or `$[` left open) records `QuotedCloserInExpansion`. A balanced run
(`'${y:-v}'`) reads the same in both modes and records nothing; arithmetic and
an unquoted `${…}` honour the quote in both modes.

### Command resolution

`ShellCommand.fromSegment` is a pure function, so a consumer can resolve any
segment. It skips the words that name no command, then unwraps the six
wrappers with their own options (`sudo -u root`, `env -i -u X FOO=1`,
`exec -a name`, `time -p`, `command -p`). The skipped words include more
than reserved words, because bash lets a compound command's closing word run
straight into the next keyword without a separator: `if [[ 1 ]] then git
commit; fi`, `for ((;;)) { git commit; }`, `function f { git commit; }` and
`time { git commit; }` are each one segment whose command is `git`.
Assignments after any of those count too (`if [[ x ]] then FOO=1 git`), and
the lexer itself records an assignment after a reserved word or `time`.

Each wrapper's options are read as `getopt_long` reads them, from a table that
is the union of its implementations (GNU and BSD `env`, sudo 1.9, the `time`
reserved word and GNU and BSD `time`): a long option is its exact name or a
unique prefix of one (`env --unse X` is `--unset`), and an unknown option or an
ambiguous prefix (`env --i`) stops resolution with `name` `None`, since it may
take the word after it. `env` reads options up to `--` or its first other word,
then takes every word holding an `=` as an assignment (`env -- -x=1 git`,
`env =x git`); `sudo` reads one among its options, never one starting `/` or
`=` and never one right after an argv word that is exactly `--`, an option's
value included (`sudo /opt/x=1/git`, `sudo -- A=1 git` and
`sudo -p -- A=1 git` run that word, `sudo -p-- A=1 git` runs `git`), as its
`parse_args.c` `is_envar` and `got_end_of_args` read them. A word before it
that may expand to `--` (`sudo -p "$p" A=1 git`) names no command. Neither
does any word a wrapper steps over, an option's separate value or an
`env`/`sudo` `NAME=value` word, that may not reach it as exactly one argv
word: an unquoted expansion, brace or glob (`env -u $v git`, `env A=$v git`,
`sudo -u {root,x} git`), or a double-quoted `"$@"` or `"${a[@]}"`. bash
splits it, and the wrapper may run a word the analyzer never sees. A
double-quoted `"$v"` is one word and still unwraps.

`env` and `sudo` read their argv after quote removal, so `env "FOO=a b" git`
and `env "-i" git` unwrap; `time` is a reserved word, so only an unquoted
assignment follows it. A wrapper is recognized by its last path segment
(`/usr/bin/env`), while `name` stays as written. `command -v` and
`command -V` only look a name up, so they stop unwrapping and report
`command`. `env -S` is resolved through its string (see
[below](#env--s-command-strings-and-aliases)). When a word in command position, or a
wrapper option, has no literal, resolution stops: `name` is `None` and `args`
are the words from that word on. A segment that runs no command (`fi`, `}`)
also has `name` `None`, but with no `args`, which is how a guard tells the two
apart. A segment whose only command is a `[[ … ]]` or `((…))` resolves to the
name `[[` or `((`, because bash evaluates it and evaluation can run a command
no substitution shows; run straight into `then` or `do`, it is skipped and the
command after it is the name. Either way its words are in `evaluated`, so a
guard refuses an arithmetic test by reading that list, never by scanning the
segment's words.

Nested commands are reached through `script.allCommands({ maxDepth })`, which
parses the body of every substitution `script.substitutions()` lists, and the
bodies inside those, down to `maxDepth`. `substitutions()` lists
every `$(…)`, backtick and `<(…)` / `>(…)` at this level, including those
inside double quotes, assignment values (an array value's elements are lexed
as words, and so are those of an assignment builtin's `declare -a x=(…)`
argument, which bash reads as a compound assignment only after a bare
`declare`, `typeset`, `local`, `export`, `readonly`, `alias`, `eval` or `let`
with no redirection since), braced parameter expansions, arithmetic, brace-expansion spans,
opaque parts and unquoted heredoc bodies, and `ShellSyntax.parse(part.body)`
parses one. A backtick body is the text after bash's escape removal (`\$`,
`` \` ``, `\\`, and `\"` inside double quotes lose their backslash), so a nested
escaped backtick pair is a substitution of the nested parse. Each nested
script keeps its own `diagnostics`, which a guard refuses on as it does the
top-level ones.

### env -S, command strings and aliases

**`env -S`** (`--split-string`, any unique prefix of it, and clusters such as
`-iS`) splits its string by `env`'s own rules and reads the result as more of
`env`'s arguments, options included. The rules are the ones GNU coreutils
(9.4, 9.7, 9.12) and the BSD `env` of macOS share: blanks separate, both
quotes, `\_`, `\c`, a leading `#`, ten character escapes, and `${NAME}`, which
is never split. They differ on a backslash before a blank or a newline, which
only BSD accepts, on an empty `${NAME}` alone, which is an empty argument for
GNU and none for BSD, and on `--split-string`, which BSD lacks. A string they
do not agree on, or `env` rejects, has no name. An argument holding `${NAME}`
is an `opaque` part, not a `variable`: `env` reads its own environment, so a
caller's `vars` must not fill it in, and one that is unset may be no argument.
A split word carries the span of the word its string was written in.

**Command strings** are read by `allCommands({ commandStrings: true })`, not
by a separate resolver: a string holds a script, not one argument list, so the
answer is more scripts in the walk, under the same depth cap and budget. A
string that is not known goes in the walk's `unread`, which makes it
`truncated`. It is opt-in, since a caller that walks
`ShellCommand.commandString` itself would read each script twice.

**A shell's input** is read by `allCommands({ shellInput: true })`, which
turns `commandStrings` on: a shell that a command string starts can read the
command's own input, so a guard that asks for one needs the other. It is a
second option because it refuses more: a pipe into a shell (`curl … | sh`) and
a bare `bash` go in `unread`. The input is known only from the last
redirection of descriptor 0 on the command itself, or, for the one command of
a command string, from the command that runs the string. Everything else
(a redirected `{ … }` or function, an `exec` before it, a command that may
have read some of it) is unknown rather than guessed. So is a script file that
names another descriptor, as `/dev/fd/3` and `<(…)` do. A `{fd}<` beside a
shell or `eval` makes it unread, since bash 5.3 reads a descriptor's name
there and bash 3.2 reads an argument. That holds when the descriptor also costs
the command its name (`bash -c '…' {a[$i]}<file`): it is unread if any reading
of the segment runs a shell or `eval`. What a `read` inside
the script takes from it is not modelled.

**A redirection that names its descriptor** (`{fd}<file`, `{a[0]}>file`) is
read as bash 5.3 reads it, so `{fd}</dev/null git push` is a `git` command.
bash 3.2 looks for a command called `{fd}` there and runs nothing, so a guard
loses nothing by that reading. Two cases are exceptions. A shell or `eval`
stays unread, as above, because its arguments decide what it runs. And a
wrapper's option may take the name as its value: `env -u {fd}<file git push`
runs `push` in 5.3 and `git` in 3.2. `fromSegment` resolves the segment both
ways, and answers no name when they find different commands. Its `args` then
hold the words that may run, never an empty list, which would say that nothing
does. `mode` still calls `{fd}>&file` a write, which it is in bash 3.2 and an error
in 5.3. A subscript holding any `$` or backtick (`{a[$i]}<file`,
`{a[$"0"]}<file`) leaves the name a word: dropping it would hide the commands
of a `$(…)` inside it. Anywhere in a command, it leaves the command without a
name, because the words cannot say which argument comes first. A subscript over
a name (`{a[x]}<file`) stays in `variable`: like `a[x]=1`, it runs what `x`
holds, and a guard must refuse it. bash expands an indexed array's subscript
whatever its quotes, so `{a['$(cmd)']}<file` runs `cmd`, and is reported as
`QuotedSubstitutionInExpansion`.

**`shouldStop`** is asked before each nested script, never inside one parse,
so a caller holds its own deadline and the walk stays synchronous and pure. A
stopped walk is `truncated`.

**Aliases** are a caller's `ReadonlyMap` of name to body, and rewrite the text
before one parse, as bash does while it tokenizes. That is sound only for a
body that cannot change how the text after it reads, so any other body is
unread. So is a use bash versions disagree on: after a redirection (3.2), and a
trailing blank carried out of an inner alias (5.3 alone) or past an operator
(all but 5.3). An unread use has no name and an `UnreadAlias` diagnostic, so it
fails closed whether a guard reads commands or diagnostics. A new shell's `-c`
reads no aliases without `-i`. An alias that reaches itself through a
substitution (`a='X $(a)'`) never ends in bash, and is truncated at the depth
cap here.

fish, csh, PowerShell and `cmd` have other grammars and are not read: their
command strings stay arguments of a command with their own name.

### The walk: cost model and cap

Decision (#1266, ruled by the lead of the 2026-11-08 follow-up sweep):[^issue-1266]
the walk re-lexes each body as a fresh script, so its cost is O(n × depth),
and that cost is accepted rather than lexing every depth in one pass. One
pass would need the lexer to emit nested segments, a second engine for a cost
that real commands never pay.

The bound is enforced, not derived. The first version derived it ("bodies at
one depth are disjoint slices, so at most `maxDepth + 1` times the input"),
and review falsified that: inside arithmetic, a subscript, `${…}` or `$[…]`, a
`$((a) …)` that falls back to a command substitution is listed beside the
substitutions inside it (`a[$((a) $(b))]=1` lists `(a) $(b)` and `b`), so the
walk re-parsed the same bodies at every depth, exponentially in the cap. A
1 KB gadget built 521,729 scripts (9.5 s, 905 MB), and a 6,171-byte input
whose first line is `git commit -m x` ran the README guard out of heap with
no verdict, where bash ran the commit. So, in fix round 1 (rulings of the
same lead):

- Each distinct substitution is parsed once, keyed by its span in its frame:
  a body that is an exact slice of its parent's text shares the parent's
  frame at an offset, and a backtick body changed by escape removal starts a
  frame of its own. The walk is breadth first, so the first sighting of a span
  is its shallowest depth and a later one is skipped. Overlapping parts are
  not deduped to the outermost, because an inner part can be one the outer
  body's parse never yields.
- The walk enforces a budget. Body characters total at most
  `maxDepth` × the input length, at most `ShellScript.WALK_CHARACTER_LIMIT`
  (64 MiB) whatever the cap, in at most `ShellScript.WALK_RECORD_LIMIT`
  (10,000) records, scripts and truncations together. The substitution that
  would pass it is recorded as a `ShellScript.Truncation` with the reason
  `"budget"` and the walk stops, so the guard refuses it like any truncation.

Fix round 2 (rulings of the same lead) closed two linear shapes that still
cost over a second at 1 MB. Depth truncations were unbudgeted:
`$(` × 16, then `$()` × 349,000, then `)` × 16 recorded 349,000 of them in
1,234 ms. And a 100,000-script limit let a cheap fan-out walk for over a
second (`$($()$()$()$())` repeated to 1 MB: 1,153 ms). So scripts and
truncation records now share one limit, `ShellScript.WALK_RECORD_LIMIT`, which
was lowered to 10,000. The queue never holds more substitutions than the
limit leaves room for (each becomes exactly one record), and the first one
left out is the walk's one `"budget"` truncation. 10,000 is measured against
real input: across 56,176 Bash tool calls in 878 local Claude Code
transcripts, the most substitutions one command held, at every depth, was 14
(p99 2, p99.9 6, none over 100), so the limit leaves about 700 times the
widest real command.

A command past the cap is never dropped. Each substitution whose body would
sit deeper than `maxDepth` is recorded as a `ShellScript.Truncation` with the reason
`"depth"` (and the depth its body would have had, the part, and the index of
the script holding it), and `truncated` is `true`; the README guard refuses a
truncated walk, even when the body is harmless, since it was not read. The
walk holds its pending substitutions on a queue and never throws. A
`maxDepth` that is not a non-negative number (`NaN`, negative, a string, a
bigint) reads as 0, every substitution truncated; a fraction rounds down; an
absent or `null` one is the default; `Infinity` lifts the depth cap but not
the two limits.

The default cap is 16, from these measurements (2026-11-08, Apple silicon,
Node 26, `process.cpuUsage`; the walk numbers are after fix round 1 unless
marked as round 2):

- Real nesting: 56,176 Bash tool calls from 878 local Claude Code
  transcripts nest {0: 51,713, 1: 4,168, 2: 286, 3: 7, 4: 2} deep, the
  longest 48.7 KB (a first sample of 25,063 calls from 400 of those files
  peaked at 3); the fixture corpora nest at most 2 (`agent-shapes.json`) and
  1 (`shell-quote.json`). 16 leaves four times the deepest real command.
- Hostile chain (`echo $($( … git commit … ))`): at 1 MB, `parse` takes
  24 ms and the walk at cap 16 takes 393 ms, at cap 64 1,520 ms; at 100 KB
  and 400 KB the cap-16 walk takes 30 ms and 122 ms, so it grows linearly in
  the input. A 48 KB chain walks in 17 ms.
- Wide fan-out (`echo $(a) $(a) …`): at 100 KB (20,000 substitutions) `parse`
  takes 79 ms and the walk 177 ms (round 1).
- Round 2, 1 MB, best of three, walk timed apart from the parse of the
  input: every fan-out shape (`$()`, `$(a)`, backticks, `<()`,
  `$($()$()$()$())`, `$($($($()$())$())$())`, `"$(a)"`, `${x:-$()}`, a heredoc
  of `$()`, `a[$((a) $(b))]=1;`, backtick escape frames, a mass of 17-deep
  chains) stops at the record limit in 21 to 137 ms of walk, and
  `G(16, 8)` × 1,000 at `Infinity` in 210 ms. The guard's whole cost on them
  (parse, walk and its checks) is 130 to 750 ms, except the backtick fan at
  1,081 ms, whose parse alone takes 1,069 ms. The shapes whose walk still
  costs 0.8 to 1 s are a dense body under a chain, the fix-round-2 shape
  above (989 ms) and its 900 KB variant (812 ms): their walk is one parse of a
  megabyte of `$()`, which happens before any record is counted. That floor
  is the lexer's own cost, about 1.4 µs per substitution (`$()` × 349,000:
  479 ms to lex, 703 ms to lex and materialize), so a megabyte of densely
  packed substitutions costs about a second to parse wherever it sits; the
  walk adds at most about one more such parse, since a substitution is
  listed directly by one body (or, for the overlaps, a few).
- The overlapping gadget, `G(16, 8)` (1 KB): 18 scripts, then a `"budget"`
  truncation, in 1 to 4 ms at cap 16; 5 ms at cap 4, 8 ms at cap 64, and
  21 ms (145 scripts, no truncation) at `Infinity`. The 6,171-byte guard
  repro is refused in 3 ms. 48 KB of gadgets walks in 41 ms to its budget
  (822 scripts, 175 MB resident for the whole process).
- Constructing a `ShellScript.NestedScript` does not re-validate the script it
  holds: 1,000 makes take 2.3 ms over a one-segment script and 1.5 ms over a
  100,000-segment one.

### Laziness and the size gate: ruled out of the package

Decisions (#1288, 2026-11-10, measured on Apple silicon, Node 26,
`process.cpuUsage`, best of three, 1 MB inputs, walk timed apart from the parse):

- **No lazy `allCommands`.** The parse dominates the walk in six of eight
  hostile shapes (`$()` fan: parse 719 ms, walk 31 ms; `$(a)` fan (each followed by a space): 684 / 59;
  backtick fan: 809 / 54; 16-deep chains: 116 / 73; `$($()$()$()$())`:
  175 / 144; plain words: 530 / 5), so a guard stopping at its first refusal
  saves at most the walk. The walk dominates only where it parses a dense body
  under a chain (11 / 958) or the overlapping gadget (22 / 203), and there an
  adversary moves the first refusal to the deepest script: in
  `echo $(` × 16 around a dense body, every level is `echo` and a lazy guard
  first refuses at script 16 of 17, paying the full 1,036 ms. Laziness lowers
  the cost of inputs that are refused early, not the worst case, so it buys a
  guard nothing it can rely on, and the eager walk stays the only form.
- **No size gate in the package.** `parse` is total and never refuses, and
  the affordable size is the consumer's: it depends on its hook's timeout and
  its agent's commands (the longest of 56,176 recorded Bash calls is 48.7 KB).
  At 256 KB the costliest shapes parse and walk in about 250 ms (backtick fan
  265 ms, the dense echo chain 238 ms), linear in the input. The README guard
  gates at 256 KB before `parse`, and the plugin's shell reference tells
  guards to.

`__test__/ShellScript.hostile.test.ts` holds the walk to a growth ratio below
8 over a deep chain (at cap 16 and 64), a wide fan-out and fan-out at every
depth. `__test__/ShellScript.test.ts` refuses the 6 KB gadget within its
character budget; stops at the record limit; fuzzes 2,000 shell-dense strings at five
caps for no throw, the budget, and every top-level substitution reached;
returns a truncation for half a million `$(`; and walks a 4,000-deep chain at
`Infinity` in a child `node --stack-size=200`, which a recursive walk cannot.

## Architecture

`src/internal/` is the engine: one forward scan producing raw records
(`internal/lexer.ts`), a nesting-aware skip scanner for opaque bodies
(`internal/nested.ts`) and the ANSI-C decoder (`internal/ansiC.ts`).
`internal/materialize.ts`, the only importer of `internal/lexer.ts`,
materializes the records into the Schema classes; `ShellSyntax.parse` and
`ShellScript.ShellScript.allCommands` both build scripts from it, so neither
needs the other. Every class the parse builds is declared in an
`internal/shell*.ts` file and published by name from its module, so the engine
never imports the module it serves. `ShellScript`, `NestedScript`, `Truncation`
and `CommandWalk` are built only by their own module and stay in it.
Nothing recurses on input depth: the nested scanner keeps an explicit frame stack, the bracket-glob scan caches its last failure, and brace
expansion is matched with a stack over the word's events, so every input is
lexed in linear time.

The nested scanner holds what a megabyte of openers keeps live in typed
arrays, not on the JS heap: its frame stack (#1387) and the substitutions it
records at the top level (#1429). An arithmetic frame is not a substitution,
so every `$((` records one, and a run of `$((` that never closes is
hundreds of thousands of records, all live until the scan ends. As objects
they cost about 64 bytes of heap per input character, grew the collector's
work faster than the input, and made `$((` read 7.6x from one megabyte to
four; held in an `Int32Array` they cost no heap, and a 4 MiB parse fell from
about 148 ms of CPU to 96 ms.

The scanner reuses both buffers between scans. Allocated on every parse,
they were external memory, about 37 MB per megabyte of `$((` once doubling
is counted, and V8 requests an old-space collection for each step of
external growth. `Growth` keeps the fastest of five samples, so at the
smaller size some samples missed every collection and at the larger none
did: the ratio measured when the collector ran, not the parse. A scan takes
the spare buffers on entry and gives them back from `finish`, so a scan
entered while another holds them allocates its own; nothing a scan returns
refers to them, and every field is written before it is read. A buffer the
scan used under a quarter of is dropped instead of given back, so an
ordinary parse after a hostile one releases it and the package holds no
megabytes past it. `scanNested` is a leaf today: nothing it calls reaches the
lexer or itself.

Measured on 2026-11-28 with `Growth.measure` (CPU time, fastest of five,
four times the size against the size), `$((` / `((` / `$(`:

| Scanner | macOS, ¼ MiB → 1 MiB | macOS, 1 MiB → 4 MiB | Linux container with a 300k-object live heap, 1 MiB → 4 MiB |
| --- | --- | --- | --- |
| Allocating per scan (doubling) | 4.1–6.8x / 4.1–5.0x / 3.8–3.9x | 5.6–6.1x / 4.8–5.1x / 5.1–5.4x | 4.4–8.9x / 4.8–6.7x / 5.1–6.9x |
| Reused buffers, quarter-use release | 4.1–4.8x / 4.0–4.6x / 4.2–4.6x | 3.7–4.4x / 3.9–4.4x / 4.1–4.9x | 3.8–4.6x / 3.8–4.2x / 4.1–4.7x |
| Reused, never released | 4.0x / 4.0x / 4.0x | 3.9–4.1x / 3.9–4.1x / 4.0x | not run |
| Right-sized to the input on first growth | 4.3–6.7x / 4.0x / 4.0x | 4.7–4.9x / 4.4x / 4.5–4.7x | not run |
| Growth factor 1.5 | 7.5x / 6.4x / 4.6–6.6x | 4.4–6.8x / 3.3–3.4x / 5.3–5.7x | not run |
| Fixed 4096-record chunks, no copying | 4.2–4.3x / 4.1–4.2x / 4.0x | 4.3–4.8x / 4.6–4.8x / 4.1–4.6x | not run |

Reuse is the only shape that stops the allocation, so it is the only one
that reads linear at both spans. A repeated 4 MiB `$((` parse costs about
49–62 ms of CPU with it against 60–66 ms allocating; a first parse, which
allocates either way, costs the same. Right-sizing allocates the
input's whole bound for any scan that outgrows sixteen frames, and more in
total than doubling did; a smaller growth factor copies more; chunks still
allocate per parse and cost about 1.5x the CPU in accessors. Inside the
hostile file the three units read 4.0x to 4.3x from one megabyte to four
on macOS. On macOS they also pass on the old scanner: 4.3x to 5.5x with the
allocating buffers, 4.9x to 8.0x with an object per `$((`. So on macOS they
guard against a return to super-linear work and do not tell the fix from
its absence; the evidence for the fix is the Linux container's numbers
above, where the allocating scanner read up to 8.9x (and 9.9x from a
quarter megabyte to one) and the reusing one stayed under 4.7x.

## Testing

`__test__/fixtures/` holds the corpus with a provenance README: the
`shell-quote` 1.10.0 parse corpus ported to this package's non-expanding
semantics (each divergence from `shell-quote` named), and the shapes agents
emit (chains, `git commit -m "$(cat <<'EOF' … EOF)"`,
`gh pr create --body-file -` fed by a heredoc, `FOO=1 git commit`,
`cd dir && …`, the wrappers, CRLF input, unterminated quotes). Mutation
controls show each operator and quoting rule matters, and a hostile suite
holds one-megabyte inputs (`"`, `$(`, `((`, `$[`, `a[`, `{`, `[`, `<<a`)
to linear growth, and `$((`, `((` and `$(` from one megabyte to four as
well. `__test__/bypass-regressions.test.ts` pins every shape a review found
bash running that the analyzer once hid, each against a control, and runs
them through the README's guard.

## Limitations

There is no full grammar for compound commands. An `&&` inside `[[ … ]]`
splits a segment (marked `"conditional"`); an arithmetic `&&` or `<` inside
a `((` that the lexer had to treat as groups splits and redirects; a `case`
inside a substitution that the nested scanner does not recognise ends at its
pattern's `)`. Each of these over-reports commands
rather than hiding one. A heredoc delimiter written as `EOF)` inside `$(…)`,
which bash accepts, is not recognized: the substitution comes out
unterminated with diagnostics, so it fails closed. Commands that take a
command string (`bash -c`, `eval`, `xargs`, `find -exec`, `ssh`) are reported
as their own name, and only the first two are read, by a walk with
`commandStrings`. Which word is a shell's script was compared with bash 5.2,
dash, zsh 5.9, ksh93u+m and mksh over 46,245 argument lists: every single-letter
option and every pair of them, with and without an argument, and the long
options. No script one of them ran was missed. A spelling they
read differently is unread (`zsh -oerrexit -c '…'`, `bash +c '…'`,
`bash -login -c '…'`), and so is `ksh 'git push'`, because ksh93 expands a
script's name as shell text.

This was checked against GNU bash 5.3 only, with the reviewed shapes, every position of a backslash-newline in them, and a random differential fuzz. That is evidence, not proof: dash and zsh were not tested, and POSIX-mode bash only for the quote rule above. A guard must not treat `commands()` as a complete gate until these are closed. Three parser modes hide a command with no diagnostic: under `shopt -s extglob` (or an inherited `BASHOPTS`), `echo @(<<E)` and `cat <<E@(x)` read a heredoc bash does not; under `shopt -s expand_aliases` an alias body is never read (`alias c='git commit'`, then `c`); and POSIX mode is otherwise unchecked, except that it expands aliases in a non-interactive shell (`BASH_ALIASES[1]=cmd`, then `1` on the next line). So refuse `shopt`, `alias`, `set -o posix` and any write to `POSIXLY_CORRECT`, assignment tokens or not (`: ${POSIXLY_CORRECT:=1}`, `for POSIXLY_CORRECT in 1`, `select POSIXLY_CORRECT in 1`, `declare {POSIXLY_CORRECT,y}=1` each turned it on), which are reported as command names and assignments, and control the environment (an inherited `POSIXLY_CORRECT`, `BASHOPTS`, `SHELLOPTS` or `PS4`). `hash -p /path/cmd ls`, `enable -n printf` and a write to `BASH_CMDS` or `BASH_ALIASES` with any key, letter-free ones included (`BASH_CMDS[1]=/path/cmd; 1`, `BASH_CMDS=([1]=…)`), make a name run something else, the `alias` class: refuse them too (the README guard refuses any mention of `PS4`, `POSIXLY_CORRECT`, `BASH_CMDS` or `BASH_ALIASES` once quotes and backslashes are removed). A guard matches `joined`, never `raw`: the parse joins `\⏎` (`[\⏎[` is `[[`) but `raw` keeps it, so `[\⏎[ x -eq 0 ]]`, `(\⏎( x ))` and `$\⏎{!x}` slip past a pattern over `raw`. Text handed to another parser is not read: `eval`, `bash -c`, `source`, `xargs`, `find -exec` and `ssh` are reported as their own name, and so are argv wrappers `ShellCommand` does not unwrap (`nice`, `timeout`, `stdbuf`, `setsid`, `doas`, `chroot`, `builtin`). Nor is text bash evaluates as arithmetic, a name or a prompt, where a quoted `'a[$(cmd)]'`, or a variable holding one, runs `cmd` (each checked under bash 5.3): `let`, `trap`, `read`, `declare -i` / `typeset -i` / `local -i` / `export -i` / `readonly -i`, a nameref (`declare -n`) and later assignments to an integer variable, a subscripted name given to `declare` / `typeset` / `local` with any options (`declare 'a[$(cmd)]=1'`, or a name a variable supplies, `declare "$x"`; `export` and `readonly` run nothing for it), `printf -v`, `[ -v` and `test -v`, `[[ … ]]` with an arithmetic test (`-eq -ne -lt -le -gt -ge`, bare names included) or `-v`, `(( … ))` / `$(( … ))` / `$[ … ]` / `for (( … ))` over a variable, a variable as a subscript, array-literal key, substring offset or length, or indirection (`${a[x]}`, `a[x]=2`, `a=([x]=1)`, `${a:x}`, `${@:x}`, `${a[@]:x}`, `${s: -x}`, `${!x}`, special parameters too: `${-:x}`, `${?:x}`, `${$:x}`, `${#:x}`), `${x@P}` and `PS4` under xtrace (`PS4='$(cmd)'; set -x; :`, also `set -o xtrace`, `shopt -so xtrace`, `bash -x`), and an indexed array's key over a name in an assignment builtin's array value (`declare -a x=([k]=1)`, `declare x=(…)`, `export x=(…)`, where the unquoted literal `declare -A h=([k]=1)` evaluates nothing, though an `-A` after the value does not count), and a quoted, escaped or expanded value the builtin re-reads as an array when its target is one, `local` included when the name is already a local array in the same function (`declare -a 'x=($(cmd))'`, `v='($(cmd))'; declare -a x="$v"`, `x=(); declare x='($(cmd))'`), which the parse cannot see because the text is quoted. A guard must refuse these by name, as the README guard does, reading `[[ … ]]` and `((…))` from `ShellCommand.ShellCommand.evaluated`. The segmenter also splits a `[[ … ]]` on `&&`, `||` and `(`, so its operands surface as fake command names in later segments (`[[ 0 == 1 || 'a[$(cmd)]' -eq 0 ]]` names `a[$(cmd)]`): the README guard follows a `[[` to its unquoted `]]` across segments. An option a variable supplies (`[ "$op" x ]`) is read only at run time. A script with any diagnostic may hide a command (`x=$(echo a[ )` swallows the lines after it as one unterminated substitution), so treat every diagnostic as a refusal, as the README guard does.

[^issue-1204]: <https://github.com/spencerbeggs/effected/issues/1204>
[^systems-guard]: savvy-web/systems,
    `packages/silk-effects/src/commitlint/hook/parse-bash-command.ts`
[^issue-1266]: <https://github.com/spencerbeggs/effected/issues/1266>
[^bash-manual]: <https://www.gnu.org/software/bash/manual/bash.html>, sections
    3.1 (shell syntax), 3.5 (expansions) and 3.6 (redirections)
[^owner]: The owner ruled on 2026-11-06 for a new pure `@effected/shell`
    package with `effect` as its only peer, leaving `@effected/commands`
    unchanged on this branch.
