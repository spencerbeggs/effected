#!/usr/bin/env bats
# agent-skill-registration.bats — pins WHERE each skill is registered in an
# agent's YAML frontmatter, not merely that the name appears somewhere in it.
#
# This exists because a presence check cannot catch a key in the wrong array.
# The sibling roster test asserts the SessionStart briefing mentions every
# skill; a skill listed under `tools:` instead of `skills:` would satisfy that
# test while never being preloaded by the agent. `grep -q effect-testing` is
# true in both worlds. The assertion has to discriminate the KEY, so these
# tests extract the `skills:` block specifically and search only inside it.

PLUGIN_ROOT="$(cd "$(dirname "$BATS_TEST_FILENAME")/.." && pwd)"
AGENTS="$PLUGIN_ROOT/agents"

# _skills_block agent_file — prints the list items under the top-level
# `skills:` key, stopping at the next top-level key. Anything under `tools:`
# (or any other key) is excluded by construction.
_skills_block() {
	awk '
		/^skills:[[:space:]]*$/ { inblock = 1; next }
		/^[A-Za-z_-]+:/         { inblock = 0 }
		inblock && /^[[:space:]]*-[[:space:]]+/ {
			sub(/^[[:space:]]*-[[:space:]]+/, "")
			print
		}
	' "$1"
}

# _tools_block agent_file — same, for the `tools:` key.
_tools_block() {
	awk '
		/^tools:[[:space:]]*$/ { inblock = 1; next }
		/^[A-Za-z_-]+:/        { inblock = 0 }
		inblock && /^[[:space:]]*-[[:space:]]+/ {
			sub(/^[[:space:]]*-[[:space:]]+/, "")
			print
		}
	' "$1"
}

@test "every agent declares a non-empty skills block" {
	for agent in effect-developer effect-reviewer action-engineer tsdoc-fixer; do
		run _skills_block "$AGENTS/$agent.md"
		[ "$status" -eq 0 ]
		[ -n "$output" ] || {
			echo "agent $agent has an empty or missing skills: block" >&2
			return 1
		}
	done
}

@test "both Effect agents send a front-end task to the effect-cli-and-mcp skill" {
	# The CLI, MCP and carrier pages sit behind one router that neither agent
	# preloads: the body must name it, so a CLI or MCP dispatch loads it first.
	for agent in effect-developer effect-reviewer; do
		grep -qF '`effect-cli-and-mcp` skill' "$AGENTS/$agent.md" || {
			echo "agent $agent never names the effect-cli-and-mcp skill" >&2
			return 1
		}
	done
}

@test "effect-testing is registered under skills, in both Effect agents" {
	# The developer is told to prefer writing the test first, and a consumer may
	# adopt with that agent alone; the testing skill's false-green catalogue has
	# to arrive preloaded, not one Skill call away.
	for agent in effect-developer effect-reviewer; do
		_skills_block "$AGENTS/$agent.md" | grep -qx -- "effect-testing" || {
			echo "agent $agent does not list effect-testing under skills:" >&2
			return 1
		}
	done
}

@test "action-engineer preloads the actions router and names its three starting pages" {
	# The whole actions territory sits behind one router, so the preload is the
	# router and the body names the pages most tasks start from.
	_skills_block "$AGENTS/action-engineer.md" | grep -qx -- "actions" || {
		echo "agent action-engineer does not list actions under skills:" >&2
		return 1
	}
	for page in capabilities.md designing.md structuring.md; do
		grep -qF "skill/actions/references/$page" "$AGENTS/action-engineer.md" || {
			echo "agent action-engineer does not send the reader to $page" >&2
			return 1
		}
	done
}

@test "bootstrapping-an-action is user-only and preloaded by no agent" {
	# A user-only skill cannot be preloaded on Claude Code, and the interview has
	# side effects, so it is the user's to start.
	grep -qx "disable-model-invocation: true" "$PLUGIN_ROOT/skills/bootstrapping-an-action/SKILL.md"
	for agent in effect-developer effect-reviewer action-engineer tsdoc-fixer; do
		! _skills_block "$AGENTS/$agent.md" | grep -qx -- "bootstrapping-an-action" || {
			echo "agent $agent preloads the user-only bootstrapping-an-action" >&2
			return 1
		}
	done
}

@test "tsdoc-fixer preloads the effected-tool router" {
	# The fixer's contract is "follow the pages exactly": the release-tag policy,
	# the _base and {@link} rules, and the issues.json read order live behind the
	# effected-tool router, which must arrive preloaded, not one Skill call away.
	_skills_block "$AGENTS/tsdoc-fixer.md" | grep -qx -- "effected-tool" || {
		echo "agent tsdoc-fixer does not list effected-tool under skills:" >&2
		return 1
	}
	for page in tsdoc.md api-extractor-bases.md building-a-package/reading-issues.md; do
		grep -qF "skill/effected-tool/references/$page" "$AGENTS/tsdoc-fixer.md" || {
			echo "agent tsdoc-fixer does not send the reader to $page" >&2
			return 1
		}
	done
}

@test "no skill name leaks into an agent's tools block" {
	# A skill in tools: is the exact bug this file exists to catch — it would
	# still satisfy any test that merely greps the file for the skill name.
	for agent in effect-developer effect-reviewer action-engineer tsdoc-fixer; do
		for skill in "$PLUGIN_ROOT"/skills/*/; do
			name="$(basename "$skill")"
			if _tools_block "$AGENTS/$agent.md" | grep -qx -- "$name"; then
				echo "agent $agent lists the SKILL '$name' under tools:" >&2
				return 1
			fi
		done
	done
}

@test "every skill an agent names actually exists on disk" {
	for agent in effect-developer effect-reviewer action-engineer tsdoc-fixer; do
		while IFS= read -r name; do
			[ -f "$PLUGIN_ROOT/skills/$name/SKILL.md" ] || {
				echo "agent $agent names skill '$name', which has no SKILL.md" >&2
				return 1
			}
		done < <(_skills_block "$AGENTS/$agent.md")
	done
}

@test "the agent roster is exactly the four specialists" {
	# The v3 migration framing is retired: effect-migrator was deleted along
	# with the construct-map skill. A re-added migrator agent, or a silently
	# dropped specialist, must fail here rather than reaching the marketplace.
	local found
	found="$(cd "$AGENTS" && ls -1 *.md | sed 's/\.md$//' | sort | tr '\n' ' ')"
	[ "$found" = "action-engineer effect-developer effect-reviewer tsdoc-fixer " ] || {
		echo "agent roster is '$found', expected the four specialists" >&2
		return 1
	}
}

@test "the three code-writing agents reach both maps and the source ladder" {
	# The maps are what stop a hand-rolled helper: core's module index, the
	# kit's package index with its construct index, and the evidence ladder.
	# The kit's index is preloaded by all three. Core's map and the ladder are
	# pages of the effect router: preloaded with it, or linked from the body.
	local agent page
	for agent in effect-developer effect-reviewer action-engineer; do
		_skills_block "$AGENTS/$agent.md" | grep -qx -- "effected-packages" || {
			echo "agent $agent does not list effected-packages under skills:" >&2
			return 1
		}
		_skills_block "$AGENTS/$agent.md" | grep -qx -- "effect" && continue
		for page in module-index.md source-lookup.md; do
			grep -qF "skill/effect/references/$page" "$AGENTS/$agent.md" || {
				echo "agent $agent neither preloads effect nor links its $page" >&2
				return 1
			}
		done
	done
}

@test "the three code-writing agents carry the lookup gate in their body" {
	# A preload is not an instruction: the body must say to grep the construct
	# index and name the construct, so the gate holds on Copilot too, where
	# nothing is preloaded.
	local agent
	for agent in effect-developer effect-reviewer action-engineer; do
		grep -qF "references/constructs/" "$AGENTS/$agent.md" || {
			echo "agent $agent never names the construct index" >&2
			return 1
		}
		grep -qF "Routing by task" "$AGENTS/$agent.md" || {
			echo "agent $agent never names core's routing table" >&2
			return 1
		}
	done
}

@test "every agent build, on both hosts, tells the agent to read its skills when they are missing" {
	# A preload happens only for a subagent: on Claude Code an agent started as a
	# session's main agent gets none. One unconditional line covers both hosts.
	local agent built
	for agent in effect-developer effect-reviewer action-engineer tsdoc-fixer; do
		for built in "$PLUGIN_ROOT/builds/copilot/com.github.copilot/agents/$agent.agent.md" \
			"$PLUGIN_ROOT/builds/claude/agents/$agent.md"; do
			grep -qE "If (your skills are|the \`[a-z-]+\` skill is) not loaded, read" "$built" || {
				echo "$built has no read-first instruction" >&2
				return 1
			}
		done
		! grep -qF "This host does not preload skills" "$PLUGIN_ROOT/agents/$agent.md" || {
			echo "$agent still claims a host preloads nothing" >&2
			return 1
		}
	done
}

@test "the three code-writing agents run a simplifier pass and report it" {
	# Simplifier passes catch defects green tests miss; the step, its stop
	# condition and its line in the report must all survive an edit.
	local agent
	for agent in effect-developer effect-reviewer action-engineer; do
		grep -qF "simplifier pass" "$AGENTS/$agent.md" || {
			echo "agent $agent has no simplifier pass" >&2
			return 1
		}
		grep -qF "after two rounds" "$AGENTS/$agent.md"
		# Prose wraps, so match on the file with its lines joined.
		tr '\n' ' ' <"$AGENTS/$agent.md" | tr -s ' ' | grep -qF "Never skip the pass because the tests are green" || {
			echo "agent $agent does not forbid skipping the pass on green" >&2
			return 1
		}
		grep -qF '"no change"' "$AGENTS/$agent.md" || {
			echo "agent $agent does not report the pass's outcome" >&2
			return 1
		}
	done
	tr '\n' ' ' <"$AGENTS/effect-reviewer.md" | tr -s ' ' | grep -qF "a simplification that changes behaviour is a defect finding"
}

@test "Claude builds name the simplify skill; Copilot builds carry the inline checklist" {
	local agent claude copilot
	for agent in effect-developer effect-reviewer action-engineer; do
		claude="$PLUGIN_ROOT/builds/claude/agents/$agent.md"
		copilot="$PLUGIN_ROOT/builds/copilot/com.github.copilot/agents/$agent.agent.md"
		grep -qF 'built-in `simplify` skill' "$claude" || {
			echo "claude $agent does not name the simplify skill" >&2
			return 1
		}
		! grep -qF 'built-in `simplify` skill' "$copilot" || {
			echo "copilot $agent names a skill the host does not have" >&2
			return 1
		}
		for item in "**Reuse**" "**Duplication and dead code**" "**Needless abstraction**" \
			"**A simpler v4 spelling**" "**Efficiency**"; do
			grep -qF -- "$item" "$copilot" || {
				echo "copilot $agent lacks checklist item $item" >&2
				return 1
			}
			! grep -qF -- "$item" "$claude" || {
				echo "claude $agent carries the copilot checklist item $item" >&2
				return 1
			}
		done
	done
}
