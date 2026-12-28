#!/bin/sh
# Prints the next free ADR number (docs/adr/README.md § Numbers, friction Mac 1): one past the
# highest taken on origin/main or origin/v3 or by an ADR file in any open pull request, so two lanes writing
# ADRs at once do not take the same one. It lists the open PRs' claims first. A number is
# claimed by pushing its file (a stub with the title is enough) and opening the PR, draft or not,
# before the ADR is written. Needs git and an authenticated gh.
#
#   sh scripts/adr-next.sh
set -eu
cd "$(dirname "$0")/.."
git fetch --quiet origin
# Both branches: V2's fixes on main and V3 share one run of numbers (ADR 0065).
taken=$({ git ls-tree --name-only origin/main docs/adr/; git ls-tree --name-only origin/v3 docs/adr/; } | sed -n 's|^docs/adr/\([0-9]\{4\}\)-.*\.md$|\1|p')
# `files` lists at most 100 per PR and `--limit` 200 open PRs, so an ADR in a PR touching more
# files may be missed: claim it in its own small PR, or keep the claiming PR under 100 files.
claims=$(gh pr list --state open --limit 200 --json number,files \
  --jq '.[] | .number as $n | .files[].path
    | select(test("^docs/adr/[0-9]{4}-.*\\.md$")) | "\(.[9:13]) #\($n) \(.)"')
if [ -n "$claims" ]; then
  echo 'Claimed by open PRs:' >&2
  printf '%s\n' "$claims" | sed 's/^/  /' >&2
fi
top=$(printf '%s\n%s\n' "$taken" "$(printf '%s\n' "$claims" | cut -d' ' -f1)" | grep -E '^[0-9]{4}$' |
  sort -n | tail -1)
# Without leading zeros, which sh arithmetic would read as octal.
n=$(printf '%s\n' "$top" | sed 's/^0*//')
printf '%04d\n' $((${n:-0} + 1))
