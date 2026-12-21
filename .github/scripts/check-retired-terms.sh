#!/bin/sh
# No retired role name and no master/slave term outside docs/adr/ (ADR 0063 § 1): the roles are
# Director, Lead and Builder, and past ADRs keep the names they were written with. A retired
# name left in a prompt, an error text or a doc tells an agent or the operator about a role
# that no longer exists. Run by `pnpm run check`.
#
#   check-retired-terms.sh        the repo's tracked files
#   check-retired-terms.sh DIR    every file under DIR (the test)
#
# Matched, case aside: `marshal` and `captain` anywhere in a word, and `general`, `master` and
# `slave` as words or camelCase parts, first or later. Skipped: docs/adr/, the daemon's captured
# fixtures (*.jsonl, never hand-edited), the fonts' OFL licence texts, binary files, this script
# and its test, the `general-purpose` subagent type, a git `/master` ref, and the manual's one
# line in "Changes in 2.0" that names the old roles.
#
# No dependencies beyond POSIX sh (awk, grep, find, git when run on the repo).
set -eu
here=$(cd "$(dirname "$0")" && pwd)
if [ $# -gt 0 ]; then
  cd "$1"
  files=$(find . -type f | sed 's|^\./||')
else
  cd "$here/../.."
  files=$(git -c core.quotePath=off ls-files)
fi

list=$(printf '%s\n' "$files" | grep -v -E \
  -e '^docs/adr/' \
  -e '^apps/daemon/test/fixtures/.*\.jsonl$' \
  -e '^apps/pwa/public/fonts/[^/]*-OFL\.txt$' \
  -e '^\.github/scripts/(check|test)-retired-terms\.sh$' || true)
[ -n "$list" ] || exit 0

# Text files only (grep -I passes over binaries), each named once, handed to awk NUL-separated so
# a name with a space or a quote is one file.
printf '%s\n' "$list" | while IFS= read -r f; do
  [ -f "$f" ] && grep -I -q '' "$f" && printf '%s\n' "$f"
done | tr '\n' '\000' | {
  found=$(xargs -0 awk '
    {
      line = $0
      if (FILENAME ~ /(^|\/)help\/manual\.ts$/ && index(line, "- The roles field marshal, general and captain are now ") == 1) next
      l = tolower(line)
      gsub(/general-purpose/, "", l)
      gsub(/\/master([^a-z]|$)/, " ", l)
      camel = line
      gsub(/general-purpose/, "", camel)
      bad = l ~ /marshal|captain/ ||
        l ~ /(^|[^a-z])(generals?|masters?|slaves?)([^a-z]|$)/ ||
        camel ~ /[a-z](Generals?|Masters?|Slaves?)([^a-z]|$)/ ||
        camel ~ /(^|[^A-Za-z])([Gg]enerals?|[Mm]asters?|[Ss]laves?)[A-Z]/
      if (bad) print FILENAME ":" FNR ": " line
    }
  ')
  if [ -n "$found" ]; then
    echo "check-retired-terms: a retired role name or a master/slave term outside docs/adr/ (ADR 0063 § 1); say Director, Lead or Builder:" >&2
    printf '%s\n' "$found" >&2
    exit 1
  fi
}
