#!/bin/sh
# Table test for check-retired-terms.sh over throwaway trees. Run from anywhere; also run by the
# ci.yml "hooks" job. POSIX sh only.
set -u
here=$(cd "$(dirname "$0")" && pwd)
check="$here/check-retired-terms.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fail=0
n=0
# case EXPECT NAME PATH TEXT: a tree with a clean file and PATH holding TEXT.
case_() {
  expect=$1; name=$2; path=$3; text=$4
  n=$((n + 1)); dir="$tmp/$n"
  mkdir -p "$dir/src" "$(dirname "$dir/$path")"
  printf '%s\n' 'The Director opens Leads; a Lead opens Builders.' >"$dir/src/clean.ts"
  printf '%s\n' "$text" >"$dir/$path"
  if sh "$check" "$dir" >/dev/null 2>&1; then got=ok; else got=bad; fi
  if [ "$got" = "$expect" ]; then printf '  pass  %-4s %s\n' "$expect" "$name"
  else printf '  FAIL  want %s got %s: %s\n' "$expect" "$got" "$name"; fail=1; fi
}

case_ ok  'the new role names'                 src/a.ts     'You are a Lead under the Director.'
case_ bad 'field marshal in a prompt'          src/a.ts     "'You are the field marshal.'"
case_ bad 'marshal in a file name word'        src/a.ts     "import { x } from './marshal-phone.ts';"
case_ bad 'camelCase marshal'                  src/a.ts     'const isMarshal = true;'
case_ bad 'a captain in a doc'                 docs/a.md    'A captain opens the PR.'
case_ bad 'Captains in a heading'              README.md    '## Captains'
case_ bad 'a general in an error text'         src/a.ts     "'a general opens captains only'"
case_ bad 'Generals plural'                    docs/a.md    'Generals fold.'
case_ bad 'camelCase general'                  src/a.ts     'const isGeneral = false;'
case_ bad 'general first in camelCase'         src/a.ts     'const generalId = 1;'
case_ bad 'a PascalCase general'               src/a.ts     'class GeneralView {}'
case_ bad 'master first in camelCase'          src/a.ts     'const masterKey = 1;'
case_ bad 'slave first in camelCase'           src/a.ts     'slaveNode();'
case_ bad 'a /masters path is not a git ref'   docs/a.md    'see /masters for the list'
case_ bad 'a term right after a /master ref'      src/a.ts     'see origin/master master copy'
case_ bad 'a file name with a space'           'docs/a b.md' 'A captain opens the PR.'
case_ bad "a file name with a quote"           "docs/it's.md" 'A captain opens the PR.'
case_ bad 'a jsonl outside the fixtures'       src/a.jsonl  '{"text":"field marshal"}'
case_ bad 'master as a word'                   docs/a.md    'the master process'
case_ bad 'slave as a word'                    docs/a.md    'a slave replica'
case_ bad 'sqlite_master'                      src/a.ts     'SELECT name FROM sqlite_master'
case_ ok  'general-purpose subagent type'      src/a.ts     "subagent_type: 'general-purpose'"
case_ ok  'generally and generate'             src/a.ts     'It generally runs generate().'
case_ ok  'a git /master ref'                  src/a.ts     'refs/remotes/origin/master'
case_ ok  'mastery is a different word'        docs/a.md    'mastery of the tools'
case_ ok  'past ADRs keep their names'         docs/adr/0042-x.md 'the field marshal and its generals'
case_ ok  'captured fixtures'                  apps/daemon/test/fixtures/claude/x.jsonl '{"text":"field marshal"}'
case_ bad 'a fixture readme is checked'        apps/daemon/test/fixtures/claude/README.md 'routing pi captains'
case_ ok  'a font licence'                     apps/pwa/public/fonts/inter-OFL.txt 'the master copy, in general'
case_ bad 'a licence-like file elsewhere'      apps/pwa/public/inter-OFL.txt 'the master copy'
case_ ok  "the manual's changes line"          apps/daemon/src/help/manual.ts '- The roles field marshal, general and captain are now Director, Lead and Builder.'
case_ bad 'another manual line'                apps/daemon/src/help/manual.ts 'Ask the field marshal.'

# A binary file is passed over.
n=$((n + 1)); dir="$tmp/$n"; mkdir -p "$dir"
printf 'captain\000\001' >"$dir/icon.png"
if sh "$check" "$dir" >/dev/null 2>&1; then printf '  pass  ok   a binary file\n'
else printf '  FAIL  want ok got bad: a binary file\n'; fail=1; fi

# The repo itself is clean.
if sh "$check" >/dev/null 2>&1; then printf '  pass  ok   the repo\n'
else printf '  FAIL  want ok got bad: the repo\n'; fail=1; fi
exit $fail
