import { expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { made } from '../../test/hand-line.ts';
import { idOf } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { watched } from '../connection/watched.ts';
import type { Place } from '../page/place-address.ts';
import { openChat } from './open-chat.ts';

test('follows the session that is open, and leaves it for the next', () => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const [one, two] = [idOf('one'), idOf('two')];
  const place = watched<Place>({ session: one, isChat: true });
  const chat = openChat(connection, place);
  const changed = vi.fn<() => void>();
  chat.watch(changed);
  seam.line.hello();
  expect(chat.now()).toMatchObject({ session: one, view: { state: 'loading' } });

  seam.line.page([made({ seq: 5 })], 5, true);
  expect(chat.now()?.view.entries).toHaveLength(1);
  chat.loadOlder();
  expect(seam.line.last('session.page').params).toMatchObject({ before: { seq: 5 } });

  // The same session, as when a phone goes back to the list.
  place.set({ session: one, isChat: false });
  expect(seam.line.asked('session.leave')).toEqual([]);

  place.set({ session: two, isChat: true });
  expect(chat.now()).toMatchObject({ session: two, view: { state: 'loading', entries: [] } });
  expect(seam.line.last('session.leave').params).toEqual({ session: one });
  const times = changed.mock.calls.length;
  seam.line.entries(made({ seq: 6 }));
  expect(changed).toHaveBeenCalledTimes(times);

  place.set({ session: undefined, isChat: false });
  expect(chat.now()).toBeNull();
  expect(seam.line.last('session.leave').params).toEqual({ session: two });
  chat.loadOlder();
  connection.close();
});
