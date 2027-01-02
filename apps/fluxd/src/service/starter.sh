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
# The same, of what a version says when it is asked.
most_shown=100000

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

# Sets `current`, `before`, the lowest Node of each, and `back`, which is the version that it went back from. Whatever is not as it should be stays empty.
read_in_force() {
  current='' current_node='' before='' before_node='' back=''
  [ -r "$program/in-force" ] || return 0
  while read -r name version node _ || [ -n "$name" ]; do
    is_version "$version" || continue
    [ "$name" != back ] || back=$version
    is_node_version "$node" || continue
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

# Whether the service is one of systemd, as on Linux, and not of launchd. systemd makes this folder when it
# starts the computer. By this name a version knows that its starter does this (about-service.ts).
has_systemd() {
  [ -d /run/systemd/system ]
}

# Asks the systemd of this user. Not each shell has the variable by which it is found (ask-systemd.ts).
ask_systemd() {
  (
    folder=/run/user/$(id -u)
    if [ -d "$folder" ]; then
      XDG_RUNTIME_DIR=$folder
      export XDG_RUNTIME_DIR
    fi
    LC_ALL=C /bin/systemctl --user "$@" 2>/dev/null
  )
}

# Sets `state` to what the system says of the service of this name. Fails if launchd has none, or if systemd
# does not answer.
read_state() {
  if has_systemd; then
    state=$(ask_systemd show "$label.service" --property=ActiveState,MainPID,FragmentPath)
  else
    state=$(/bin/launchctl print "gui/$(id -u)/$label" 2>/dev/null)
  fi
}

# The process of the service by `state`. Nothing if it is down.
state_pid() {
  printf '%s\n' "$state" | sed -n -e '/^.pid = [0-9]*$/{s/^.pid = //p;q;}' -e '/^MainPID=[1-9]/{s/^MainPID=//p;q;}'
}

# For whoever finds the lock of process $1. Loading an update takes as long as the network needs, but it
# ends with its fluxd. The system starts that one again at once, and the way to do that is `service install`.
refuse_busy() {
  busy='an update or another way back is under way, so nothing was changed. Loading an update can take up to 15 minutes. Wait for it, or'
  if read_state && [ "$(state_pid)" = "$1" ]; then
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
  trap 'rm -f "$lock" "$program/about-back.new" 2>/dev/null' EXIT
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
  if [ -z "$before" ]; then
    nothing_before
    return
  fi
  [ -f "$program/versions/$before/fluxd.mjs" ] ||
    fail "version $before is not there any more, so nothing was changed."
  if ! is_whole "$before"; then
    fail "version $before is not as it was when it was installed ($wrong), so nothing was changed.${current:+ $current stays in force.}"
  fi
  # Ahead of the switch, as a service that crashes again and again could have started it right after.
  ask_about "$before" "$before_node"
  new=$program/in-force.new
  if ! { write_new && mv -f "$new" "$program/in-force"; } 2>/dev/null; then
    rm -f "$new" 2>/dev/null
    fail "$program/in-force could not be written, so nothing was changed. Is the disk full?"
  fi
  printf 'fluxd %s is in force again%s.\n' "$before" "${current:+, in place of $current}"
  [ -n "$tool" ] ||
    printf 'Whether its files are as they were could not be looked at, as there is neither sha256sum nor shasum here.\n'
  [ -z "$about" ] || printf '%s\n' "$about"
  tell_service
}

# It can also be that one was cut off between the switch and telling the service.
nothing_before() {
  if runs_another; then
    printf 'fluxd %s is in force already, but the service still ran another version.\n' "$current"
    tell_service
    return
  fi
  if [ -n "$current" ] && [ -n "$back" ]; then
    fail "$current is in force, and it was gone back to from $back already, so nothing was changed. If the other one still runs, stop it and start fluxd again. To go on to a newer version: fluxd update"
  fi
  fail "there is no version from before to go back to, so nothing was changed.${current:+ $current stays in force.}"
}

# Sets `tool` to what gives the sha256 of a file here, or to nothing.
find_sum_tool() {
  tool=''
  if command -v sha256sum >/dev/null; then
    tool=sha256sum
  elif command -v shasum >/dev/null; then
    tool='shasum -a 256'
  fi
}

# From the input, so that no odd sign in a path changes what is said. Nothing if it cannot be read.
sum_of() {
  # shellcheck disable=SC2086
  sum=$({ $tool <"$1"; } 2>/dev/null) || sum=''
  sum=${sum%% *}
}

# Whether version $1 has all files that its manifest names, as it names them. Otherwise `wrong` is the
# first that is not so. The signature was looked at when the version was put there, and a script cannot do
# that again. It tells a damaged folder, and not one that somebody changed on purpose with its manifest.
is_whole() {
  folder=$program/versions/$1 wrong=manifest.json has_program=''
  [ -f "$folder/manifest.json" ] || return 1
  find_sum_tool
  # Nothing that is looked for has a space in it. Then each file is on a line of its own.
  parts=$(tr -d ' \t\r\n' <"$folder/manifest.json" | tr '{' '\n')
  case $parts in
  *'"version":"'"$1"'"'*) ;;
  *) return 1 ;;
  esac
  set -f
  for part in $parts; do
    case $part in
    *'"name":"'*'"sha256":"'* | *'"sha256":"'*'"name":"'*) ;;
    *) continue ;;
    esac
    name=${part#*'"name":"'} name=${name%%\"*}
    hash=${part#*'"sha256":"'} hash=${hash%%\"*}
    case $name in
    *[!a-z0-9.-]* | .* | '') return 1 ;;
    fluxd.mjs) has_program=yes ;;
    esac
    wrong=$name
    [ -f "$folder/$name" ] || return 1
    if [ -n "$tool" ]; then
      sum_of "$folder/$name"
      [ -n "$sum" ] && [ "$sum" = "$hash" ] || return 1
    fi
    wrong=manifest.json
  done
  set +f
  [ -n "$has_program" ]
}

# Ends process $1 and all that it started. Those are looked for first, as nothing says it of them later.
end_all() {
  below=$(ps -A -o pid= -o ppid= 2>/dev/null | awk -v top="$1" '
    { from[$1] = $2 }
    END {
      for (one in from) {
        up = one
        for (steps = 0; steps < 100 && up != top && up in from; steps++) up = from[up]
        if (up == top && one != top) print one
      }
    }')
  # shellcheck disable=SC2086
  kill -9 "$1" $below 2>/dev/null
}

# Sets `about` to what version $1, which needs Node $2, says will become of the data. Going back never depends
# on it: it may have no Node, not know the question, crash or hang. So the limit is around all of it, the look
# for a Node too. The answer goes to a file, as one waits for a pipe until the last that has it open is gone.
ask_about() {
  asked_file=$program/about-back.new
  rm -f "$asked_file" 2>/dev/null
  (
    # It names members, so nobody else can read it from the moment that it is there.
    umask 077
    exec >"$asked_file" || exit 1
    # Many times what is shown. It is there so that nothing fills the disk.
    ulimit -f 100000
    find_node "$2" && cd / || exit 1
    PATH=$given
    exec "$real_node" "$program/versions/$1/fluxd.mjs" update about-back
  ) >/dev/null 2>&1 </dev/null &
  asked=$!
  (sleep 10 && end_all "$asked") >/dev/null 2>&1 </dev/null &
  timer=$!
  if wait "$asked" 2>/dev/null; then
    about=$(shown "$asked_file")
  else
    about="fluxd $1 did not say what becomes of the data. If that is of a later format, its next start puts back the box that was set aside, or says why it cannot start. The members of that box are as they were then, so one that was removed since may be in again: fluxd members"
  fi
  end_all "$timer"
  wait "$timer" 2>/dev/null
  rm -f "$asked_file" 2>/dev/null
}

# What is in file $1, for a terminal: whole lines up to a limit, and nothing that steers it.
shown() {
  if [ $(($(wc -c <"$1"))) -le "$most_shown" ]; then
    cat "$1"
  else
    head -c "$most_shown" "$1" | sed '$d'
    printf 'There is more, which is not shown here.\n'
  fi | LC_ALL=C tr -d '\000-\011\013-\037\177'
}

# Writes `new`, and succeeds only if it is there whole and on the drive. `back` tells the version that it goes
# to that somebody went back, and from which (went-back.ts). Lines that it does not know stay
# as they are.
write_new() {
  wanted="current $before $before_node"
  {
    printf '%s\n' "$wanted" && { [ -z "$current" ] || printf 'back %s\n' "$current"; } && {
      grep -Ev '^(current|before|back)( |$)' "$program/in-force"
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
  if has_systemd; then
    # As unit-file.ts writes it, which never changes.
    escaped=$(printf '%s' "$program/fluxd" | sed 's/%/%%/g')
    grep -Fxq "ExecStart=\"$escaped\" service run" "$its_file" 2>/dev/null
    return
  fi
  escaped=$(printf '%s' "$program/fluxd" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g')
  grep -Fq "<string>$escaped</string>" "$its_file" 2>/dev/null
}

# That file can also be left over from before another fluxd took its place. The system says in `state` which
# file the service came from. If it does not, nothing speaks against it.
is_from_file() {
  from=$(printf '%s\n' "$state" | sed -n -e '/^.path = /{s///p;q;}' -e '/^FragmentPath=/{s///p;q;}')
  # shellcheck disable=SC3013
  [ -z "$from" ] || [ "$from" = "$its_file" ] || [ "$from" -ef "$its_file" ]
}

# Sets `whose` to `own`, `stopped`, `other` or `unknown`, and `state` to what the system says of its own.
look_at_service() {
  its_file=${HOME-}/Library/LaunchAgents/$label.plist whose=other
  ! has_systemd || its_file=${HOME-}/.config/systemd/user/$label.service
  is_own_file || return 0
  if ! read_state; then
    whose=stopped
    ! has_systemd || whose=unknown
  elif printf '%s\n' "$state" | grep -Eq '^ActiveState=(inactive|failed)$'; then
    whose=stopped
  elif is_from_file; then
    whose=own
  fi
}

# Whether its own service has a fluxd that is not the version in force.
runs_another() {
  [ -n "$current" ] || return 1
  look_at_service
  [ "$whose" = own ] || return 1
  pid=$(state_pid)
  [ -n "$pid" ] || return 1
  case $(ps -ww -o args= -p "$pid" 2>/dev/null) in
  *"$program/versions/$current/"*) return 1 ;;
  *"$program/versions/"*) return 0 ;;
  esac
  return 1
}

# Has its own service start anew. systemd does not wait for that here, as it can take 30 seconds.
end_service() {
  if has_systemd; then
    ask_systemd try-restart --no-block "$label.service"
  else
    /bin/launchctl kill SIGTERM "gui/$(id -u)/$label"
  fi >/dev/null 2>&1
}

tell_service() {
  look_at_service
  case $whose in
  other) told='If a fluxd of this program runs, stop it and start it again.' ;;
  stopped) told='The service is stopped. To start it: fluxd service install' ;;
  unknown) told='systemd does not answer in this shell, so if the service runs, it still has the other version. Log in as this user itself, and then type: fluxd service install' ;;
  own)
    # One that is ending now is not started anew. It goes on by itself, unless somebody has stopped it. If it
    # is down at this moment, there is nothing to end, and the system starts it again by itself.
    if printf '%s\n' "$state" | grep -qx 'ActiveState=deactivating'; then
      told='The service is ending at this moment. If it has not started again within a minute, type: fluxd service install'
    elif end_service || [ -z "$(state_pid)" ]; then
      told='The service goes on with it in a few seconds.'
    else
      told='The service could not be told to end, so it still runs the other version. To start it again: fluxd service install'
    fi
    ;;
  esac
  printf '%s\n' "$told"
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
