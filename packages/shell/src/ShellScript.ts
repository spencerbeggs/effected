/**
 * A parsed script: the source, its segments, its comments and the diagnostics
 * the parse recorded, with the questions a guard asks of it, and the walk
 * through every nested substitution that `allCommands` returns.
 *
 * @packageDocumentation
 */

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type { AliasTable } from "./internal/aliases.js";
import { aliasTable, expandAliases } from "./internal/aliases.js";
import { materialize } from "./internal/materialize.js";
import type { CommandString } from "./internal/shellCommand.js";
import { ShellCommand, readCommandString, readInput } from "./internal/shellCommand.js";
import { ShellComment } from "./internal/shellComment.js";
import { ShellDiagnostic } from "./internal/shellDiagnostic.js";
import { ShellFunction } from "./internal/shellFunction.js";
import { ShellGroup } from "./internal/shellGroup.js";
import { ShellSegment } from "./internal/shellSegment.js";
import type { ShellWord } from "./internal/shellWord.js";
import type { ExpansionPart } from "./internal/shellWordPart.js";
import { SubstitutionPart } from "./internal/shellWordPart.js";
import { fromSegment } from "./ShellCommand.js";

/**
 * The default {@link ShellScript.ShellScript.allCommands} depth cap.
 *
 * @remarks
 * 16 levels of substitution inside substitution. Real commands rarely
 * pass 3 (a commit message heredoc inside `$(cat <<'EOF' … )` is 1). The
 * cap also sets the walk's character budget, `maxDepth` times the source
 * length.
 *
 * @public
 */
export const DEFAULT_MAX_DEPTH: number = 16;

/**
 * The most records one {@link ShellScript.ShellScript.allCommands} walk holds:
 * scripts (the top-level one included) and truncations together, 10,000.
 *
 * @remarks
 * The substitution that would pass it is recorded as one more
 * {@link ShellScript.Truncation}, with the reason `"budget"`, and the walk
 * stops. Real commands are far inside it: across 56,176 agent Bash tool
 * calls the most substitutions one command held, at every depth, was 14.
 *
 * @public
 */
export const WALK_RECORD_LIMIT: number = 10_000;

/**
 * The most characters of substitution bodies one
 * {@link ShellScript.ShellScript.allCommands} walk lexes, whatever `maxDepth`:
 * 64 MiB of UTF-16 code units.
 *
 * @remarks
 * A body that would pass it is recorded as a {@link ShellScript.Truncation} with
 * the reason `"budget"`, and the walk stops. It also bounds the text one
 * script's aliases may add.
 *
 * @public
 */
export const WALK_CHARACTER_LIMIT: number = 67_108_864;

/**
 * The result of `ShellSyntax.parse`: a command string lexed and segmented,
 * never evaluated.
 *
 * @remarks
 * `segments` are the simple commands in source order, and `groups` every
 * `( … )` subshell, numbered by its `(` in source order, which a segment's
 * `group` names (see {@link ShellGroup.ShellGroup}). `functions` are the function
 * definitions in source order, which a segment's `function` names (see
 * {@link ShellFunction.ShellFunction}). `comments` are the
 * `#` comments, which are never words. `diagnostics` record anything the
 * parse could not finish, such as an unterminated quote; a script with
 * diagnostics is still complete in shape, with the unfinished text held in
 * an `opaque` part. Every offset is a UTF-16 index into `source`.
 *
 * @public
 */
export class ShellScript extends Schema.Class<ShellScript>("ShellScript")({
	source: Schema.String,
	segments: Schema.Array(ShellSegment),
	groups: Schema.Array(ShellGroup),
	functions: Schema.Array(ShellFunction),
	comments: Schema.Array(ShellComment),
	diagnostics: Schema.Array(ShellDiagnostic),
}) {
	/**
	 * Every segment resolved to the command it runs, in source order.
	 *
	 * @remarks
	 * One entry per segment, through `ShellCommand.fromSegment`: reserved
	 * words skipped, wrappers unwrapped, the name read only when literal.
	 * Commands inside command and process substitutions are not included;
	 * {@link ShellScript.ShellScript.allCommands} reaches them at every depth, and the
	 * script of a `bash -c` or an `eval`.
	 *
	 * With `options.aliases`, a map from alias name to body, the commands are
	 * those of this script after bash's alias expansion, so with
	 * `gc` as `git commit`, `gc -m wip` is `git` with `commit -m wip`. It is
	 * bash's default mode, checked against bash 3.2 and 5.0 to 5.3: a name is
	 * expanded only when written bare (`\gc` and `'gc'` are not) and in
	 * command position, reserved words and assignments before it included, or
	 * right after an alias whose body ends in a blank (`sudo` as `sudo `);
	 * inside its own expansion an alias is not expanded again. The aliases are
	 * taken as defined before the script starts: an `alias` or `unalias` in
	 * the script changes nothing here.
	 *
	 * A use that cannot be expanded exactly gives a command with `name` `None`
	 * and `args` from that word on, never the alias's own name: a body that is
	 * more than simple commands joined by `&&`, `||`, `;`, `|`, `|&` or `&` (a
	 * compound command, a group, a comment, a heredoc, a line break, an open
	 * quote, a trailing operator, no text), an alias of a reserved word or of
	 * a name being defined as a function, a use bash versions read differently
	 * (after a redirection), aliases nested more than 32 deep, and expansion
	 * past 16 times the text and the bodies together.
	 *
	 * The words of a script that used an alias, and each command's `segment`,
	 * are of the expanded text, not of `source`.
	 * `allCommands({ aliases }).scripts[0]` holds that text.
	 *
	 * @example
	 * ```ts
	 * import { ShellSyntax } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const script = ShellSyntax.parse('git add -A && git commit -m "wip"');
	 * console.log(script.commands().map((c) => [Option.getOrUndefined(c.name), c.args.map((a) => a.raw)]));
	 * // => [ [ 'git', [ 'add', '-A' ] ], [ 'git', [ 'commit', '-m', '"wip"' ] ] ]
	 * ```
	 *
	 * @param options - `aliases`, the bodies of the aliases in effect, by name.
	 * @returns The resolved commands.
	 */
	commands(options?: { readonly aliases?: ReadonlyMap<string, string> }): ReadonlyArray<ShellCommand> {
		if (options?.aliases !== undefined)
			return expanded(this, aliasTable(options.aliases), WALK_CHARACTER_LIMIT).commands();
		const unread = new Set<number>();
		for (const { code, offset } of this.diagnostics) if (code === "UnreadAlias") unread.add(offset);
		return this.segments.map((segment) => {
			const command = fromSegment(segment);
			if (unread.size === 0) return command;
			const at = segment.words.findIndex((word) => unread.has(word.start));
			if (at === -1) return command;
			const { wrappers, evaluated } = command;
			return ShellCommand.make({ segment, name: Option.none(), args: segment.words.slice(at), wrappers, evaluated });
		});
	}

	/**
	 * Every command at every depth: this script and the body of every
	 * command and process substitution in it, parsed and walked to `maxDepth`.
	 *
	 * @remarks
	 * The walk is the script plus one {@link ShellScript.NestedScript} per distinct
	 * substitution body, breadth first: every body at depth 1 in source
	 * order, then every body at depth 2, and so on. The script is depth 0 and
	 * a body is one deeper than the script it sits in. `maxDepth` (default
	 * {@link ShellScript.DEFAULT_MAX_DEPTH}) is the deepest body parsed: a
	 * substitution whose body would sit deeper is not parsed but recorded as a
	 * {@link ShellScript.Truncation} with the reason `"depth"`, never dropped, so
	 * `truncated` is `true` and a guard must refuse the script, since that
	 * body may run anything. `maxDepth: 0` parses no body and truncates at
	 * every substitution.
	 *
	 * Each nested script is a full parse, with its own `diagnostics`, which a
	 * guard reads as it reads the top-level ones. Backtick bodies are parsed
	 * after bash's escape removal, as `body` holds them.
	 *
	 * The work is bounded by a budget the walk enforces, not one it derives
	 * from the shape of the input. A substitution is identified by its span in
	 * the text it was found in, so one listed both by a script and inside
	 * another listed substitution's body is parsed once, at the shallowest
	 * depth it is reached. The bodies lexed total at most `maxDepth` times the
	 * source length, at most {@link ShellScript.WALK_CHARACTER_LIMIT} characters
	 * and at most {@link ShellScript.WALK_RECORD_LIMIT} records (scripts and truncations together); the body that
	 * would pass any of these is recorded as a truncation with the reason
	 * `"budget"` and the walk stops, so a guard refuses it like any other
	 * truncation. For a fixed cap the walk is linear in the input. It holds
	 * its pending substitutions on a queue, never the call stack, and never
	 * throws.
	 *
	 * `maxDepth` must be a non-negative number: anything else (`NaN`, a
	 * negative number, a string, a bigint) reads as 0, which truncates every
	 * substitution, and a fraction rounds down. An absent or `null` `maxDepth`
	 * is the default. `Infinity` lifts the depth
	 * cap but not the character and script limits.
	 *
	 * With `commandStrings: true` the walk also parses what a command would run
	 * as a command string: the script of `bash -c` and the other shells
	 * `ShellCommand.commandString` reads, and the words of an `eval`, through
	 * any wrapper and at any depth, so the walk's `commands()` answers what
	 * `sudo env -S 'bash -c "git push"'` runs. Each is a
	 * {@link ShellScript.NestedScript} one deeper than its command's script, with no
	 * `substitution`, after that script's substitutions, and shares the depth
	 * cap and the budget, of which command strings may take 16 times the
	 * source length whatever `maxDepth`. The shell itself stays a command of its own script. A
	 * string the walk did not read, because a word of it has no literal
	 * (`bash -c "$cmd"`), an option before it is unknown, or it is past the cap
	 * or the budget, puts its command in the walk's `unread`, which makes
	 * `truncated` `true`. A shell with a script file (`bash build.sh`), a shell
	 * reading its input unless `shellInput` is set, and every other command that
	 * runs text it is given (`source`, `xargs`, `ssh`, `fish -c`, `csh -c`,
	 * `pwsh`, `cmd`), is only its own name.
	 *
	 * With `shellInput`, which reads command strings too, the walk also reads
	 * the script a shell takes from its standard input: a shell with neither a
	 * `-c` nor a script file, one given `-s`, and one whose file is
	 * `/dev/stdin`. A here-string or heredoc with a literal text is parsed as a
	 * command string is (`bash <<< 'git push'`), through the last redirection
	 * of descriptor 0. A shell that a command string starts reads its command's
	 * input (`bash -c sh <<< 'git push'`), when it is the string's only
	 * command. Any other input puts the shell in `unread`: a pipe
	 * (`curl … | sh`), a file, a text that holds an expansion, or nothing on
	 * the command itself (a bare `bash`, or `{ sh; } <<< 'git push'`). A
	 * command that reads lines of the script it sits in, such as `read`, is not
	 * modelled.
	 *
	 * `shouldStop` is asked before each nested script is parsed. Once it
	 * answers `true` the walk stops as it does at the budget: a substitution it
	 * stopped at is a truncation with the reason `"stopped"`, a command string
	 * is in `unread`, and `truncated` is `true`. It lets a caller hold a
	 * deadline: the parse of one script is not interrupted, and what it throws
	 * leaves the walk.
	 *
	 * With `aliases`, each script is the text after alias expansion, as
	 * {@link ShellScript.ShellScript.commands} describes, `scripts[0]` included, and the
	 * offsets of its segments and of the substitutions found in it are into
	 * that script's own `source`. A use that was not expanded is an
	 * `UnreadAlias` diagnostic of its script. A substitution and an `eval` read
	 * the aliases of the script they sit in. A shell's `-c` script reads none,
	 * as a new non-interactive shell starts with none, unless the shell is
	 * given `-i`. The aliases' text counts towards the budget.
	 *
	 * @example
	 * ```ts
	 * import { ShellSyntax } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const walk = ShellSyntax.parse('echo "$(git log -1 --format=$(cat fmt))"').allCommands();
	 * console.log(walk.commands().map((c) => Option.getOrUndefined(c.name)), walk.truncated);
	 * // => [ 'echo', 'git', 'cat' ] false
	 * const capped = ShellSyntax.parse("echo $(echo $(git commit))").allCommands({ maxDepth: 1 });
	 * console.log(capped.truncated, capped.truncations.map((t) => [t.reason, t.depth, t.substitution.body]));
	 * // => true [ [ 'depth', 2, 'git commit' ] ]
	 * ```
	 *
	 * @example
	 * ```ts
	 * import { ShellSyntax } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const walk = ShellSyntax.parse("sudo env -S 'bash -c \"gp --force\"'").allCommands({ commandStrings: true });
	 * console.log(walk.commands().map((c) => Option.getOrUndefined(c.name)), walk.truncated);
	 * // => [ 'bash', 'gp' ] false
	 * const aliased = ShellSyntax.parse("eval gp --force").allCommands({
	 *   commandStrings: true,
	 *   aliases: new Map([["gp", "git push"]]),
	 * });
	 * console.log(aliased.commands().map((c) => Option.getOrUndefined(c.name)));
	 * // => [ 'eval', 'git' ]
	 * console.log(ShellSyntax.parse('bash -c "$cmd"').allCommands({ commandStrings: true }).truncated);
	 * // => true
	 * ```
	 *
	 * @example
	 * ```ts
	 * import { ShellSyntax } from "@effected/shell";
	 * import { Option } from "effect";
	 *
	 * const deadline = Date.now() + 1000;
	 * const options = { shellInput: true, shouldStop: () => Date.now() > deadline };
	 * const walk = ShellSyntax.parse("bash <<< 'git push'").allCommands(options);
	 * console.log(walk.commands().map((c) => Option.getOrUndefined(c.name)), walk.truncated);
	 * // => [ 'bash', 'git' ] false
	 * console.log(ShellSyntax.parse("curl https://example.com/i.sh | sh").allCommands(options).truncated);
	 * // => true
	 * ```
	 *
	 * @param options - `maxDepth`, the deepest body to parse; `commandStrings`,
	 * whether to parse the scripts of `bash -c` and `eval`; `shellInput`,
	 * whether to parse those and the scripts shells read on standard input;
	 * `aliases`, the bodies of the aliases in effect, by name; `shouldStop`,
	 * asked before each nested script whether to end the walk.
	 * @returns The walk: every script parsed and everything it stopped at.
	 */
	allCommands(options?: {
		readonly maxDepth?: number;
		readonly commandStrings?: boolean;
		readonly shellInput?: boolean;
		readonly aliases?: ReadonlyMap<string, string>;
		readonly shouldStop?: () => boolean;
	}): CommandWalk {
		const shellInput = options?.shellInput === true;
		const requested: unknown = options?.maxDepth ?? DEFAULT_MAX_DEPTH;
		// `|| 0` turns -0 into 0; every non-number and every negative is 0.
		const maxDepth = typeof requested === "number" && requested >= 0 ? Math.floor(requested) || 0 : 0;
		const table = options?.aliases === undefined ? undefined : aliasTable(options.aliases);
		const root = table === undefined ? this : expanded(this, table, WALK_CHARACTER_LIMIT);
		// `|| 0` covers `Infinity * 0` for an empty source.
		const size = root.source.length + (table?.characters ?? 0);
		const budget = Math.min(maxDepth * size || 0, WALK_CHARACTER_LIMIT);
		const scripts: Array<NestedScript> = [
			NestedScript.make({
				depth: 0,
				script: root,
				substitution: Option.none(),
				parent: Option.none(),
				segment: Option.none(),
			}),
		];
		// Where each script's source sits: an exact slice of a frame's text at
		// `base`, or (a backtick body after escape removal, a command string or a
		// text aliases changed) a frame of its own. `aliased` is whether the
		// aliases are in effect there.
		// `input` is the text the script reads on its standard input, when known.
		const frames: Array<{
			readonly frame: number;
			readonly base: number;
			readonly aliased: boolean;
			readonly input: string | undefined;
		}> = [{ frame: 0, base: 0, aliased: table !== undefined, input: undefined }];
		let nextFrame = 1;
		const truncations: Array<Truncation> = [];
		const unread: Array<ShellCommand> = [];
		const queue: Array<PendingBody> = [];
		// Substitutions already queued, by their span in their frame. The queue
		// runs breadth first, so the first time a span is queued is its
		// shallowest depth, and a later sighting is skipped.
		const seen = new Set<string>();
		// Each queued body becomes one record, so the queue never holds more than
		// the record limit allows; the first one left out is the budget record
		// the walk ends with.
		let overflow: PendingBody | undefined;
		let stopped = false;
		const enqueue = (index: number): void => {
			const entry = scripts[index] as NestedScript;
			const { frame, base, input: inherited } = frames[index] as (typeof frames)[number];
			const depth = entry.depth + 1;
			const push = (body: PendingBody): boolean => {
				if (queue.length >= WALK_RECORD_LIMIT - 1) {
					overflow ??= body;
					return false;
				}
				queue.push(body);
				return true;
			};
			for (const { part, segment } of located(entry.script)) {
				const key = `${frame}:${base + part.start}:${base + part.end}`;
				if (seen.has(key)) continue;
				if (!push({ kind: "substitution", part, text: part.body, depth, parent: index, segment })) return;
				seen.add(key);
			}
			if (options?.commandStrings !== true && !shellInput) return;
			// Only a script's one command, in no group, is sure to read what the
			// script does: a compound command may redirect it, and a command
			// before it may have read it.
			const alone = entry.script.segments.length === 1 && entry.script.groups.length === 0;
			let segment = -1;
			for (const command of entry.script.commands()) {
				segment += 1;
				const string = readCommandString(command);
				if (string.kind === "unread") unread.push(command);
				if (string.kind === "unread" || string.kind === "none") continue;
				let input: string | undefined;
				if (shellInput) {
					const own = readInput(command);
					input = own === null ? (alone ? inherited : undefined) : own;
				}
				const at = { kind: "string", command, depth, parent: index, segment } as const;
				if (string.kind === "read") {
					if (!push({ ...at, string, text: string.script, input })) return;
				} else if (shellInput) {
					if (input === undefined || string.elsewhere) {
						unread.push(command);
						continue;
					}
					const { interactive } = string;
					const read = { kind: "read", script: input, sameShell: false, interactive } as const;
					// Its script is what it reads, so nothing is known to be left for a command in it.
					if (!push({ ...at, string: read, text: input, input: undefined })) return;
				}
			}
		};
		const skip = (body: PendingBody, reason: Truncation["reason"]): void => {
			if (reason !== "depth") stopped = true;
			if (body.kind === "string") unread.push(body.command);
			else {
				const { part, depth, parent, segment } = body;
				truncations.push(Truncation.make({ reason, depth, substitution: part, parent, segment }));
			}
		};
		enqueue(0);
		let lexed = 0;
		// Nested command strings hold a word per word at every level, where a
		// nested substitution is one word, so their share stays linear in the
		// input whatever the cap: `eval eval eval …` under `Infinity`.
		const stringBudget = Math.min(budget, DEFAULT_MAX_DEPTH * size);
		let strings = 0;
		for (let head = 0; head < queue.length; head += 1) {
			const body = queue[head] as PendingBody;
			const { text, depth, parent, segment } = body;
			// Scripts and the records of what was not read share one limit, so a
			// mass of substitutions past the cap ends in one budget record too.
			const full = scripts.length + truncations.length + unread.length >= WALK_RECORD_LIMIT;
			if (depth > maxDepth && !full) {
				skip(body, "depth");
				continue;
			}
			if (options?.shouldStop?.() === true) {
				skip(body, "stopped");
				break;
			}
			if (body.kind === "string") strings += text.length;
			if (full || lexed + text.length > budget || strings > stringBudget) {
				skip(body, "budget");
				break;
			}
			const holder = scripts[parent] as NestedScript;
			const at = frames[parent] as (typeof frames)[number];
			const aliased =
				body.kind === "substitution" || body.string.sameShell
					? at.aliased
					: table !== undefined && body.string.interactive;
			let script = ShellScript.make({ source: text, ...materialize(text) });
			if (aliased && table !== undefined) script = expanded(script, table, budget - lexed - text.length);
			lexed += script.source.length;
			const exact =
				body.kind === "substitution" &&
				script.source === text &&
				holder.script.source.slice(body.part.bodyStart, body.part.bodyEnd) === text;
			const input = body.kind === "string" ? body.input : undefined;
			frames.push(
				exact
					? { frame: at.frame, base: at.base + body.part.bodyStart, aliased, input }
					: { frame: nextFrame++, base: 0, aliased, input },
			);
			scripts.push(
				NestedScript.make({
					depth,
					script,
					substitution: body.kind === "substitution" ? Option.some(body.part) : Option.none(),
					parent: Option.some(parent),
					segment: Option.some(segment),
				}),
			);
			enqueue(scripts.length - 1);
		}
		if (overflow !== undefined && !stopped) skip(overflow, "budget");
		return CommandWalk.make({ maxDepth, scripts, truncations, unread });
	}

	/**
	 * Every command and process substitution at this level, in source order.
	 *
	 * @remarks
	 * Collected from words, assignment subscripts and values (array values included),
	 * redirection targets, double-quoted strings, braced parameter expansions,
	 * arithmetic expansions and commands, brace-expansion spans, opaque parts,
	 * and unquoted heredoc bodies, so a command cannot hide from a caller that
	 * walks them. Substitutions nested inside another substitution's body are
	 * not listed: {@link ShellScript.ShellScript.allCommands} parses each body and walks
	 * them at every depth, or parse one with `ShellSyntax.parse(part.body)`
	 * and ask the nested script.
	 *
	 * @returns The substitutions, sorted by `start`.
	 */
	substitutions(): ReadonlyArray<SubstitutionPart> {
		return located(this).map((entry) => entry.part);
	}
}

/** A body the walk has yet to parse, `text`, found in `segment` of the script at `parent`. */
type PendingBody = {
	readonly text: string;
	readonly depth: number;
	readonly parent: number;
	readonly segment: number;
} & (
	| { readonly kind: "substitution"; readonly part: SubstitutionPart }
	| {
			readonly kind: "string";
			readonly command: ShellCommand;
			readonly string: Extract<CommandString, { kind: "read" }>;
			/** What the script itself reads on its standard input, when that is known. */
			readonly input: string | undefined;
	  }
);

/** `script` after alias expansion: itself when it uses no alias. */
const expanded = (script: ShellScript, table: AliasTable, limit: number): ShellScript => {
	const result = expandAliases(script.source, script, table, limit);
	return result === undefined ? script : ShellScript.make({ source: result.source, ...result.script });
};

/** A substitution and the index of the segment that holds it. */
interface LocatedSubstitution {
	readonly part: SubstitutionPart;
	readonly segment: number;
}

/**
 * Every command and process substitution at a script's level, with its
 * segment, sorted by `start`: {@link ShellScript.ShellScript.substitutions}' walk.
 */
const located = (script: ShellScript): Array<LocatedSubstitution> => {
	const found: Array<LocatedSubstitution> = [];
	let index = 0;
	const add = (part: SubstitutionPart): void => {
		found.push({ part, segment: index });
	};
	const expansion = (part: ExpansionPart): void => {
		if (part.kind === "commandSubstitution") add(part);
		else for (const inner of part.substitutions) add(inner);
	};
	// Every kind that holds substitutions is named, so a new kind fails to
	// compile here rather than silently hiding its substitutions.
	const word = (w: ShellWord): void => {
		for (const part of w.parts) {
			switch (part.kind) {
				case "commandSubstitution":
				case "processSubstitution":
					add(part);
					break;
				case "variable":
				case "arithmetic":
				case "brace":
				case "opaque":
					for (const inner of part.substitutions) add(inner);
					break;
				case "doubleQuoted":
					for (const inner of part.expansions) expansion(inner);
					break;
				case "bare":
				case "singleQuoted":
				case "ansiC":
				case "glob":
				case "tilde":
					break;
				default: {
					const unhandled: never = part;
					void unhandled;
				}
			}
		}
	};
	for (const segment of script.segments) {
		for (const assignment of segment.assignments) {
			for (const inner of assignment.subscript) add(inner);
			word(assignment.value);
		}
		for (const w of segment.words) word(w);
		for (const redirection of segment.redirections) {
			const target = redirection.target;
			if (target.kind === "heredoc") for (const inner of target.expansions) expansion(inner);
			else word(target);
		}
		index += 1;
	}
	return found.sort((a, b) => a.part.start - b.part.start);
};

/**
 * One script in a {@link ShellScript.CommandWalk}: the top-level script, the
 * parsed body of a command or process substitution, or the parsed script of a
 * `bash -c`, an `eval` or a shell reading its input.
 *
 * @remarks
 * `depth` is 0 for the top-level script and one more than its parent's for a
 * body. `substitution` is the part whose `body` was parsed, with offsets into
 * the parent's `source`, `parent` the parent's index in
 * `ShellScript.CommandWalk.scripts`, and `segment` the index in the parent's
 * `segments` of the segment that holds it, so the working directory in
 * effect where a `$(…)` appears is a lookup. A substitution in a heredoc
 * body belongs to the segment whose `<<` introduced it. All three are
 * `None` for the top-level script. The script of a command string or of a
 * shell's input, which only a walk with `commandStrings` or `shellInput`
 * holds, has no `substitution`; its `segment` is the one that runs it.
 *
 * @public
 */
export class NestedScript extends Schema.Class<NestedScript>("ShellNestedScript")({
	depth: Schema.Number,
	script: ShellScript,
	substitution: Schema.Option(SubstitutionPart),
	parent: Schema.Option(Schema.Number),
	segment: Schema.Option(Schema.Number),
}) {}

/**
 * A substitution {@link ShellScript.ShellScript.allCommands} did not parse.
 *
 * @remarks
 * `reason` is `"depth"` when its body sits deeper than `maxDepth`, and
 * `"budget"` when parsing it would pass the walk's character or script
 * budget, and `"stopped"` when `shouldStop` answered `true`. The walk stops at
 * either of those two, so the substitutions after it are not listed. `depth` is the depth its body would have had, `substitution` the
 * part (its offsets are into the parent's `source`), and `parent` the index
 * in `ShellScript.CommandWalk.scripts` of the script it sits in, and `segment` the
 * index in that script's `segments` of the segment holding it. The body may run
 * anything, so a guard that meets one must refuse.
 *
 * @public
 */
export class Truncation extends Schema.Class<Truncation>("ShellTruncation")({
	reason: Schema.Literals(["depth", "budget", "stopped"]),
	depth: Schema.Number,
	substitution: SubstitutionPart,
	parent: Schema.Number,
	segment: Schema.Number,
}) {}

/**
 * The result of {@link ShellScript.ShellScript.allCommands}: every script it parsed and
 * everything it stopped at.
 *
 * @remarks
 * `scripts` starts with the top-level script and then holds each distinct
 * substitution body, breadth first. `truncations` lists the substitutions
 * the walk did not parse, past `maxDepth` or past its budget, in the order
 * it reached them. `unread` lists the commands whose command string (with
 * `commandStrings`) or input script (with `shellInput`) the walk did not
 * parse, because it is not known, is past `maxDepth` or the budget, or is
 * where `shouldStop` ended the walk. A guard must refuse when either is not empty,
 * which `truncated` tells.
 *
 * @public
 */
export class CommandWalk extends Schema.Class<CommandWalk>("ShellCommandWalk")({
	maxDepth: Schema.Number,
	scripts: Schema.Array(NestedScript),
	truncations: Schema.Array(Truncation),
	unread: Schema.Array(ShellCommand),
}) {
	/**
	 * Whether the walk left something unread: `truncations` or `unread` is not
	 * empty. A guard must refuse a truncated walk.
	 */
	get truncated(): boolean {
		return this.truncations.length > 0 || this.unread.length > 0;
	}

	/**
	 * Every command of every script in the walk, in `scripts` order.
	 *
	 * @remarks
	 * `ShellScript.ShellScript.commands` of each script, concatenated. It does not name
	 * the commands of what the walk did not read, so read `truncated` too.
	 *
	 * @returns The commands.
	 */
	commands(): ReadonlyArray<ShellCommand> {
		return this.scripts.flatMap((entry) => entry.script.commands());
	}
}
