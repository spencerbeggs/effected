#!/usr/bin/env bash
# Runs the bats suites and ends with a summary the tail of the output shows (#1487).
#
# Bats prints TAP: one `ok` or `not ok` line per test as it finishes, and no summary. A failure early in a long run
# scrolled off whatever tail a task view or a truncated log kept, which then showed only `ok` lines and pnpm's
# ELIFECYCLE line. This wrapper repeats every `not ok` line and the counts after the run, and exits with bats' own
# status, so the last lines always say whether and what failed.
#
# On a runner whose checkout left the submodules out, it fetches the vendored source first: the skill anchor suite reads
# it. With GNU parallel on the PATH the files run side by side, the tests inside one still in order; without it, or with
# the parallel of moreutils, which bats cannot drive, one after another.
#
# BATS overrides the bats command, for the wrapper's own test, and turns both of those off. Arguments, when given, are
# the paths to run in place of plugin/__test__.
set -u -o pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
log=$(mktemp "${TMPDIR:-/tmp}/effected-bats.XXXXXX")
trap 'rm -f "$log"' EXIT

cd "$root" || exit 1
jobs=()
if [ -z "${BATS:-}" ]; then
	if [ -n "${CI:-}" ] && [ ! -f .repos/effect/packages/effect/src/Effect.ts ]; then
		pnpm savvy repos sync || exit 1
	fi
	if parallel --version 2>/dev/null | grep -q '^GNU parallel'; then
		# Shell tests mostly wait on what they start, so two files for each CPU.
		jobs=(--jobs "$(($(getconf _NPROCESSORS_ONLN) * 2))" --no-parallelize-within-files)
	fi
fi
# The odd expansion is for macOS' bash 3.2, where an empty array under `set -u` is an error.
"${BATS:-bats}" ${jobs[@]+"${jobs[@]}"} --recursive "${@:-plugin/__test__}" < /dev/null 2>&1 | tee "$log"
status=${PIPESTATUS[0]}

passed=$(grep -c '^ok ' "$log")
failed=$(grep -c '^not ok ' "$log")

echo
echo "bats: $((passed + failed)) tests, $passed passed, $failed failed (exit $status)"
if [ "$failed" -gt 0 ]; then
	echo "failed:"
	grep '^not ok ' "$log" | sed 's/^/  /'
fi
if [ "$status" -ne 0 ] && [ "$failed" -eq 0 ]; then
	echo "bats exited $status with no failing test line: a suite failed to load or a setup_file failed; read the output above"
fi
if [ "$status" -eq 0 ] && [ "$failed" -gt 0 ]; then
	# Never report success over a failing line.
	status=1
fi
exit "$status"
