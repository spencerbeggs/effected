# @effected/shell

## 0.8.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.8.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.8.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.7.0

### Breaking Changes

- `ShellTruncation.reason` has a new value, `"stopped"`. It appears only in a walk given `shouldStop`, but a `switch` that covers every reason must handle it
- `ShellRedirection` has a new field, `variable`: the name in `{fd}<file`, or `None`. Code that builds a `ShellRedirection` must pass it

### Features

- `allCommands({ shellInput: true })` reads the script a shell is given on standard input, along with command strings. A literal here-string or heredoc is parsed (`bash <<< 'git push'`, `bash -c sh <<< 'git push'`), and a shell whose input is not known (`curl … | sh`, `bash <(curl …)`) goes in `unread`, which makes the walk `truncated`
- `allCommands({ shouldStop })` asks a function before each nested script whether to end the walk, so a caller can hold a deadline. A walk it stops is `truncated`
- `ShellCommand.splitString(text)` splits a string into words as `env -S` does, or answers `None` when `env` would reject it [#1810][#1810]

### Bug Fixes

- `{fd}</dev/null git push` is a `git` command. The parser took `{fd}` for the command name, so a guard that looked for `git` missed it. The same holds for any redirection and for an array element, such as `{a[0]}>out`
- A command has no name when shells disagree on which word runs, as in `env -u {fd}</dev/null git push`, where bash 5.3 runs `push` and bash 3.2 runs `git`
- A command also has no name when a word in it may be a descriptor whose subscript holds a `$` or a backtick, as in `git {a[$i]}</dev/null push`. A shell or `eval` that loses its name so is still in `unread`, and its walk is `truncated` [#1812][#1812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1810]: https://github.com/spencerbeggs/effected/pull/1810

[#1812]: https://github.com/spencerbeggs/effected/pull/1812

## 0.6.0

### Features

- `ShellCommand` resolves `env -S`, `--split-string` and clusters such as `-iS` to the command inside the string, using `env`'s own splitting rules. A string it cannot split exactly still has no name
- `allCommands({ commandStrings: true })` also reads the scripts that `bash -c` (and `sh`, `dash`, `zsh`, `ksh`) and `eval` run. Commands whose script it cannot read are listed in the walk's new `unread` field and make the walk `truncated`
- `commands({ aliases })` and `allCommands({ aliases })` expand the aliases you pass as bash does. A use that cannot be expanded exactly has no name, and `allCommands` also records an `UnreadAlias` diagnostic for it [#1789][#1789]

### Bug Fixes

- `ShellCommand.commandString` no longer misses the script behind an option that bash, dash, zsh and ksh read differently, such as `zsh -oerrexit -c '…'`, `bash +c '…'` or `ksh '…'`. It answers `None` for one, and `allCommands({ commandStrings: true })` lists the command in `unread`

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1789]: https://github.com/spencerbeggs/effected/pull/1789

## 0.5.0

### Breaking Changes

#### Span names carry the `effected.shell` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.shell.Module.operation`: `ShellSyntax.parseEffect` is now `effected.shell.ShellSyntax.parseEffect`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.shell.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.4.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.
- A word written as an assignment (`NAME=`, `NAME+=`, `NAME[…]=`) now marks a `~` after its first `=` or an unquoted `:` as a tilde part, as bash expands it in any command: `ShellWord.literal` returns `None` for `export X=~/a`, `make PREFIX=~/x` or `echo > Y=~/r`, where it returned the unexpanded text bash never passes.
- A reserved word after an assignment or redirection prefix is a command name, as in bash: `FOO=1 [[ a || git x ]]` names `[[` and `git`, and `[[`, `case`, `{` or `if` after a prefix opens nothing.
- A `~` at a word's start ends its prefix at `:`, so `~:x`, `~user:x`, `~+:x` and `~-:x` carry a tilde part and `literal` returns `None` for them.
- `ShellSegment` gains a required `function` field and `ShellScript` a required `functions` list, which breaks code that builds them with `make`.
- `<`, `>`, `(` and `)` inside `[[ … ]]` are words of the test, not redirections or groups, and a `case` pattern's `)` no longer changes `groupDepth`; a `case` head is one segment, and a `[[ … ]]` segment names no command (#1498).

### Features

- `ShellWord.literalWith(word, vars, options?)` substitutes known variables and returns the literal value, or `None` where bash would split, glob or expand; `{ context: "assignment" }` reads an assignment value, and `ShellAssignment.valueWith` reads one directly (#1522).
- `ShellScript.groups` and `ShellSegment.group` identify each `( … )` subshell; segments gain `role`, `inPipeline` and `background`; `ShellRedirection.mode` and `writes` classify a redirection; `ShellNestedScript.segment` names the segment holding a substitution (#1498).
- `ShellScript.functions` and `ShellSegment.function` mark function definitions, so a guard can tell a definition from an execution; `commands()` still reports commands in a body. A `coproc` segment, and the compound it runs, report `background: true` (#1540).
- `ShellCommand.commandString` returns the literal script of `bash -c`, `sh -c` or `eval` (#1498).
- `ShellDoubleQuotedPart.pieces` lists a double-quoted part's decoded text and its expansions in order.

### Bug Fixes

- A `[[` test with hundreds of thousands of words no longer overflows the call stack.

## 0.3.3

### Performance

- The nested scanner reuses its frame and substitution buffers between parses instead of allocating and doubling them on every scan. A long run of `$((`, `((` or `$(` now grows linearly across a megabyte. Before, V8's collections for the buffers' external memory made a 1 MiB to 4 MiB parse cost up to 8.9 times as much on Linux. A buffer that a later scan uses less than a quarter of is released, so one hostile parse does not pin its memory.

## 0.3.2

### Performance

- Parsing a long run of `$((` no longer keeps two objects per opener on the heap. The nested scanner now keeps the substitutions it records in a typed array, as it already did for its frame stack. A 4 MiB run of `$((` used to allocate about 64 bytes of heap per character and now allocates none. Its parse fell from about 148 ms to 96 ms of CPU, and parsed repeatedly it costs about 3.95x the CPU from one megabyte to four. A single timed parse across that span can still read higher, because it measures when the garbage collector ran. Parse results are unchanged.

## 0.3.1

### Performance

- `ShellSyntax.parse` keeps the nested scanner's frame stack in one typed array instead of seven JS arrays, so deeply nested input no longer feeds the garbage collector a live set that grows with every opener. A 2 MiB run of `((`, `(` or `$(` parses about 4× faster, and its cost now grows linearly with the input instead of super-linearly once the input passes 512 KiB

## 0.3.0

### Features

- `ShellCommand.assignmentBuiltin` reads `declare`, `typeset`, `local`, `export` and `readonly` as `ShellAssignmentBuiltin`: getopt-split options and operands, and where bash reads an array key as a string
- `ShellHeredoc.joined` gives a heredoc body as one string

### Bug Fixes

- A `<<-` heredoc strips leading tabs only after a line feed, as bash does
- The README's guard example read `-A` after quote removal, so a quoted or escaped `-A` ran a command substitution in an array key. It now reads the association through `associativeFrom` and refuses input above 256 KB

## 0.2.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.1

### Maintenance

- Republish with no code changes, to confirm the package's npm trusted-publishing connection [#1310][#1310]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1310]: https://github.com/spencerbeggs/effected/pull/1310

## 0.1.0

### Features

#### Joined text

- `ShellWord.joined` and `ShellAssignment.joined` give the text of a word or assignment with its parts joined.

#### Nested command walks

- `ShellScript.allCommands({ maxDepth })` returns a `ShellCommandWalk` that includes `ShellNestedScript` entries. A walk that stops early carries a typed `ShellTruncation` whose reason is depth or budget. The default `maxDepth` is 16, the record limit is 10,000, and the walk is iterative.

#### Evaluated commands

- `ShellCommand.evaluated` is a new required field on the command.

#### Initial release

- `@effected/shell` is a tolerant shell-syntax lexer and segmenter for guards and agent tooling. It answers one question about an untrusted command string: which simple commands would this run, and with which words? Nothing is expanded or executed, and the parse never fails. Input it cannot finish becomes an opaque part and a diagnostic.

```ts
import { ShellSyntax } from "@effected/shell";
import { Option } from "effect";

const script = ShellSyntax.parse('git add -A && sudo git commit -m "$(date)"');

for (const command of script.commands()) {
  console.log(Option.getOrNull(command.name), command.wrappers, command.args.map((word) => word.raw));
}
// git [] [ 'add', '-A' ]
// git [ 'sudo' ] [ 'commit', '-m', '"$(date)"' ]

console.log(script.substitutions().map((part) => part.body));
// [ 'date' ]
```

- `ShellSyntax.parse` splits a string into segments on its control operators, with leading assignments, redirections, comments and diagnostics. `ShellSyntax.parseEffect` is the same parse under a span

- Words record how they are quoted and mark every expansion, and a word's `literal` is `None` when the shell would change it, so `git {commit,}` cannot read as a plain word

- `ShellScript.commands()` resolves each segment's command name, unwrapping `sudo`, `env`, `command`, `exec`, `nohup` and `time`. Wrapper options resolve by unique prefix as `getopt_long` does, and the name is `None` when an unknown option, or an option value or assignment that the shell could split into more words (`sudo -u $u git`), stands between the wrapper and its command. A whole-segment `[[ … ]]` or `(( … ))` resolves to `[[` or `((`

- Diagnostics name what the parse cannot place: a quoted run inside `${…}`, arithmetic, a subscript or an array key that bash still expands (`QuotedSubstitutionInExpansion`, decoded ANSI-C text included), and a quoted closer POSIX-mode bash would act on (`QuotedCloserInExpansion`). Treat every diagnostic as a refusal

- `ShellScript.substitutions()` lists the command and process substitutions at one level, so a guard can recurse with `ShellSyntax.parse(part.body)`. Bound that recursion yourself

- Heredoc bodies are skipped by the segmenter, so text inside one is never read as commands

- Where the grammar has limits it over-reports rather than hiding a command. It has no `[[ ]]` grammar, for example, so an `&&` inside one splits the segment. [#1250][#1250]

### Bug Fixes

- `NAME=(…)` after the eight assignment builtins is one array argument
- `x=(a)#; cmd` no longer hides `cmd`

### Documentation

- The README guard now refuses quoted or expanded array values that those builtins re-read, `-i` and `-n` on `declare`, `typeset`, `local`, `export` and `readonly`, and truncated walks. [#1295][#1295]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

[#1295]: https://github.com/spencerbeggs/effected/pull/1295
