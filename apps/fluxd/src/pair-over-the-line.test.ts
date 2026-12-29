import { rcFormat } from '@flux/protocol';
import { expect, test } from 'vitest';

import { fluxdAtRelay, typedProgram } from '../test/fluxd-program.ts';
import { person } from '../test/people.ts';
import { callBox, realRelay } from '../test/real-relay.ts';
import { secretIn } from '../test/secret-in.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { joined } from '../test/whole-box.ts';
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
    const phone = await callBox(relay, who, { id, pair });
    const fluxd = fluxdAtRelay(home, folder, relay.url.origin);
    await joined(phone);
    await fluxd.until('data folder');

    const terminal = typedProgram(home, folder, 'fluxd pair');
    const link = await terminal.until('Ctrl-C');
    expect(link).toContain(`${relay.url.origin}/#${pair.publicKey}.`);
    const { pair: prove } = await phone.call();
    const secret = secretIn(link);
    const { frame, digits } = await prove({ secret, name: 'Phone', as: 'app' });
    phone.send(frame);
    const question = await terminal.until('Are they the same?');
    expect(question).toMatch(new RegExp(`^ +${digits}\r?$`, 'mu'));
    terminal.child.stdin.write('yes\n');

    expect(await phone.read()).toMatchObject({ type: 'members' });
    await phone.say({ type: 'members', records: [] });
    await phone.say({ type: 'hello', version: '3', features: [], clock: 1, rcFormat });
    await phone.say({ type: 'req', id: '1', method: 'sessions.list', params: {} });
    expect(await phone.read()).toMatchObject({ type: 'hello' });
    expect(await phone.read()).toMatchObject({ type: 'res', id: '1', result: { sessions: [] } });
    expect((await terminal.ended).out).toContain(`It is a member now. Its id is ${who.id}`);
    expect(fluxd.errors()).toBe('');
  },
  // Three programs start on a machine that others may keep busy.
  60_000,
);
