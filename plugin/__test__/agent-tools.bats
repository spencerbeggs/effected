#!/usr/bin/env bats
# agent-tools.bats — pins the tools each agent needs to coordinate and watch its
# own work. A subagent's `tools` list is an allowlist: a tool left off it is not
# there at all, and the agent learns that only when a call fails with "No such
# tool available". Monitor (to follow a long build or test run), TaskStop (to end
# it), and SendMessage with ListAgents (to report to and find the session that
# dispatched it) are each easy to drop and silently missed.

PLUGIN_ROOT="$(cd "$(dirname "$BATS_TEST_FILENAME")/.." && pwd)"
AGENTS="$PLUGIN_ROOT/agents"

# _tools_block agent_file — the list items under the top-level `tools:` key.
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

_require() {
	local agent="$1"
	shift
	local missing=""
	for tool in "$@"; do
		_tools_block "$AGENTS/$agent.md" | grep -qx -- "$tool" || missing="$missing $tool"
	done
	[ -z "$missing" ] || {
		echo "agent $agent does not list:$missing" >&2
		return 1
	}
}

@test "every agent can watch, stop and report on its own work" {
	for agent in effect-developer effect-reviewer action-engineer tsdoc-fixer; do
		_require "$agent" Bash Monitor TaskStop SendMessage ListAgents ToolSearch
	done
}

@test "the broad agents can edit, look up code and search the web" {
	for agent in effect-developer effect-reviewer action-engineer; do
		_require "$agent" Read Write Edit Glob Grep LSP Skill WebFetch WebSearch ReportFindings \
			TaskCreate TaskUpdate TaskList TaskGet
	done
}

@test "the broad agents reach the plugin's own effected server" {
	for agent in effect-developer effect-reviewer action-engineer; do
		_require "$agent" mcp__plugin_effected_effected__identity \
			mcp__plugin_effected_effected__package_build \
			mcp__plugin_effected_effected__action_build \
			mcp__plugin_effected_effected__schema_check \
			mcp__plugin_effected_effected__schema_validate
	done
}

@test "every effected server tool an agent names is one the server serves" {
	served="identity package_build action_build action_init schema_build schema_check schema_validate"
	for file in "$AGENTS"/*.md; do
		for tool in $(_tools_block "$file" | sed -n 's/^mcp__plugin_effected_effected__//p'); do
			case " $served " in
			*" $tool "*) ;;
			*)
				echo "$(basename "$file") names mcp__plugin_effected_effected__$tool, which the server does not serve" >&2
				return 1
				;;
			esac
		done
	done
}
