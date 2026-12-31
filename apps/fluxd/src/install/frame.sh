#!/bin/sh
# Installs fluxd VERSION for this user. Made by the build of that release (scripts/write-install-script.ts) out
# of three files: frame.sh, which is this one, the starter and the installer. The installer loads the
# release and checks it. All is in one function that the last line calls, so a script that was cut off on
# its way does nothing.
install_fluxd() {
  set -u
  # Here and not outside, so that nothing which is started reads the rest of a script that comes by a pipe.
  exec </dev/null
  folder=$(mktemp -d "${TMPDIR:-/tmp}/fluxd-install.XXXXXX") || exit 1
  trap 'rm -rf "$folder"' EXIT
  trap 'exit 1' HUP INT TERM
  cat >"$folder/fluxd" <<'END_OF_STARTER' || exit 1
STARTER
END_OF_STARTER
  cat >"$folder/install.mjs" <<'END_OF_INSTALLER' || exit 1
INSTALLER
END_OF_INSTALLER
  # The starter knows where a Node can be, and says what to do if there is none.
  node=$(sh "$folder/fluxd" service node VERSION LOWEST_NODE) || exit 1
  "$node" "$folder/install.mjs" "$@"
  exit
}
{ install_fluxd "$@"; }
