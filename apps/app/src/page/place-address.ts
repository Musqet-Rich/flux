import { ids } from '@flux/protocol';

export interface Place {
  // The one that is open, or on a phone the one that was, while the list is shown. If there is
  // none, the screen beside the list is the one for a new session.
  session: string | undefined;
  // On a phone: whether that screen is shown and not the list.
  isChat: boolean;
  // The settings window, if it is open over all that. Without a page it is at its menu.
  settings?: { page: string | undefined } | undefined;
}

const start = '#/session/';
const forNew = '#/new';
const forSettings = '#/settings';

const readSession = (hash: string): string | undefined => {
  const id = hash.startsWith(start) ? hash.slice(start.length) : '';
  return ids.isSession(id) ? id : undefined;
};

const readSettings = (hash: string): Place['settings'] => {
  if (hash === forSettings) return { page: undefined };
  const [, page] = /^#\/settings\/([a-z-]*)$/u.exec(hash) ?? [];
  return page === undefined ? undefined : { page: page === '' ? undefined : page };
};

// The settings are over what was there before, and leave it as it is.
const read = (hash: string, before: Place): Place => {
  const settings = readSettings(hash);
  if (settings !== undefined) return { ...before, settings };
  const session = readSession(hash);
  const isChat = session !== undefined || hash === forNew;
  return { session: isChat ? session : before.session, isChat, settings: undefined };
};

const write = ({ session, isChat, settings }: Place): string => {
  if (settings !== undefined) {
    return settings.page === undefined ? forSettings : `${forSettings}/${settings.page}`;
  }
  if (!isChat) return '#/';
  return session === undefined ? forNew : `${start}${session}`;
};

// Where the page is, in the address after the `#`. That part is never sent to a server.
export const placeAddress: { read: typeof read; write: typeof write } = { read, write };
