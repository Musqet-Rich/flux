#!/bin/sh
# The starter: what `fluxd` is once it is installed, both as typed and for the service. It starts the
# version in force, and it can go back to the one before without any code of either. An update never
# replaces it, so it relies on nothing but the file `in-force` and the names of the folders beside it
# (docs/architecture.md, "The installed program"). It counts nothing and never goes back by itself.
set -u

# Its own tools come from the system, whatever is first on the PATH that fluxd is to get.
given=${PATH-}
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
label=me.fluxagent.fluxd
# In bytes. fluxd holds to the same while it runs (output-file.ts).
most_output=1000000

say() {
  printf 'fluxd: %s\n' "$1" >&2
}

fail() {
  say "$1"
  exit 1
}

# Where it lies itself, also if it was called through a link.
self=$0
while [ -L "$self" ]; do
  to=$(readlink "$self")
  case $to in
  /*) self=$to ;;
  *) self=$(dirname "$self")/$to ;;
  esac
done
program=$(CDPATH='' cd -P "$(dirname "$self")" && pwd -P) || exit 1

# Each becomes part of a path, so only what a version is made of.
is_version() {
  case $1 in
  [!0-9]* | *[!0-9rc.-]* | '') return 1 ;;
  esac
}

# Three numbers.
is_node_version() {
  case $1 in
  *[!0-9.]* | *.*.*.* | .* | *. | *..*) return 1 ;;
  *.*.*) return 0 ;;
  esac
  return 1
}

# Sets `current`, `before` and the lowest Node of each. Whatever is not as it should be stays empty.
read_in_force() {
  current='' current_node='' before='' before_node=''
  [ -r "$program/in-force" ] || return 0
  while read -r name version node _ || [ -n "$name" ]; do
    is_version "$version" && is_node_version "$node" || continue
    case $name in
    current) current=$version current_node=$node ;;
    before) before=$version before_node=$node ;;
    esac
  done <"$program/in-force"
}

# Whether the first version is the second one or a later one.
is_not_older() {
  IFS=.
  # shellcheck disable=SC2086
  set -- $1 $2
  unset IFS
  [ "$1" -ne "$4" ] && { [ "$1" -gt "$4" ]; return; }
  [ "$2" -ne "$5" ] && { [ "$2" -gt "$5" ]; return; }
  [ "$3" -ge "$6" ]
}

# Sets `node` to one that is at least of version $1. It is looked for at each start, so that no path is
# written down that an update of Node takes away: first on the PATH, then where the usual tools put it.
# A part of the PATH that depends on the folder one is in is passed over.
find_node() {
  lowest=$1 node='' real_node='' older=''
  question='process.versions.node + " " + process.execPath'
  set -f
  IFS=:
  # shellcheck disable=SC2086
  set -- $given
  unset IFS
  set +f
  for folder in "$@" /opt/homebrew/bin /usr/local/bin "${HOME-}/.volta/bin" \
    "${HOME-}/.local/share/fnm/aliases/default/bin" "${HOME-}/.local/share/mise/shims" \
    "${HOME-}/.asdf/shims" "${HOME-}"/.nvm/versions/node/*/bin; do
    case $folder in
    /*) ;;
    *) continue ;;
    esac
    [ -f "$folder/node" ] && [ -x "$folder/node" ] || continue
    # Asked in no folder of somebody's, as some tools choose by the one they are in.
    answer=$(cd / && PATH=$given "$folder/node" -p "$question" 2>/dev/null </dev/null) || continue
    has=${answer%%[ -]*}
    is_node_version "$has" || continue
    if is_not_older "$has" "$lowest"; then
      node=$folder/node real_node=$node
      # What such a tool puts in the place of Node may only pass on what it is given, and no signal. So
      # it is Node itself that is started.
      case ${answer#* } in
      /*) [ -x "${answer#* }" ] && real_node=${answer#* } ;;
      esac
      return 0
    fi
    [ -n "$older" ] || older="$folder/node is $has"
  done
  return 1
}

# For version $1, which needs $2.
need_node() {
  find_node "$2" && return
  if [ -n "$older" ]; then
    fail "fluxd $1 needs Node $2 or later, and $older. Update Node, then try again."
  fi
  fail "fluxd $1 needs Node $2 or later, and none was found on the PATH or where it is usually installed. Install Node, then try again."
}

# The service has no terminal, so what is said goes to a file that only this user can read. Only as
# launchd starts it: that has been to `service install`, which looked at the folder.
to_output_file() {
  [ "${XPC_SERVICE_NAME-}" = "$label" ] || return 0
  folder=${FLUXD_DATA:-${HOME-}/.fluxd}
  file=$folder/fluxd-output.txt
  {
    (umask 077 && mkdir -p "$folder")
    if [ -f "$file" ] && [ $(($(wc -c <"$file"))) -gt "$most_output" ]; then
      mv -f "$file" "$folder/fluxd-output.before.txt"
    fi
    (umask 077 && : >>"$file") && chmod 600 "$file"
  } 2>/dev/null || return
  exec >>"$file" 2>&1
  printf '%s starting fluxd %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$current"
}

# When process $1 started, in a form that is part of a name, the same for all who ask.
start_of() {
  begun=$(LC_ALL=C TZ=UTC0 ps -o lstart= -p "$1" 2>/dev/null | tr -cs 'A-Za-z0-9' _)
  printf '%s' "${begun%_}"
}

# For whoever finds the lock of process $1. Loading an update takes as long as the network needs, but it
# ends with its fluxd. launchd starts that one again at once, and the way to do that is `service install`.
refuse_busy() {
  busy='an update or another way back is under way, so nothing was changed. Loading an update can take up to 15 minutes. Wait for it, or'
  if /bin/launchctl print "gui/$(id -u)/$label" 2>/dev/null | grep -Eq "^.pid = $1\$"; then
    fail "$busy start the service again, which ends the update: fluxd service install. Then type this again."
  fi
  fail "$busy stop fluxd first, then type this again."
}

# Sees to it that nobody else changes what is installed at the same time. An update does the same
# (program-lock.ts, which says why this is enough): first a file named after the own process, then the
# look for others. What a killed one left is taken away.
take_lock() {
  own_start=$(start_of $$)
  [ -n "$own_start" ] || fail 'ps does not work here, so nothing was changed.'
  lock=$program/.lock-$$-$own_start
  trap 'rm -f "$lock"' EXIT
  trap 'exit 1' HUP INT TERM
  (umask 077 && : >"$lock") 2>/dev/null || fail "$program cannot be written, so nothing was changed."
  for other in "$program"/.lock-*-*; do
    [ "$other" != "$lock" ] || continue
    started=${other##*/.lock-}
    pid=${started%%-*}
    started=${started#*-}
    case $pid in
    '' | *[!0-9]*) continue ;;
    esac
    if kill -0 "$pid" 2>/dev/null; then
      runs_since=$(start_of "$pid")
      if [ -z "$runs_since" ] || [ "$runs_since" = "$started" ]; then
        refuse_busy "$pid"
      fi
    fi
    rm -f "$other"
  done
}

go_back() {
  if [ -n "${FLUXD_SESSION-}${FLUX_SESSION-}" ]; then
    fail 'an agent cannot take fluxd back. Type this in a terminal of your own.'
  fi
  take_lock
  # Somebody may have changed it until now.
  read_in_force
  [ -n "$before" ] || fail "there is no version from before to go back to${current:+; $current is the only one}."
  [ -f "$program/versions/$before/fluxd.mjs" ] ||
    fail "version $before is not there any more, so nothing was changed."
  new=$program/in-force.new
  if ! { write_new && mv -f "$new" "$program/in-force"; } 2>/dev/null; then
    rm -f "$new" 2>/dev/null
    fail "$program/in-force could not be written, so nothing was changed. Is the disk full?"
  fi
  printf 'fluxd %s is in force again%s.\n' "$before" "${current:+, in place of $current}"
  tell_service
}

# Writes `new`, and succeeds only if it is there whole and on the drive. Lines that it does not know stay
# as they are.
write_new() {
  wanted="current $before $before_node"
  {
    printf '%s\n' "$wanted" && {
      grep -Ev '^(current|before)( |$)' "$program/in-force"
      # 1 is that there is no other line.
      [ $? -le 1 ]
    }
  } >"$new" || return 1
  sync
  read -r first <"$new" && [ "$first" = "$wanted" ]
}

# There is one service for each user, and it may be that of another installed fluxd. Only its own is
# asked to end, which is the one whose file names this very starter.
is_own_file() {
  escaped=$(printf '%s' "$program/fluxd" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')
  grep -Fq "<string>$escaped</string>" "$plist" 2>/dev/null
}

# That file can also be left over from before another fluxd took its place. launchd says in `state` which
# file the service came from. If it does not, nothing speaks against it.
is_from_file() {
  from=$(printf '%s\n' "$state" | sed -n '/^.path = /{s///p;q;}')
  # shellcheck disable=SC3013
  [ -z "$from" ] || [ "$from" = "$plist" ] || [ "$from" -ef "$plist" ]
}

not_own() {
  printf 'If a fluxd of this program runs, stop it and start it again.\n'
}

tell_service() {
  plist=${HOME-}/Library/LaunchAgents/$label.plist
  if ! is_own_file; then
    not_own
    return
  fi
  service=gui/$(id -u)/$label
  if ! state=$(/bin/launchctl print "$service" 2>/dev/null); then
    printf 'The service is stopped. To start it: fluxd service install\n'
    return
  fi
  if ! is_from_file; then
    not_own
    return
  fi
  # If it is down at this moment, there is nothing to end, and launchd starts it again by itself.
  if /bin/launchctl kill SIGTERM "$service" >/dev/null 2>&1 ||
    ! printf '%s\n' "$state" | grep -Eq '^.pid = '; then
    printf 'The service goes on with it in a few seconds.\n'
    return
  fi
  printf 'The service could not be told to end, so it still runs the other version. To start it again: fluxd service install\n'
}

read_in_force
case "$# ${1-} ${2-}" in
'2 update --back')
  go_back
  exit
  ;;
'2 service run') to_output_file ;;
'4 service node')
  # For an update, before the version $3 is in force. It runs that Node itself, as a start does.
  is_version "$3" && is_node_version "$4" || fail 'that is no version.'
  need_node "$3" "$4"
  printf '%s\n' "$real_node"
  exit
  ;;
esac
if [ "$# ${1-} ${2-}" = '2 service node' ]; then
  # For `fluxd service status`, which asks with the PATH of the service. 2 is that nobody knows which
  # Node it takes.
  [ -n "$current" ] || exit 2
  need_node "$current" "$current_node"
  printf '%s\n' "$node"
  exit
fi
[ -n "$current" ] || fail "$program/in-force does not say which version to run. Install fluxd again."
file=$program/versions/$current/fluxd.mjs
[ -f "$file" ] || fail "version $current is in force, but $file is not there. Install fluxd again."
need_node "$current" "$current_node"
PATH=$given
export PATH
exec "$real_node" "$file" "$@"
