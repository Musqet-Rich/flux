#!/bin/sh
# Every ADR number is used once (friction Mac 1): parallel lanes each took the next free number
# on main and two ADRs shared one. Fails when two files in the ADR directory share a number, or
# its README table lists a number twice or misses a file's. Claiming a number before writing the
# ADR is scripts/adr-next.sh's (docs/adr/README.md § Numbers). Run by `pnpm run check`.
#
#   check-adr-numbers.sh        docs/adr
#   check-adr-numbers.sh DIR    a given directory (the test)
#
# No dependencies beyond POSIX sh (ls, sed, sort, uniq, grep).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
dir=${1:-"$here/../../docs/adr"}

files=$(ls "$dir" | sed -n 's/^\([0-9]\{4\}\)-.*\.md$/\1/p' | sort)
rows=$(sed -n 's/^| \([0-9]\{4\}\) |.*/\1/p' "$dir/README.md" | sort)
bad=0

twice=$(printf '%s\n' "$files" | uniq -d)
if [ -n "$twice" ]; then
  for n in $twice; do
    echo "check-adr-numbers: ADR $n is used by more than one file:" >&2
    ls "$dir" | grep "^$n-" | sed 's/^/  /' >&2
  done
  bad=1
fi
listed=$(printf '%s\n' "$rows" | uniq -d)
if [ -n "$listed" ]; then
  echo "check-adr-numbers: the README lists $(echo $listed) more than once" >&2
  bad=1
fi
for n in $(printf '%s\n' "$files" | uniq); do
  if ! printf '%s\n' "$rows" | grep -qx "$n"; then
    echo "check-adr-numbers: ADR $n has no row in the README table" >&2
    bad=1
  fi
done
exit $bad
