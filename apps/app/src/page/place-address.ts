import { ids } from '@flux/protocol';

export interface Place {
  // The one that is open, or on a phone the one that was, while the list is shown. If there is
  // none, the screen beside the list is the one for a new session.
  session: string | undefined;
  // On a phone: whether that screen is shown and not the list.
  isChat: boolean;
  // Whether the details of that session are open over its chat.
  isDetails?: true | undefined;
  // Whether they show one file in place of all that is in their tab. Which one, the panel knows.
  isFile?: true | undefined;
  // The settings window, if it is open over all that. Without a page it is at its menu.
  settings?: { page: string | undefined } | undefined;
}

const start = '#/session/';
const forDetails = '/details';
const forFile = '/details/file';
const forNew = '#/new';
const forSettings = '#/settings';

const readSession = (hash: string): Pick<Place, 'session' | 'isDetails' | 'isFile'> => {
  const rest = hash.startsWith(start) ? hash.slice(start.length) : '';
  const isFile = rest.endsWith(forFile) || undefined;
  const isDetails = isFile ?? (rest.endsWith(forDetails) || undefined);
  const end = isFile === true ? forFile : isDetails === true ? forDetails : '';
  const id = rest.slice(0, rest.length - end.length);
  return ids.isSession(id) ? { session: id, isDetails, isFile } : { session: undefined };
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
  const { session, isDetails, isFile } = readSession(hash);
  const isChat = session !== undefined || hash === forNew;
  const place = { isChat, isDetails, isFile, settings: undefined };
  return { ...place, session: isChat ? session : before.session };
};

const write = ({ session, isChat, isDetails, isFile, settings }: Place): string => {
  if (settings !== undefined) {
    return settings.page === undefined ? forSettings : `${forSettings}/${settings.page}`;
  }
  if (!isChat) return '#/';
  if (session === undefined) return forNew;
  const end = isFile === true ? forFile : forDetails;
  return `${start}${session}${isDetails === true ? end : ''}`;
};

// Where the page is, in the address after the `#`. That part is never sent to a server.
export const placeAddress: { read: typeof read; write: typeof write } = { read, write };
