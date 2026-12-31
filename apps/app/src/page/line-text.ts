import type { LineState } from '../connection/connection.ts';
import type { SessionsView } from '../connection/session-list.ts';

export interface LineText {
  // Across the top of the page.
  // `takesLink`: with the field for a pairing link below it.
  banner?: { text: string; canTry: boolean; takesLink?: true } | undefined;
  // Above the rows, or in their place while there are none.
  list?: string | undefined;
}

// A box of another format begins with an empty log.
const toUpdate =
  'Run fluxd update on that computer. Your list begins empty then, as what is there is set aside and not deleted. Let this app in again with fluxd pair.';
const toReload =
  'Reload this page for a newer app. If that changes nothing, your relay has to be updated.';

const banner = (line: LineState): LineText['banner'] => {
  switch (line.state) {
    case 'connecting':
    case 'ready':
      return undefined;
    case 'away':
      return { text: 'Disconnected. Trying again; messages you send will wait.', canTry: true };
    case 'refused': {
      const text = `This app and Flux ${line.version} on your box do not fit together. ${line.isBoxOlder ? toUpdate : toReload}`;
      return { text, canTry: false };
    }
    case 'closed':
      return { text: 'The connection was closed. Reload this page.', canTry: false };
    default:
      return line satisfies never;
  }
};

const cannotShow = (count: number): string | undefined =>
  count === 0 ? undefined : `${count === 1 ? '1 session' : `${count} sessions`} can't be shown.`;

const list = (
  line: LineState,
  { state, code, sessions, leftOut }: SessionsView,
): string | undefined => {
  if (state === 'failed' && line.state === 'ready') {
    const old = sessions.length === 0 ? '' : ' What you see may be old.';
    return `The list could not be loaded (${code ?? 'unknown'}).${old} Flux asks for it again by itself.`;
  }
  if (sessions.length > 0 || leftOut > 0) return cannotShow(leftOut);
  if (state === 'ready') return 'No sessions yet.';
  if (line.state === 'connecting') return 'Connecting to your boxes.';
  if (line.state === 'ready') return 'Loading your sessions.';
  return 'Your sessions show here once a box can be reached.';
};

// What the page says of the connection and of the list, if there is something to say. `trouble` is
// why there is no connection, if that is known.
export const lineText = (
  line: LineState,
  sessions: SessionsView,
  trouble?: LineText['banner'],
): LineText => ({
  banner:
    line.state === 'away' || line.state === 'connecting' ? (trouble ?? banner(line)) : banner(line),
  list: list(line, sessions),
});
