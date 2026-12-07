#!/bin/sh
# Table test for check-adr-numbers.sh over throwaway directories. Run from anywhere; also run by
# the ci.yml "hooks" job. POSIX sh only.
set -u
here=$(cd "$(dirname "$0")" && pwd)
# Run through `sh`, as `pnpm run check` does, so the exec bit does not matter and each case tests
# the script's logic.
check="$here/check-adr-numbers.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fail=0
run() {
  expect=$1; name=$2; shift 2
  if "$@" >/dev/null 2>&1; then got=ok; else got=bad; fi
  if [ "$got" = "$expect" ]; then printf '  pass  %-4s %s\n' "$expect" "$name"
  else printf '  FAIL  want %s got %s: %s\n' "$expect" "$got" "$name"; fail=1; fi
}

# A directory with the given ADR files and README rows.
adrs() {
  d="$tmp/$1"; shift
  mkdir -p "$d"
  {
    echo '| #    | title | status |'
    echo '| ---- | ----- | ------ |'
  } >"$d/README.md"
  for f in "$@"; do
    case $f in
      row:*) echo "| ${f#row:} | t | accepted |" >>"$d/README.md" ;;
      *) echo '# t' >"$d/$f" ;;
    esac
  done
  echo "$d"
}

run ok 'each number once, each with its row' \
  sh "$check" "$(adrs good 0001-a.md 0002-b.md row:0001 row:0002)"
run bad 'two files share a number' \
  sh "$check" "$(adrs twice 0001-a.md 0002-b.md 0002-c.md row:0001 row:0002)"
run bad 'the README lists a number twice' \
  sh "$check" "$(adrs rows 0001-a.md row:0001 row:0001)"
run bad 'a file with no README row' \
  sh "$check" "$(adrs norow 0001-a.md 0002-b.md row:0001)"
run ok 'a gap in the numbers is fine' \
  sh "$check" "$(adrs gap 0001-a.md 0004-b.md row:0001 row:0004)"

exit $fail
