import { rcFormat } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pairAtTerminal } from '../test/pair-at-terminal.ts';
import { person } from '../test/people.ts';
import { realRelay } from '../test/real-relay.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { openBox } from './open-box.ts';

// The relay and fluxd are the real ones, and somebody types at a terminal. Only the new device is
// made here.
test(
  'from `fluxd pair` at a terminal to the list of sessions, all on one line',
  async () => {
    const [relay, who] = [await realRelay(), await person()];
    const [home, folder] = [await tempFolder(), await tempFolder()];
    const { id, pair, close } = await openBox(folder);
    close();
    const paired = await pairAtTerminal(relay, { home, folder }, { id, pair }, who);
    const { fluxd, phone, digits, link, question, screen } = paired;
    expect(link).toContain(`${relay.url.origin}/#${pair.publicKey}.`);
    expect(question).toMatch(new RegExp(`^ +${digits}\r?$`, 'mu'));
    expect(screen).toContain(`It is a member now. Its id is ${who.id}`);

    expect(await phone.read()).toMatchObject({ type: 'members' });
    await phone.say({ type: 'members', records: [] });
    await phone.say({ type: 'hello', version: '3', features: [], clock: 1, rcFormat });
    await phone.say({ type: 'req', id: '1', method: 'sessions.list', params: {} });
    expect(await phone.read()).toMatchObject({ type: 'hello' });
    expect(await phone.read()).toMatchObject({ type: 'res', id: '1', result: { sessions: [] } });
    expect(fluxd.errors()).toBe('');
  },
  // Three programs start on a machine that others may keep busy.
  60_000,
);
