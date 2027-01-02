// Fluxd holds the other end of 3 and never writes to it, so reading it ends when fluxd does, however
// that comes about. Then the group ends itself: nobody has to find it later, or prove whose it is.
// The shell itself becomes the command, without 3. The helper is no child of it, or some shells would
// wait for that too. The person's environment can set a time limit for `read`, or have a shell end at
// the first failure: neither is to hold for the helper.
const inFront = `( (TMOUT=0; set +e; trap '' HUP INT TERM; read -r _ <&3; kill -s KILL 0) >/dev/null 2>&1 & )
exec 3<&- "$@"`;

// What `/bin/sh` is given to become this command, which then never outlives fluxd. It has to be started
// `detached`, as a group of its own, and with a pipe as 3.
export const endsWithFluxd = (command: readonly string[]): string[] => [
  '-c',
  inFront,
  'sh',
  ...command,
];
