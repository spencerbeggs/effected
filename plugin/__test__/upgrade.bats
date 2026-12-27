#!/usr/bin/env bats
# upgrade.bats — the upgrade skill's scripts and its ledger.
#
# Most cases run the source scripts against fixtures built in each test's temp
# directory. The last cases pin the real ledger (every entry valid, every
# pending breaking changeset named by an entry) and run the BUILT script once
# per host, which proves it ships and runs with none of the plugin variables.
# Run `pnpm build --filter @effected/ai-plugins` first for those.

load "$BATS_TEST_DIRNAME/../node_modules/pluginfinity/bats/pluginfinity.bash"
bats_require_minimum_version 1.5.0

PLUGIN_ROOT="$(cd "$BATS_TEST_DIRNAME/.." && pwd)"
REPO_ROOT="$(cd "$PLUGIN_ROOT/.." && pwd)"
SCRIPTS="$PLUGIN_ROOT/skills/upgrade/scripts"
LEDGER="$PLUGIN_ROOT/skills/upgrade/references/ledger"

# _lockfile <file> <effect> <kit> — a two-document pnpm lockfile: the config
# dependency document, then an importer with effect, one kit package and a link.
_lockfile() {
	cat >"$1" <<EOF
---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies:
      '@effected/pnpm-plugin-effected':
        specifier: 0.20.0
        version: 0.20.0

---
lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      '@effected/crypto':
        specifier: ^$3
        version: $3(effect@$2)
      effect:
        specifier: ~$2
        version: $2
      local-thing:
        specifier: workspace:*
        version: link:packages/local-thing

packages:

  effect@$2:
    resolution: {integrity: sha512-x}
EOF
}

# _entry <dir> <id> <kind> <shows> <applies-pkg> <threshold> [detect]
_entry() {
	local detect="${7:-}"
	{
		printf -- '---\nid: "%s"\ntitle: Entry %s\nkind: %s\nshows: %s\napplies:\n  "%s": ">=%s"\n' "$2" "$2" "$3" "$4" "$5" "$6"
		[ -n "$detect" ] && printf 'detect: ["%s"]\n' "$detect"
		printf -- '---\n\nWhat changed and how to fix it.\n'
	} >"$1/$2-entry.md"
}

# _baseline <dir> <previous> [floor-effect]
_baseline() {
	{
		printf -- '---\nrepo: owner/repo\npath: plugin/skills/upgrade/references/ledger\nprevious: %s\nfloor:\n  effect: "%s"\n---\n\nBaseline.\n' "$2" "${3:-4.0.7}"
	} >"$1/BASELINE.md"
}

# _named_changesets <ledger-dir> — every changeset name any entry lists, one per
# line, read with applicable.mjs's own parser so flow and block lists both count.
_named_changesets() {
	node --input-type=module -e '
		import { readLedger } from "'"$SCRIPTS"'/applicable.mjs";
		for (const e of readLedger(process.argv[1]).entries) for (const n of e.changesets ?? []) console.log(n);' "$1"
}

setup() {
	PROJECT="$BATS_TEST_TMPDIR/project"
	LEDGER_FIX="$BATS_TEST_TMPDIR/ledger"
	mkdir -p "$PROJECT/src" "$LEDGER_FIX"
	git -C "$PROJECT" init -q
	printf 'import { Crypto } from "effect"\nconst x = Crypto.hash\n' >"$PROJECT/src/hash.ts"
	git -C "$PROJECT" add -A
	git -C "$PROJECT" -c user.email=t@t -c user.name=t commit -qm init
	_lockfile "$BATS_TEST_TMPDIR/before.yaml" 4.0.7 0.3.2
	_lockfile "$BATS_TEST_TMPDIR/after.yaml" 4.1.1 0.4.0
	_baseline "$LEDGER_FIX" none
}

_applicable() {
	run node "$SCRIPTS/applicable.mjs" --root "$PROJECT" --ledger "$LEDGER_FIX" \
		--before "$BATS_TEST_TMPDIR/before.yaml" --after "$BATS_TEST_TMPDIR/after.yaml" "$@"
}

@test "lockfile: reads both documents, strips peer suffixes, skips link resolutions" {
	run node --input-type=module -e '
		import { lockfileVersions } from "'"$SCRIPTS"'/applicable.mjs";
		import { readFileSync } from "node:fs";
		const v = lockfileVersions(readFileSync(process.argv[1], "utf8"));
		console.log(JSON.stringify(Object.fromEntries(v)));' "$BATS_TEST_TMPDIR/after.yaml"
	[ "$status" -eq 0 ]
	[ "$output" = '{"@effected/pnpm-plugin-effected":["0.20.0"],"@effected/crypto":["0.4.0"],"effect":["4.1.1"]}' ]
}

@test "versions: a prerelease sorts below its release, numeric identifiers numerically" {
	run node --input-type=module -e '
		import { compareVersions as c } from "'"$SCRIPTS"'/applicable.mjs";
		console.log([c("4.0.0-rc.9","4.0.0-rc.10")<0, c("4.0.0-rc.118","4.0.0")<0, c("4.1.0","4.0.7")>0, c("0.10.0","0.9.9")>0].join(" "));'
	[ "$output" = "true true true true" ]
}

@test "an entry applies when the upgrade crosses its threshold, with the hits it finds" {
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 'Crypto\\.'
	_applicable
	[ "$status" -eq 0 ]
	[[ "$output" == *"applicable: 1 of 1 ledger entries apply"* ]]
	[[ "$output" == *"crossed: effect 4.0.7 -> 4.1.1 (>=4.1.0)"* ]]
	[[ "$output" == *"src/hash.ts:2:const x = Crypto.hash"* ]]
}

@test "an entry the upgrade did not cross is not listed" {
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.0.5 'Crypto\\.'
	_entry "$LEDGER_FIX" 0002 breaking typed effect 4.2.0 'Crypto\\.'
	_applicable
	[[ "$output" == *"applicable: 0 of 2 ledger entries apply"* ]]
}

@test "a package the repository did not depend on before does not trigger an entry" {
	_entry "$LEDGER_FIX" 0001 adopt none "@effected/brand-new" 0.1.0
	_applicable
	[[ "$output" == *"0 of 1"* ]]
}

@test "entries print security first, and typed before behavioural within a kind" {
	_entry "$LEDGER_FIX" 0001 adopt none effect 4.1.0
	_entry "$LEDGER_FIX" 0002 breaking behavioural effect 4.1.0 'nothing-here'
	_entry "$LEDGER_FIX" 0003 breaking typed "@effected/crypto" 0.4.0 'Crypto'
	_entry "$LEDGER_FIX" 0004 security behavioural effect 4.1.0 'x'
	_applicable --json
	run node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.entries.map(e => e.id).join(" "))' <<<"$output"
	[ "$output" = "0004 0003 0002 0001" ]
}

@test "an entry with a detect pattern that finds nothing says so" {
	_entry "$LEDGER_FIX" 0001 behaviour behavioural effect 4.1.0 'not-in-the-code'
	_applicable
	[[ "$output" == *"hits: none"* ]]
}

@test "detect: committed build output cannot overflow git's buffer or flood the hits" {
	# A minified one-line bundle bigger than execFileSync's default 1 MiB maxBuffer,
	# under dist/, a nested dist/ and a local action, each holding the detect term.
	mkdir -p "$PROJECT/dist" "$PROJECT/pkg/dist" "$PROJECT/.github/actions/local/x" "$PROJECT/other"
	node -e 'process.stdout.write("Crypto.hash;" + "a".repeat(3 * 1024 * 1024))' >"$PROJECT/dist/bundle.js"
	cp "$PROJECT/dist/bundle.js" "$PROJECT/pkg/dist/bundle.js"
	cp "$PROJECT/dist/bundle.js" "$PROJECT/.github/actions/local/x/index.js"
	# A bundle in a path nothing excludes: its hit line must be capped, not flooded.
	cp "$PROJECT/dist/bundle.js" "$PROJECT/other/min.js"
	git -C "$PROJECT" add -A
	git -C "$PROJECT" -c user.email=t@t -c user.name=t commit -qm bundles
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 'Crypto\\.'
	_applicable
	[ "$status" -eq 0 ]
	[[ "$output" == *"src/hash.ts:2:const x = Crypto.hash"* ]]
	[[ "$output" != *"dist/bundle.js"* ]]
	[[ "$output" != *".github/actions/local"* ]]
	[[ "$output" == *"other/min.js:1:Crypto.hash;"* ]]
	[ "${#output}" -lt 5000 ]
}

@test "detect: an entry's exclude drops hits under its paths, and --check validates it" {
	mkdir -p "$PROJECT/__test__" "$PROJECT/docs"
	printf 'const y = Crypto.hash\n' >"$PROJECT/__test__/hash.test.ts"
	printf 'Crypto.hash in prose\n' >"$PROJECT/docs/guide.md"
	git -C "$PROJECT" add -A
	git -C "$PROJECT" -c user.email=t@t -c user.name=t commit -qm noise
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 'Crypto\\.'
	printf -- '---\nid: "0001"\ntitle: Entry 0001\nkind: breaking\nshows: typed\napplies:\n  "effect": ">=4.1.0"\ndetect: ["Crypto\\\\."]\nexclude: ["**/__test__/**", "*.md"]\n---\n\nBody.\n' >"$LEDGER_FIX/0001-entry.md"
	_applicable
	[ "$status" -eq 0 ]
	[[ "$output" == *"src/hash.ts:2:const x = Crypto.hash"* ]]
	[[ "$output" != *"__test__/hash.test.ts"* ]]
	[[ "$output" != *"docs/guide.md"* ]]
	run node "$SCRIPTS/applicable.mjs" --check --ledger "$LEDGER_FIX"
	[ "$status" -eq 0 ]
	printf -- '---\nid: "0002"\ntitle: Entry 0002\nkind: adopt\nshows: none\napplies:\n  "effect": ">=4.1.0"\nexclude: [":(glob)x"]\n---\n\nBody.\n' >"$LEDGER_FIX/0002-entry.md"
	run node "$SCRIPTS/applicable.mjs" --check --ledger "$LEDGER_FIX"
	[ "$status" -eq 1 ]
	[[ "$output" == *"must be a non-empty path pattern"* ]]
	[[ "$output" == *"exclude needs a detect pattern"* ]]
}

@test "--check accepts a valid ledger" {
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 'x'
	run node "$SCRIPTS/applicable.mjs" --check --ledger "$LEDGER_FIX"
	[ "$status" -eq 0 ]
	[[ "$output" == *"1 entries valid"* ]]
}

@test "--check rejects a mismatched id, a bad threshold and a breaking entry without detect" {
	printf -- '---\nid: "0009"\ntitle: T\nkind: breaking\nshows: typed\napplies:\n  effect: "4.1.0"\n---\n\nBody.\n' >"$LEDGER_FIX/0001-bad.md"
	run node "$SCRIPTS/applicable.mjs" --check --ledger "$LEDGER_FIX"
	[ "$status" -eq 1 ]
	[[ "$output" == *'id "0009" does not match the file name'* ]]
	[[ "$output" == *'applies.effect: "4.1.0" is not >=X.Y.Z'* ]]
	[[ "$output" == *"needs at least one detect pattern"* ]]
}

@test "a repository older than the earliest round gets a notice" {
	_baseline "$LEDGER_FIX" none 4.1.0
	_applicable
	[[ "$output" == *"predates the earliest ledger round (effect 4.1.0)"* ]]
}

@test "--offline names the earlier round instead of fetching it" {
	_baseline "$LEDGER_FIX" "@effected/ai-plugins@0.40.0" 4.1.0
	_applicable --offline
	[ "$status" -eq 0 ]
	[[ "$output" == *"the earlier round is at @effected/ai-plugins@0.40.0"* ]]
}

@test "a repository older than the baseline gets the earlier round from the previous tag, with gh's inherited host scrubbed" {
	_baseline "$LEDGER_FIX" "@effected/ai-plugins@0.40.0" 4.1.0
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 'Crypto\\.'
	# The earlier round: its own baseline (the end of the chain) and one entry.
	local old="$BATS_TEST_TMPDIR/old"
	mkdir -p "$old" "$BATS_TEST_TMPDIR/bin"
	_baseline "$old" none 4.0.0
	_entry "$old" 0001 behaviour behavioural effect 4.0.7 'Crypto'
	# A stub gh: lists the directory, then serves each file base64-encoded.
	# It records GH_HOST so the test can prove the inherited value never reaches it.
	cat >"$BATS_TEST_TMPDIR/bin/gh" <<EOF
#!/usr/bin/env bash
echo "GH_HOST=\${GH_HOST:-unset} \$*" >>"$BATS_TEST_TMPDIR/gh.log"
case "\$2" in
	*ledger\?ref=*) printf '[{"type":"file","name":"BASELINE.md","path":"p/BASELINE.md"},{"type":"file","name":"0001-entry.md","path":"p/0001-entry.md"}]' ;;
	*BASELINE.md*) base64 <"$old/BASELINE.md" ;;
	*0001-entry.md*) base64 <"$old/0001-entry.md" ;;
esac
EOF
	chmod +x "$BATS_TEST_TMPDIR/bin/gh"
	_lockfile "$BATS_TEST_TMPDIR/before.yaml" 4.0.5 0.3.2
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" GH_HOST=evil.example XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" _applicable
	[ "$status" -eq 0 ]
	[[ "$output" == *"applicable: 2 of 2 ledger entries apply"* ]]
	[[ "$output" == *"read: $BATS_TEST_TMPDIR/state/effected/renovate/@effected_ai-plugins@0.40.0/0001-entry.md"* ]]
	grep -q 'GH_HOST=unset api repos/owner/repo/contents/plugin/skills/upgrade/references/ledger?ref=%40effected%2Fai-plugins%400.40.0' "$BATS_TEST_TMPDIR/gh.log"
	! grep -q evil.example "$BATS_TEST_TMPDIR/gh.log"
}

@test "bump-config-deps: bumps, applies a ledger rename, and drops a legacy integrity suffix" {
	mkdir -p "$BATS_TEST_TMPDIR/bin"
	cat >"$BATS_TEST_TMPDIR/bin/pnpm" <<'EOF'
#!/usr/bin/env bash
case "$2" in
	@effected/pnpm-plugin-effected@latest) echo '"0.21.0"' ;;
	@savvy-web/pnpm-plugin-silk@latest) echo '"0.52.0"' ;;
	tool@latest) echo '"1.0.0"' ;;
esac
EOF
	chmod +x "$BATS_TEST_TMPDIR/bin/pnpm"
	printf -- '---\nid: "0001"\ntitle: Renamed\nkind: tooling\nshows: none\napplies:\n  effect: ">=4.1.0"\nrenames:\n  "@effected/pnpm-plugin-effect": "@effected/pnpm-plugin-effected"\n---\n\nBody.\n' >"$LEDGER_FIX/0001-renamed.md"
	cat >"$PROJECT/pnpm-workspace.yaml" <<'EOF'
configDependencies:
  "@effected/pnpm-plugin-effect": 0.19.0
  "@savvy-web/pnpm-plugin-silk": 0.51.3
  tool: 1.0.0+sha512-abc
packages:
  - packages/*
EOF
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" run node "$SCRIPTS/bump-config-deps.mjs" "$PROJECT/pnpm-workspace.yaml" --ledger "$LEDGER_FIX"
	[ "$status" -eq 0 ]
	[[ "$output" == *"@effected/pnpm-plugin-effect 0.19.0 -> @effected/pnpm-plugin-effected 0.21.0 (renamed)"* ]]
	[[ "$output" == *"tool 1.0.0 (integrity dropped)"* ]]
	grep -qx '  "@effected/pnpm-plugin-effected": 0.21.0' "$PROJECT/pnpm-workspace.yaml"
	grep -qx '  "@savvy-web/pnpm-plugin-silk": 0.52.0' "$PROJECT/pnpm-workspace.yaml"
	grep -qx '  tool: 1.0.0' "$PROJECT/pnpm-workspace.yaml"
	grep -qx '  - packages/\*' "$PROJECT/pnpm-workspace.yaml"
}

@test "bump-config-deps: --dry-run writes nothing" {
	mkdir -p "$BATS_TEST_TMPDIR/bin"
	printf '#!/usr/bin/env bash\necho "\\"2.0.0\\""\n' >"$BATS_TEST_TMPDIR/bin/pnpm"
	chmod +x "$BATS_TEST_TMPDIR/bin/pnpm"
	printf 'configDependencies:\n  tool: 1.0.0\n' >"$PROJECT/pnpm-workspace.yaml"
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" run node "$SCRIPTS/bump-config-deps.mjs" "$PROJECT/pnpm-workspace.yaml" --dry-run --ledger "$LEDGER_FIX"
	[[ "$output" == "tool 1.0.0 -> 2.0.0" ]]
	grep -qx '  tool: 1.0.0' "$PROJECT/pnpm-workspace.yaml"
}

@test "bump-config-deps: --only bumps the named dependency, by old or new name, and looks up no other" {
	mkdir -p "$BATS_TEST_TMPDIR/bin"
	cat >"$BATS_TEST_TMPDIR/bin/pnpm" <<EOF
#!/usr/bin/env bash
echo "\$2" >>"$BATS_TEST_TMPDIR/pnpm.log"
case "\$2" in
	@effected/pnpm-plugin-effected@latest) echo '"0.21.0"' ;;
	@savvy-web/pnpm-plugin-silk@latest) echo '"1.0.0"' ;;
	tool@latest) echo '"2.0.0"' ;;
esac
EOF
	chmod +x "$BATS_TEST_TMPDIR/bin/pnpm"
	printf -- '---\nid: "0001"\ntitle: Renamed\nkind: tooling\nshows: none\napplies:\n  effect: ">=4.1.0"\nrenames:\n  "@effected/pnpm-plugin-effect": "@effected/pnpm-plugin-effected"\n---\n\nBody.\n' >"$LEDGER_FIX/0001-renamed.md"
	local ws="$PROJECT/pnpm-workspace.yaml"
	local seed='configDependencies:\n  "@effected/pnpm-plugin-effect": 0.19.0\n  "@savvy-web/pnpm-plugin-silk": 0.51.3\n  tool: 1.0.0+sha512-abc\npackages:\n  - packages/*\n'
	printf "$seed" >"$ws"
	# Named by the name the ledger renames it to.
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" run node "$SCRIPTS/bump-config-deps.mjs" "$ws" --only @effected/pnpm-plugin-effected --ledger "$LEDGER_FIX"
	[ "$status" -eq 0 ]
	[[ "$output" == *"@effected/pnpm-plugin-effect 0.19.0 -> @effected/pnpm-plugin-effected 0.21.0 (renamed)"* ]]
	[[ "$output" == *"@savvy-web/pnpm-plugin-silk 0.51.3 (not selected)"* ]]
	[[ "$output" == *"tool 1.0.0 (not selected)"* ]]
	grep -qx '  "@effected/pnpm-plugin-effected": 0.21.0' "$ws"
	grep -qx '  "@savvy-web/pnpm-plugin-silk": 0.51.3' "$ws"
	grep -qx '  tool: 1.0.0+sha512-abc' "$ws"
	# A pin left alone costs no registry lookup.
	[ "$(cat "$BATS_TEST_TMPDIR/pnpm.log")" = "@effected/pnpm-plugin-effected@latest" ]
	# Named by its current name; --only repeats, and the path may follow it.
	printf "$seed" >"$ws"
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" run node "$SCRIPTS/bump-config-deps.mjs" --only @effected/pnpm-plugin-effect --only tool "$ws" --ledger "$LEDGER_FIX"
	[ "$status" -eq 0 ]
	grep -qx '  "@effected/pnpm-plugin-effected": 0.21.0' "$ws"
	grep -qx '  "@savvy-web/pnpm-plugin-silk": 0.51.3' "$ws"
	grep -qx '  tool: 2.0.0' "$ws"
}

@test "bump-config-deps: an --only name that matches nothing exits 1 and writes nothing, a bare --only exits 64" {
	mkdir -p "$BATS_TEST_TMPDIR/bin"
	printf '#!/usr/bin/env bash\necho "\\"2.0.0\\""\n' >"$BATS_TEST_TMPDIR/bin/pnpm"
	chmod +x "$BATS_TEST_TMPDIR/bin/pnpm"
	printf 'configDependencies:\n  tool: 1.0.0\n' >"$PROJECT/pnpm-workspace.yaml"
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" run node "$SCRIPTS/bump-config-deps.mjs" "$PROJECT/pnpm-workspace.yaml" --only tool --only typo --ledger "$LEDGER_FIX"
	[ "$status" -eq 1 ]
	[[ "$output" == *"--only typo matched no config dependency"* ]]
	grep -qx '  tool: 1.0.0' "$PROJECT/pnpm-workspace.yaml"
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" run node "$SCRIPTS/bump-config-deps.mjs" "$PROJECT/pnpm-workspace.yaml" --only
	[ "$status" -eq 64 ]
}

@test "the report names the ledger it read and each Effect and kit package that moved" {
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.0.5 'Crypto\\.'
	_applicable
	[ "$status" -eq 0 ]
	[ "${lines[0]}" = "applicable: 0 of 1 ledger entries apply" ]
	[[ "$output" == *"ledger: 1 entries from the ledger at $LEDGER_FIX"* ]]
	[[ "$output" == *"moved: 2 Effect and kit packages changed version between the two lockfiles"* ]]
	[[ "$output" == *"  @effected/crypto 0.3.2 -> 0.4.0"* ]]
	[[ "$output" == *"  effect 4.0.7 -> 4.1.1"* ]]
	# The catalog plugin resolved the same version on both sides, so it is not listed.
	[[ "$output" != *"pnpm-plugin-effected 0.20.0 ->"* ]]
	_applicable --json
	run node -e 'const d = JSON.parse(require("fs").readFileSync(0, "utf8")); console.log(d.ledgers[0].entries, d.moved.map(m => `${m.pkg}:${m.from}>${m.to}`).join(" "))' <<<"$output"
	[ "$output" = "1 @effected/crypto:0.3.2>0.4.0 effect:4.0.7>4.1.1" ]
}

@test "identical lockfiles say that nothing moved and point at --base" {
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 'Crypto\\.'
	run node "$SCRIPTS/applicable.mjs" --root "$PROJECT" --ledger "$LEDGER_FIX" \
		--before "$BATS_TEST_TMPDIR/after.yaml" --after "$BATS_TEST_TMPDIR/after.yaml"
	[ "$status" -eq 0 ]
	[[ "$output" == *"applicable: 0 of 1 ledger entries apply"* ]]
	[[ "$output" == *"moved: no Effect or kit package changed version between the two lockfiles; check the base with --base <ref>"* ]]
}

@test "a ledger fetched at the catalog plugin's release is named as the one read, with its own count" {
	_entry "$LEDGER_FIX" 0001 adopt none effect 4.1.0
	local tagged="$BATS_TEST_TMPDIR/tagged"
	mkdir -p "$tagged" "$BATS_TEST_TMPDIR/bin"
	_baseline "$tagged" none
	_entry "$tagged" 0001 adopt none effect 4.1.0
	_entry "$tagged" 0002 adopt none effect 4.2.0
	cat >"$BATS_TEST_TMPDIR/bin/gh" <<EOF
#!/usr/bin/env bash
case "\$2" in
	*ledger\?ref=*) printf '[{"type":"file","name":"BASELINE.md","path":"p/BASELINE.md"},{"type":"file","name":"0001-entry.md","path":"p/0001-entry.md"},{"type":"file","name":"0002-entry.md","path":"p/0002-entry.md"}]' ;;
	*BASELINE.md*) base64 <"$tagged/BASELINE.md" ;;
	*0001-entry.md*) base64 <"$tagged/0001-entry.md" ;;
	*0002-entry.md*) base64 <"$tagged/0002-entry.md" ;;
esac
EOF
	chmod +x "$BATS_TEST_TMPDIR/bin/gh"
	sed -i.bak 's/0\.20\.0/0.21.0/g' "$BATS_TEST_TMPDIR/after.yaml"
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" _applicable
	[ "$status" -eq 0 ]
	[[ "$output" == *"applicable: 1 of 2 ledger entries apply"* ]]
	[[ "$output" == *"ledger: 2 entries from the ledger at @effected/pnpm-plugin-effected@0.21.0"* ]]
	[[ "$output" == *"  @effected/pnpm-plugin-effected 0.20.0 -> 0.21.0"* ]]
}

@test "repo: the shipped ledger is valid" {
	run node "$SCRIPTS/applicable.mjs" --check
	[ "$status" -eq 0 ]
}

@test "repo: a repository below the shipped floor is pointed at the closed round" {
	local previous
	previous="$(sed -n 's/^previous: "\(.*\)"$/\1/p' "$LEDGER/BASELINE.md")"
	[ -n "$previous" ]
	XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" run node "$SCRIPTS/applicable.mjs" --root "$PROJECT" --ledger "$LEDGER" \
		--offline --before "$BATS_TEST_TMPDIR/before.yaml" --after "$BATS_TEST_TMPDIR/after.yaml"
	[ "$status" -eq 0 ]
	[[ "$output" == *"the earlier round is at $previous"* ]]
}

@test "a rename's new name already resolved before keeps its own version" {
	printf -- '---\nid: "0001"\ntitle: R\nkind: tooling\nshows: none\napplies:\n  "@effected/pnpm-plugin-effected": ">=0.20.0"\nrenames:\n  "@effected/crypto": "@effected/pnpm-plugin-effected"\n---\n\nBody.\n' >"$LEDGER_FIX/0001-r.md"
	_applicable
	[[ "$output" == *"0 of 1"* ]]
}

@test "ledger gate: every changeset in a flow list counts, not only the last" {
	printf -- '---\nid: "0001"\ntitle: Two\nkind: tooling\nshows: none\napplies:\n  effect: ">=4.1.0"\nchangesets: ["first-one", "second-one"]\n---\n\nBody.\n' >"$LEDGER_FIX/0001-two.md"
	printf -- '---\nid: "0002"\ntitle: Block\nkind: tooling\nshows: none\napplies:\n  effect: ">=4.1.0"\nchangesets:\n  - third-one\n  - fourth-one\n---\n\nBody.\n' >"$LEDGER_FIX/0002-block.md"
	run _named_changesets "$LEDGER_FIX"
	[ "$status" -eq 0 ]
	[ "$output" = "$(printf 'first-one\nsecond-one\nthird-one\nfourth-one')" ]
}

@test "repo: every pending changeset with a breaking section is named by a ledger entry" {
	local missing=""
	local named
	named="$(_named_changesets "$LEDGER")"
	for cs in "$REPO_ROOT"/.changeset/*.md; do
		[ -e "$cs" ] || continue
		grep -q '^## Breaking Changes' "$cs" || continue
		local name
		name="$(basename "$cs" .md)"
		printf "%s\n" "$named" | grep -qxF "$name" || missing="$missing $name"
	done
	if [ -n "$missing" ]; then
		echo "breaking changesets with no ledger entry:$missing" >&2
		echo "record them with /effect-upgrade --record" >&2
		return 1
	fi
}

@test "skill: SKILL.md repins a vendored Effect submodule to the resolved effect tag on every upgrade" {
	local skill="$PLUGIN_ROOT/skills/upgrade/SKILL.md"
	grep -q '^## Step 4: repin the vendored Effect source$' "$skill"
	grep -q 'every upgrade, a patch included' "$skill"
	grep -qF '.gitmodules' "$skill"
	grep -qF 'Effect-TS/effect(-smol)?' "$skill"
	grep -qF '.repos/config.json' "$skill"
	grep -qF 'pnpm savvy repos pin effect effect@<version>' "$skill"
	grep -qF 'git -C <path> fetch --depth 1 origin tag effect@<version>' "$skill"
	grep -qF 'git ls-remote --tags https://github.com/Effect-TS/effect "refs/tags/effect@<version>"' "$skill"
	grep -qF 'git ls-files -s <path>' "$skill"
	grep -qF 'Do not check the pin with `git describe --tags`' "$skill"
	grep -q 'vendored Effect submodule' "$skill"
}

@test "skill: SKILL.md runs unattended and holds an adoption back only for a serious issue" {
	local skill="$PLUGIN_ROOT/skills/upgrade/SKILL.md"
	grep -q "^\*\*The user's request to upgrade is consent to every repository-local step below\.\*\*" "$skill"
	grep -q '^\*\*Apply every `adopt` entry step 5 listed\*\*' "$skill"
	grep -q '^\*\*Hold back an adoption or a fix only for a serious issue\*\*' "$skill"
	run grep -niE 'do not apply them unasked|ask when unsure|stop and ask' "$skill"
	[ "$status" -eq 1 ] || { echo "permission stop left in SKILL.md: $output" >&2; return 1; }
}

@test "repo: BASELINE.md's path is the ledger's directory at its previous tag" {
	local previous path
	previous="$(sed -n 's/^previous: "\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$LEDGER/BASELINE.md")"
	path="$(sed -n 's/^path: //p' "$LEDGER/BASELINE.md")"
	[ -n "$path" ]
	[ "$previous" != "none" ] || skip "first round: no previous tag"
	git -C "$REPO_ROOT" rev-parse -q --verify "refs/tags/$previous" >/dev/null || skip "tag $previous is not fetched"
	git -C "$REPO_ROOT" cat-file -e "$previous:$path/BASELINE.md" || {
		echo "BASELINE.md path $path does not exist at $previous; applicable.mjs fetches the previous round from there" >&2
		return 1
	}
}

@test "built: applicable.mjs runs from both builds with only a skill script's environment" {
	for host in claude copilot; do
		run_script "$host" skills/upgrade/scripts/applicable.mjs --cwd "$PROJECT" --check
		[ "$status" -eq 0 ] || { echo "$host: $output $stderr" >&2; return 1; }
	done
}

@test "bump-config-deps: a rename carried in BASELINE.md survives a reset that removed its entry" {
	mkdir -p "$BATS_TEST_TMPDIR/bin"
	printf '#!/usr/bin/env bash\necho "\\"0.21.0\\""\n' >"$BATS_TEST_TMPDIR/bin/pnpm"
	chmod +x "$BATS_TEST_TMPDIR/bin/pnpm"
	printf -- '---\nrepo: owner/repo\npath: p\nprevious: none\nfloor:\n  effect: "4.1.0"\nrenames:\n  "@old/plugin": "@new/plugin"\n---\n\nBaseline.\n' >"$LEDGER_FIX/BASELINE.md"
	printf 'configDependencies:\n  "@old/plugin": 0.19.0\n' >"$PROJECT/pnpm-workspace.yaml"
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" run node "$SCRIPTS/bump-config-deps.mjs" "$PROJECT/pnpm-workspace.yaml" --ledger "$LEDGER_FIX"
	[[ "$output" == "@old/plugin 0.19.0 -> @new/plugin 0.21.0 (renamed)" ]]
}

@test "--check rejects a detect pattern git grep -E cannot run" {
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 '4\\\\d'
	run node "$SCRIPTS/applicable.mjs" --check --ledger "$LEDGER_FIX"
	[ "$status" -eq 1 ]
	[[ "$output" == *'uses \d, which git grep -E does not support; write [0-9] instead'* ]]
}

@test "--check rejects each word-boundary escape in detect, says why and what to write instead" {
	local escape
	for escape in b B '<' '>'; do
		_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 "Crypto\\\\$escape"
		run node "$SCRIPTS/applicable.mjs" --check --ledger "$LEDGER_FIX"
		echo "$output"
		[ "$status" -eq 1 ]
		[[ "$output" == *"uses \\$escape, which git grep -E does not support; macOS git ignores it"* ]]
		[[ "$output" == *"such as [^A-Za-z0-9_]"* ]]
	done
	# The spelling the message recommends is accepted.
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 '(^|[^A-Za-z0-9_])Crypto[^A-Za-z0-9_]'
	run node "$SCRIPTS/applicable.mjs" --check --ledger "$LEDGER_FIX"
	echo "$output"
	[ "$status" -eq 0 ]
}

@test "frontmatter: block lists decode like flow lists, and a quoted # is part of the value" {
	run node --input-type=module -e '
		import { parseFrontmatter } from "'"$SCRIPTS"'/applicable.mjs";
		const f = parseFrontmatter("---\ntitle: \"Fix #12\"\ndetect:\n  - \"Crypto\\\\.\"\ncloses: [\"a\", \"b\"] # note\n---\n\nBody\n");
		console.log(JSON.stringify(f.data));'
	[ "$output" = '{"title":"Fix #12","detect":["Crypto\\."],"closes":["a","b"]}' ]
}

# ── stale-edges.mjs ──────────────────────────────────────────────────────────

STALE_FIXTURES="$PLUGIN_ROOT/__test__/fixtures/stale-edges"

@test "stale-edges: no split exits 0 and still counts the kit packages it read" {
	run node "$SCRIPTS/stale-edges.mjs" "$STALE_FIXTURES/no-split.yaml"
	[ "$status" -eq 0 ]
	# Positive control: both documents were parsed, so a parser that read nothing cannot pass.
	[ "$output" = "stale-edges: 2 kit packages, none at more than one version" ]
}

@test "stale-edges: a tool on a stale kit release gets one override line per tool edge" {
	run node "$SCRIPTS/stale-edges.mjs" "$STALE_FIXTURES/split.yaml"
	[ "$status" -eq 2 ]
	[[ "$output" == *"stale-edges: 2 of 4 kit packages resolve at more than one version"* ]]
	[[ "$output" == *"@effected/npm 0.34.0 (stale: 0.33.0)"* ]]
	[[ "$output" == *"@vitest-agent/plugin@6.0.10 -> @effected/npm@0.33.0"* ]]
	# optionalDependencies count as edges too.
	[[ "$output" == *"rolldown-pnpm-config@2.4.5 -> @effected/walker@0.27.0"* ]]
	local overrides
	overrides="$(sed -n '/^overrides:$/,$p' <<<"$output")"
	[ "$overrides" = "$(printf 'overrides:\n  "@vitest-agent/plugin>@effected/npm": "0.34.0"\n  "rolldown-pnpm-config>@effected/walker": "0.28.0"')" ]
}

@test "stale-edges: a kit parent and an importer are reported but never overridden" {
	run node "$SCRIPTS/stale-edges.mjs" "$STALE_FIXTURES/split.yaml"
	[ "$status" -eq 2 ]
	[[ "$output" == *"@effected/lockfiles@0.24.1 -> @effected/npm@0.33.0  (kit parent: a tool override covers it only through a peer; inspect it)"* ]]
	[[ "$output" == *". (importer) -> @effected/walker@0.27.0  (raise this repository's range)"* ]]
	[[ "$output" != *'"@effected/lockfiles>'* ]]
	[[ "$output" != *'".>'* ]]
}

@test "stale-edges: a current kit parent whose range deduped down gets a line, a stale kit parent none" {
	run node "$SCRIPTS/stale-edges.mjs" "$STALE_FIXTURES/deduped.yaml"
	[ "$status" -eq 2 ]
	[[ "$output" == *"@effected/bun@0.3.1 -> @effected/npm@0.38.0  (current kit parent: its range deduped down onto the stale copy; override it)"* ]]
	[[ "$output" == *"@effected/lockfiles@0.31.0 -> @effected/npm@0.38.0  (stale kit parent: bridging the edge that pulls it removes it)"* ]]
	local overrides
	overrides="$(sed -n '/^overrides:$/,$p' <<<"$output")"
	[ "$overrides" = "$(printf 'overrides:\n  "@effected/bun>@effected/npm": "0.38.1"')" ]
}

@test "stale-edges: a named-registry qualifier is read off the version" {
	run node --input-type=module -e '
		import { parseKey } from "'"$SCRIPTS"'/stale-edges.mjs";
		console.log(JSON.stringify(parseKey("@effected/npm@work:0.34.0")));'
	[ "$status" -eq 0 ]
	[ "$output" = '{"name":"@effected/npm","version":"0.34.0"}' ]
}

@test "stale-edges: peer suffixes are stripped from snapshot keys and dependency versions" {
	run node --input-type=module -e '
		import { parseKey } from "'"$SCRIPTS"'/stale-edges.mjs";
		const k = parseKey("'"'"'@vitest-agent/plugin@6.0.10(@effected/npm@0.33.0(effect@4.1.3))(effect@4.1.3)'"'"'");
		console.log(JSON.stringify([k, parseKey("effect@4.1.3"), parseKey("link:../x")]));'
	[ "$status" -eq 0 ]
	[ "$output" = '[{"name":"@vitest-agent/plugin","version":"6.0.10"},{"name":"effect","version":"4.1.3"},null]' ]
	# Two snapshots of one tool, differing only by peer suffix, collapse to one edge.
	run node "$SCRIPTS/stale-edges.mjs" "$STALE_FIXTURES/split.yaml"
	[ "$(grep -c '@vitest-agent/plugin@6.0.10 -> ' <<<"$output")" -eq 1 ]
}

@test "stale-edges: --json carries the split, the edge kinds and the overrides" {
	run node "$SCRIPTS/stale-edges.mjs" --json "$STALE_FIXTURES/split.yaml"
	[ "$status" -eq 2 ]
	run node -e '
		const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
		console.log(d.kit, d.split.map(s => s.name).join(","), d.edges.map(e => e.kind).sort().join(","), JSON.stringify(d.overrides));' <<<"$output"
	[ "$output" = '4 @effected/npm,@effected/walker importer,kit,tool,tool {"@vitest-agent/plugin>@effected/npm":"0.34.0","rolldown-pnpm-config>@effected/walker":"0.28.0"}' ]
}

@test "stale-edges: reads ./pnpm-lock.yaml by default, 1 when unreadable, 64 on a bad argument" {
	cp "$STALE_FIXTURES/no-split.yaml" "$PROJECT/pnpm-lock.yaml"
	# pnpm run exports NODE_OPTIONS=--import=tsx, which cannot resolve from a temp project.
	run env -u NODE_OPTIONS bash -c "cd '$PROJECT' && node '$SCRIPTS/stale-edges.mjs'"
	[ "$status" -eq 0 ]
	[[ "$output" == *"2 kit packages"* ]]
	run node "$SCRIPTS/stale-edges.mjs" "$BATS_TEST_TMPDIR/missing.yaml"
	[ "$status" -eq 1 ]
	run node "$SCRIPTS/stale-edges.mjs" --nope
	[ "$status" -eq 64 ]
}

@test "built: stale-edges.mjs runs from both builds with only a skill script's environment" {
	for host in claude copilot; do
		run_script "$host" skills/upgrade/scripts/stale-edges.mjs "$STALE_FIXTURES/split.yaml"
		[ "$status" -eq 2 ] || { echo "$host: $status $output $stderr" >&2; return 1; }
		[[ "$output" == *'"@vitest-agent/plugin>@effected/npm": "0.34.0"'* ]]
	done
}

# ── outdated-direct.mjs ──────────────────────────────────────────────────────

@test "outdated-direct: crossesMajor reads the caret boundary, 0.x minors included" {
	run node --input-type=module -e '
		import { crossesMajor } from "'"$SCRIPTS"'/outdated-direct.mjs";
		const cases = [["6.3.4", "7.0.6"], ["6.3.4", "6.9.0"], ["0.3.1", "0.4.0"], ["0.3.1", "0.3.9"], ["0.0.3", "0.0.4"], ["1.0.0-rc.1", "1.0.0"], ["latest", "2.0.0"]];
		console.log(cases.map(([a, b]) => crossesMajor(a, b)).join(" "));'
	[ "$status" -eq 0 ]
	[ "$output" = "true false true false true false false" ]
}

@test "outdated-direct: a cross-major line carries [major], a catalog or workspace specifier is skipped" {
	mkdir -p "$PROJECT/stub-bin" "$PROJECT/pkg"
	printf '{"name":"pkg","devDependencies":{"@vitest-agent/plugin":"^6.3.4","left-pad":"^1.1.0","via-catalog":"catalog:","sibling":"workspace:*"}}\n' >"$PROJECT/pkg/package.json"
	cat >"$PROJECT/stub-bin/pnpm" <<STUB
#!/usr/bin/env bash
case "\$1" in
outdated)
	printf '%s' '{"@vitest-agent/plugin":{"current":"6.3.4","latest":"7.0.6","dependencyType":"devDependencies","dependentPackages":[{"name":"pkg","location":"$PROJECT/pkg"}]},"left-pad":{"current":"1.1.0","latest":"1.3.0","dependencyType":"devDependencies","dependentPackages":[{"name":"pkg","location":"$PROJECT/pkg"}]},"via-catalog":{"current":"1.0.0","latest":"2.0.0","dependencyType":"devDependencies","dependentPackages":[{"name":"pkg","location":"$PROJECT/pkg"}]}}'
	exit 1 ;;
ls) printf '%s' '[{"name":"pkg","path":"$PROJECT/pkg"}]' ;;
esac
STUB
	chmod +x "$PROJECT/stub-bin/pnpm"
	run env -u NODE_OPTIONS PATH="$PROJECT/stub-bin:$PATH" node "$SCRIPTS/outdated-direct.mjs"
	[ "$status" -eq 0 ]
	[ "${lines[0]}" = "@vitest-agent/plugin 6.3.4 -> 7.0.6 [major]  [devDependencies] in pkg (^6.3.4)" ]
	[ "${lines[1]}" = "left-pad 1.1.0 -> 1.3.0  [devDependencies] in pkg (^1.1.0)" ]
	[ "${#lines[@]}" -eq 2 ]
}

@test "outdated-direct: nothing pinned directly prints one summary line on stderr, stdout empty" {
	mkdir -p "$PROJECT/stub-bin" "$PROJECT/pkg"
	printf '{"name":"pkg","devDependencies":{"via-catalog":"catalog:","sibling":"workspace:*"}}\n' >"$PROJECT/pkg/package.json"
	cat >"$PROJECT/stub-bin/pnpm" <<STUB
#!/usr/bin/env bash
case "\$1" in
outdated)
	printf '%s' '{"via-catalog":{"current":"1.0.0","latest":"2.0.0","dependencyType":"devDependencies","dependentPackages":[{"name":"pkg","location":"$PROJECT/pkg"}]}}'
	exit 1 ;;
ls) printf '%s' '[{"name":"pkg","path":"$PROJECT/pkg"}]' ;;
esac
STUB
	chmod +x "$PROJECT/stub-bin/pnpm"
	run --separate-stderr env -u NODE_OPTIONS PATH="$PROJECT/stub-bin:$PATH" node "$SCRIPTS/outdated-direct.mjs"
	[ "$status" -eq 0 ]
	[ "$output" = "" ]
	[ "$stderr" = "outdated-direct: 1 outdated, 0 pinned directly (all through catalog: or workspace:)" ]
}

@test "outdated-direct: a pnpm failure exits 1 with pnpm's stderr, not an empty report" {
	mkdir -p "$PROJECT/stub-bin"
	cat >"$PROJECT/stub-bin/pnpm" <<'STUB'
#!/usr/bin/env bash
case "$1" in
outdated) echo "ERR_PNPM_META_FETCH_FAIL GET https://registry.npmjs.org/x: offline" >&2; exit 1 ;;
ls) printf '%s' '[]' ;;
esac
STUB
	chmod +x "$PROJECT/stub-bin/pnpm"
	run --separate-stderr env -u NODE_OPTIONS PATH="$PROJECT/stub-bin:$PATH" node "$SCRIPTS/outdated-direct.mjs"
	[ "$status" -eq 1 ]
	[[ "$stderr" == *"ERR_PNPM_META_FETCH_FAIL"* ]]
	# Any exit other than 0 or 1 fails too, even with a JSON report.
	printf '#!/usr/bin/env bash\necho "{}"; echo boom >&2; exit 2\n' >"$PROJECT/stub-bin/pnpm"
	run --separate-stderr env -u NODE_OPTIONS PATH="$PROJECT/stub-bin:$PATH" node "$SCRIPTS/outdated-direct.mjs"
	[ "$status" -eq 1 ]
	[[ "$stderr" == *"failed (2)"*"boom"* ]]
}

# _catalog_plugin <root> — a stand-in for the installed catalog plugin's public
# `catalogs` export, beside <root>/pnpm-lock.yaml.
_catalog_plugin() {
	local dir="$1/node_modules/.pnpm-config/@effected/pnpm-plugin-effected"
	mkdir -p "$dir"
	cat >"$dir/index.js" <<'JS'
export const catalogs = new Map([["effected", new Map([
	["@effected/bun", "^0.3.0"],
	["@effected/changesets", "^0.23.0"],
	["@effected/glob", "^0.27.0"],
	["effect", "4.2.1"],
])]]);
JS
}

@test "stale-edges: a kit parent off the catalog's range is a tool-closure copy, followed to its tool, with no override" {
	local root="$BATS_TEST_TMPDIR/closure"
	mkdir -p "$root"
	cp "$STALE_FIXTURES/tool-closure.yaml" "$root/pnpm-lock.yaml"
	_catalog_plugin "$root"
	run node "$SCRIPTS/stale-edges.mjs" "$root/pnpm-lock.yaml"
	[ "$status" -eq 2 ]
	[[ "$output" == *"@effected/changesets@0.18.0 -> @effected/glob@0.26.1  (tool-closure copy, off the catalog's ^0.23.0; inside @savvy-web/silk's closure; harmless unless the tool fails to load)"* ]]
	# A parent on the catalog's range keeps the deduped label and its line.
	[[ "$output" == *"@effected/bun@0.3.1 -> @effected/glob@0.26.1  (current kit parent: its range deduped down onto the stale copy; override it)"* ]]
	local overrides
	overrides="$(sed -n '/^overrides:$/,$p' <<<"$output")"
	[ "$overrides" = "$(printf 'overrides:\n  "@effected/bun>@effected/glob": "0.27.0"')" ]
	# With no catalog plugin installed, the old rule stands: one version is current.
	rm -rf "$root/node_modules"
	run node "$SCRIPTS/stale-edges.mjs" "$root/pnpm-lock.yaml"
	[[ "$output" == *'"@effected/changesets>@effected/glob": "0.27.0"'* ]]
}

@test "stale-edges: onCatalog reads caret, tilde and exact specs" {
	run node --input-type=module -e '
		import { onCatalog as o } from "'"$SCRIPTS"'/stale-edges.mjs";
		console.log([o("0.18.0","^0.23.0"), o("0.23.4","^0.23.0"), o("0.24.0","^0.23.0"), o("1.9.0","^1.2.0"), o("4.2.3","~4.2.0"), o("4.3.0","~4.2.0"), o("4.2.1","4.2.1"), o("0.0.3","^0.0.2"), o("1.0.0","catalog:")].join(" "));'
	[ "$status" -eq 0 ]
	[ "$output" = "false true false true true false true false true" ]
}

# _catalog_moved — the after lockfile resolves the catalog plugin at 0.21.0, so
# the upgrade crossed a catalog plugin release.
_catalog_moved() {
	sed -i.bak 's/0\.20\.0/0.21.0/g' "$BATS_TEST_TMPDIR/after.yaml"
}

@test "a moved catalog plugin starts from the ledger at its release tag, which carries entries the shipped one lacks" {
	_entry "$LEDGER_FIX" 0001 adopt none effect 4.1.0
	local tagged="$BATS_TEST_TMPDIR/tagged"
	mkdir -p "$tagged" "$BATS_TEST_TMPDIR/bin"
	_baseline "$tagged" none
	_entry "$tagged" 0001 adopt none effect 4.1.0
	_entry "$tagged" 0002 behaviour behavioural "@effected/crypto" 0.4.0 'Crypto'
	cat >"$BATS_TEST_TMPDIR/bin/gh" <<EOF
#!/usr/bin/env bash
echo "\$*" >>"$BATS_TEST_TMPDIR/gh.log"
case "\$2" in
	*ledger\?ref=*) printf '[{"type":"file","name":"BASELINE.md","path":"p/BASELINE.md"},{"type":"file","name":"0001-entry.md","path":"p/0001-entry.md"},{"type":"file","name":"0002-entry.md","path":"p/0002-entry.md"}]' ;;
	*BASELINE.md*) base64 <"$tagged/BASELINE.md" ;;
	*0001-entry.md*) base64 <"$tagged/0001-entry.md" ;;
	*0002-entry.md*) base64 <"$tagged/0002-entry.md" ;;
esac
EOF
	chmod +x "$BATS_TEST_TMPDIR/bin/gh"
	_catalog_moved
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" _applicable
	[ "$status" -eq 0 ]
	[[ "$output" == *"applicable: 2 of 2 ledger entries apply"* ]]
	[[ "$output" == *"behaviour (behavioural) 0002 Entry 0002"* ]]
	grep -q 'api repos/owner/repo/contents/plugin/skills/upgrade/references/ledger?ref=%40effected%2Fpnpm-plugin-effected%400.21.0' "$BATS_TEST_TMPDIR/gh.log"
}

@test "a moved catalog plugin under --offline warns on stderr that the shipped ledger may be older" {
	_entry "$LEDGER_FIX" 0001 adopt none effect 4.1.0
	_catalog_moved
	run --separate-stderr node "$SCRIPTS/applicable.mjs" --root "$PROJECT" --ledger "$LEDGER_FIX" \
		--before "$BATS_TEST_TMPDIR/before.yaml" --after "$BATS_TEST_TMPDIR/after.yaml" --offline
	[ "$status" -eq 0 ]
	[[ "$stderr" == *"warning: the shipped ledger may predate @effected/pnpm-plugin-effected@0.21.0"*"update the effected agent plugin"* ]]
	[[ "$output" == *"notice: the shipped ledger may predate"* ]]
}

@test "a moved catalog plugin whose ledger cannot be fetched fails instead of reporting from the shipped ledger" {
	_entry "$LEDGER_FIX" 0001 adopt none effect 4.1.0
	mkdir -p "$BATS_TEST_TMPDIR/bin"
	printf '#!/usr/bin/env bash\necho "HTTP 404: Not Found" >&2\nexit 1\n' >"$BATS_TEST_TMPDIR/bin/gh"
	chmod +x "$BATS_TEST_TMPDIR/bin/gh"
	_catalog_moved
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" _applicable
	[ "$status" -eq 1 ]
	[[ "$output" == *"cannot fetch the ledger at @effected/pnpm-plugin-effected@0.21.0"*"update the effected agent plugin"* ]]
}

# ── review fixes ─────────────────────────────────────────────────────────────

@test "a catalog plugin renamed by the upgrade still starts from the ledger at the new name's release tag" {
	_entry "$LEDGER_FIX" 0001 adopt none effect 4.1.0
	printf -- '---\nrepo: owner/repo\npath: plugin/skills/upgrade/references/ledger\nprevious: none\nfloor:\n  effect: "4.0.7"\nrenames:\n  "@effected/pnpm-plugin-effect": "@effected/pnpm-plugin-effected"\n---\n\nBaseline.\n' >"$LEDGER_FIX/BASELINE.md"
	# Before the upgrade the config dependency had only its old name.
	sed -i.bak "s|'@effected/pnpm-plugin-effected':|'@effected/pnpm-plugin-effect':|; s/0\.20\.0/0.19.0/g" "$BATS_TEST_TMPDIR/before.yaml"
	_catalog_moved
	run --separate-stderr node "$SCRIPTS/applicable.mjs" --root "$PROJECT" --ledger "$LEDGER_FIX" \
		--before "$BATS_TEST_TMPDIR/before.yaml" --after "$BATS_TEST_TMPDIR/after.yaml" --offline
	[ "$status" -eq 0 ]
	[[ "$stderr" == *"warning: the shipped ledger may predate @effected/pnpm-plugin-effected@0.21.0"* ]]
	# A repository already on the new name keeps the plain comparison: no move, no warning.
	sed -i.bak 's/0\.21\.0/0.19.0/g' "$BATS_TEST_TMPDIR/after.yaml"
	run --separate-stderr node "$SCRIPTS/applicable.mjs" --root "$PROJECT" --ledger "$LEDGER_FIX" \
		--before "$BATS_TEST_TMPDIR/after.yaml" --after "$BATS_TEST_TMPDIR/after.yaml" --offline
	[ "$status" -eq 0 ]
	[[ "$stderr" != *"may predate"* ]]
}

@test "a fetch interrupted after BASELINE.md leaves no round a later run accepts" {
	_baseline "$LEDGER_FIX" "@effected/ai-plugins@0.40.0" 4.1.0
	_entry "$LEDGER_FIX" 0001 breaking typed effect 4.1.0 'Crypto\\.'
	local old="$BATS_TEST_TMPDIR/old"
	mkdir -p "$old" "$BATS_TEST_TMPDIR/bin"
	_baseline "$old" none 4.0.0
	_entry "$old" 0001 behaviour behavioural effect 4.0.7 'Crypto'
	# The listing names BASELINE.md first; the entry's fetch fails while FAIL is set.
	cat >"$BATS_TEST_TMPDIR/bin/gh" <<EOF
#!/usr/bin/env bash
case "\$2" in
	*ledger\?ref=*) printf '[{"type":"file","name":"BASELINE.md","path":"p/BASELINE.md"},{"type":"file","name":"0001-entry.md","path":"p/0001-entry.md"}]' ;;
	*BASELINE.md*) base64 <"$old/BASELINE.md" ;;
	*0001-entry.md*) [ -n "\${FAIL:-}" ] && { echo "HTTP 502" >&2; exit 1; }; base64 <"$old/0001-entry.md" ;;
esac
EOF
	chmod +x "$BATS_TEST_TMPDIR/bin/gh"
	_lockfile "$BATS_TEST_TMPDIR/before.yaml" 4.0.5 0.3.2
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" FAIL=1 XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" _applicable
	[ "$status" -eq 1 ]
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" _applicable
	[ "$status" -eq 0 ]
	[[ "$output" == *"applicable: 2 of 2 ledger entries apply"* ]]
	# A cache directory an older fetch left without its completion marker is fetched again.
	local cached="$BATS_TEST_TMPDIR/state/effected/renovate/@effected_ai-plugins@0.40.0"
	rm "$cached/0001-entry.md" "$cached/.complete"
	PATH="$BATS_TEST_TMPDIR/bin:$PATH" XDG_STATE_HOME="$BATS_TEST_TMPDIR/state" _applicable
	[[ "$output" == *"applicable: 2 of 2 ledger entries apply"* ]]
}

@test "outdated-direct: a pnpm error object on stdout with exit 1 is a failure, not an outdated package" {
	mkdir -p "$PROJECT/stub-bin"
	cat >"$PROJECT/stub-bin/pnpm" <<'STUB'
#!/usr/bin/env bash
case "$1" in
outdated) printf '%s' '{"error":{"code":"ERR_PNPM_OUTDATED_REGISTRY_ERROR","message":"Failed to fetch metadata for \"left-pad\""}}'; exit 1 ;;
ls) printf '%s' '[]' ;;
esac
STUB
	chmod +x "$PROJECT/stub-bin/pnpm"
	run --separate-stderr env -u NODE_OPTIONS PATH="$PROJECT/stub-bin:$PATH" node "$SCRIPTS/outdated-direct.mjs"
	[ "$status" -eq 1 ]
	[[ "$stderr" == *"ERR_PNPM_OUTDATED_REGISTRY_ERROR"*"Failed to fetch metadata"* ]]
	[[ "$stderr" != *"0 pinned directly"* ]]
}

@test "stale-edges: a tool-closure copy this repository also imports tells it to raise its range" {
	local root="$BATS_TEST_TMPDIR/both"
	mkdir -p "$root"
	awk '{ print } /^    devDependencies:$/ { print "      '"'"'@effected/changesets'"'"':\n        specifier: ^0.18.0\n        version: 0.18.0(effect@4.2.1)" }' \
		"$STALE_FIXTURES/tool-closure.yaml" >"$root/pnpm-lock.yaml"
	_catalog_plugin "$root"
	run node "$SCRIPTS/stale-edges.mjs" "$root/pnpm-lock.yaml"
	[ "$status" -eq 2 ]
	[[ "$output" == *"@effected/changesets@0.18.0 -> @effected/glob@0.26.1  (tool-closure copy, off the catalog's ^0.23.0; this repository's own range pulls it: raise it; it is also inside @savvy-web/silk's closure)"* ]]
	[[ "$output" != *"harmless"* ]]
	[[ "$output" != *'"@effected/changesets>'* ]]
}

@test "stale-edges: --own drops the splits inside tools and exits 0 when none is left" {
	# split.yaml's importer and a kit parent pull stale copies: --own keeps the importer's edge and drops the tools'.
	run node "$SCRIPTS/stale-edges.mjs" --own "$STALE_FIXTURES/split.yaml"
	[ "$status" -eq 2 ]
	[[ "$output" == *". (importer) -> @effected/walker@0.27.0  (raise this repository's range)"* ]]
	[[ "$output" != *"rolldown-pnpm-config@"* ]]
	[[ "$output" != *"@vitest-agent/plugin@"* ]]
	[[ "$output" == *"overrides: none"* ]]
	# Without the importer's own stale range, every split left is a tool's.
	local file="$BATS_TEST_TMPDIR/tools-only.yaml"
	awk '/^importers:/ { skip = 1; print "importers:\n\n  .: {}\n"; next } /^[^ ]/ { skip = 0 } !skip { print }' "$STALE_FIXTURES/split.yaml" >"$file"
	# Control: the splits are still there.
	run node "$SCRIPTS/stale-edges.mjs" "$file"
	[ "$status" -eq 2 ]
	run node "$SCRIPTS/stale-edges.mjs" --own "$file"
	[ "$status" -eq 0 ] || { echo "$output" >&2; return 1; }
	[[ "$output" == *"split only inside published tools' closures: @effected/npm, @effected/walker"* ]]
}

@test "stale-edges: --own keeps a deduped kit parent this repository reaches" {
	run node "$SCRIPTS/stale-edges.mjs" --own --json "$STALE_FIXTURES/deduped.yaml"
	[ "$status" -eq 2 ]
	[[ "$output" == *'"@effected/bun>@effected/npm": "0.38.1"'* ]]
}

@test "stale-edges: --help states that it runs the catalog plugin installed beside the lockfile" {
	run node "$SCRIPTS/stale-edges.mjs" --help
	[ "$status" -eq 0 ]
	[[ "$output" == *"node_modules/.pnpm-config/@effected/pnpm-plugin-effected"* ]]
	[[ "$output" == *"only a lockfile whose installation you trust"* ]]
}
