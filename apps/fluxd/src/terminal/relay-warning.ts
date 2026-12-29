import type { UnsetRelay } from '../unset-relay.ts';

export interface RelayWarningOptions {
  // Where this box is now.
  old: string;
  // Where it goes after a yes. Nothing: the setting is cleared.
  to: string | null;
  unset: UnsetRelay;
}

// `address` has a scheme, a host and a port at most.
const isOnThisMachine = (address: string): boolean =>
  /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::|$)/u.test(address);

// What a person has to know before the yes. An app stays at the relay it was paired at, whatever
// the setting says.
export const relayWarning = ({ old, to, unset }: RelayWarningOptions): string => {
  const next = to ?? unset.address;
  const lines = [
    next === old
      ? 'This box stays where it is. An app that was paired at another relay reaches no box any more, until it is paired again.'
      : 'Every app that is paired now stays at the old relay. It reaches no box any more, until it is paired again or the old relay is set again.',
    to === null
      ? `Each box goes to its own FLUXD_RELAY, or without that to the one of Flux. This box goes to ${unset.name}, ${next}.`
      : 'All boxes go to the new one. If no relay is there, no app reaches any of them, and nothing goes back by itself.',
  ];
  if (to !== null && isOnThisMachine(to)) {
    lines.push(
      'This address is on this machine. Every other box would look for a relay on its own.',
    );
  }
  if (next !== old) {
    lines.push(
      `The way back is \`fluxd relay set ${old}\` at each box. A limited box cannot do that.`,
    );
  }
  return lines.join('\n');
};
