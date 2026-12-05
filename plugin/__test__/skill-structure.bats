#!/usr/bin/env bats
# skill-structure.bats — pins the router shape of the plugin's skills.
#
# A router names every page under its references/ with a condition for reading it, so no page is reachable by a
# chain of links alone. A small router names them in its own table. A router past about thirty pages names its topic
# pages and ships a generated references/index.md with one line per page, built from the "Load when" text that names
# each page. pluginfinity build checks pluginfinity:// links and tokens, not relative Markdown links or anchors, so
# this suite checks those too.

PLUGIN_ROOT="$(cd "$(dirname "$BATS_TEST_FILENAME")/.." && pwd)"
INDEX="$PLUGIN_ROOT/scripts/generate-reference-index.mjs"
LINKS="$PLUGIN_ROOT/scripts/check-skill-links.mjs"

# Routers that ship a generated index, and routers small enough to name every page in SKILL.md.
INDEXED_ROUTERS="actions effect"
SMALL_ROUTERS="effected-tool effect-cli-and-mcp effect-testing telemetry"

setup() {
	export NODE_OPTIONS=
}

@test "every relative link and anchor in the skills and agents resolves" {
	run node "$LINKS"
	echo "$output"
	[ "$status" -eq 0 ]
}

@test "positive control: the link checker reports a broken link and a broken anchor" {
	local fx="$BATS_TEST_TMPDIR/plugin"
	mkdir -p "$fx/skills/s/references" "$fx/agents"
	printf '# S\n\n## Real heading\n\n[ok](references/a.md) [gone](references/b.md) [bad](#no-such-heading) [good](#real-heading)\n' >"$fx/skills/s/SKILL.md"
	printf '# A\n' >"$fx/skills/s/references/a.md"
	run node "$LINKS" --root "$fx"
	[ "$status" -eq 1 ]
	grep -qF "references/b.md" <<<"$output"
	grep -qF "#no-such-heading" <<<"$output"
	! grep -qF "#real-heading" <<<"$output"
}

@test "each indexed router's references/index.md is what the generator writes" {
	local skill
	for skill in $INDEXED_ROUTERS; do
		run node "$INDEX" "$skill" --check
		echo "$output"
		[ "$status" -eq 0 ]
	done
}

@test "each small router names every page in its own SKILL.md" {
	local skill
	for skill in $SMALL_ROUTERS; do
		run node "$INDEX" "$skill" --router-only --unnamed
		[ "$status" -eq 0 ] || {
			echo "$skill: pages its SKILL.md does not name: $output" >&2
			return 1
		}
	done
}

@test "positive control: the generator refuses a page nothing names, and a stale index" {
	local fx="$BATS_TEST_TMPDIR/skills"
	mkdir -p "$fx/r/references/topic"
	printf -- '---\nname: r\ndescription: x\n---\n\n# R\n\n| Page | Load when |\n| :-- | :-- |\n| [topic.md](references/topic.md) | doing the topic |\n' >"$fx/r/SKILL.md"
	printf '# Topic\n\n- [deep.md](topic/deep.md) — deep. Load when: going deep.\n' >"$fx/r/references/topic.md"
	printf '# Deep\n' >"$fx/r/references/topic/deep.md"
	printf '# Orphan\n' >"$fx/r/references/orphan.md"
	run node "$INDEX" r --skills "$fx" --unnamed
	[ "$status" -eq 1 ]
	[ "$output" = "references/orphan.md" ]
	rm "$fx/r/references/orphan.md"
	run node "$INDEX" r --skills "$fx"
	[ "$status" -eq 0 ]
	grep -qF "[topic/deep.md](topic/deep.md) — Deep. Load when: going deep." "$fx/r/references/index.md"
	run node "$INDEX" r --skills "$fx" --router-only --unnamed
	[ "$status" -eq 1 ]
	[ "$output" = "references/topic/deep.md" ]
	printf '# Topic\n\n- [deep.md](topic/deep.md) — deep. Load when: going deeper.\n' >"$fx/r/references/topic.md"
	run node "$INDEX" r --skills "$fx" --check
	[ "$status" -eq 1 ]
}

@test "effected-packages names every page that is not a package reference in its SKILL.md" {
	# Its package references are pinned row by row in effected-packages-index.bats
	# and its constructs/ and spans/ tables are generated; every other page needs a row here.
	run node "$INDEX" effected-packages --router-only --unnamed
	local unnamed
	unnamed="$(grep -vE '^references/[a-z0-9-]+\.md$' <<<"$output" || true)"
	[ -z "$unnamed" ] || {
		echo "effected-packages: pages its SKILL.md does not name: $unnamed" >&2
		return 1
	}
	# Never vacuous: the subdirectory pages exist.
	[ -f "$PLUGIN_ROOT/skills/effected-packages/references/commands/running-commands.md" ]
}

@test "no {{skill_dir}} token survives in a references/ page" {
	# The token is only known to expand in a skill's SKILL.md body. A page that
	# needs a command links to the one in its router instead.
	local hits
	hits="$(grep -rlF '{{skill_dir' "$PLUGIN_ROOT"/skills/*/references 2>/dev/null || true)"
	[ -z "$hits" ] || {
		echo "pages carrying a skill_dir token:" >&2
		echo "$hits" >&2
		return 1
	}
	# Never vacuous: the routers do carry the token.
	grep -qF '{{skill_dir' "$PLUGIN_ROOT/skills/effect/SKILL.md"
}
