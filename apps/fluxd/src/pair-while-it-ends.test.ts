// @full-writes
import { expect, test } from 'vitest';

import { atTerminal } from '../test/at-terminal.ts';
import { during } from '../test/during.ts';
import { person } from '../test/people.ts';
import { callBox } from '../test/real-relay.ts';
import { secretIn } from '../test/secret-in.ts';
import { wholeBox } from '../test/whole-box.ts';

test('fluxd ends just as somebody is let in: nobody is, and nothing goes wrong', async () => {
  const { start, relay, box, said } = await wholeBox();
  const running = await start();
  const terminal = atTerminal(running.folder, 'pair');
  const secret = secretIn(await terminal.until('Ctrl-C'));
  const who = await person();
  const phone = await callBox(relay, who, box);
  const { pair } = await phone.call();
  phone.send((await pair({ secret, as: 'app' })).frame);
  await terminal.until('Are they the same?');
  // Between the yes and the record, for which the id is worked out first.
  during('digest', running.close);
  terminal.type('yes');
  expect(await terminal.code).toBe(1);
  const next = await start();
  const members = atTerminal(next.folder, 'members');
  expect(await members.code).toBe(0);
  expect(members.screen()).not.toContain(who.id);
  expect(phone.got.size()).toBe(0);
  expect(said).toEqual([]);
});

test('a stranger that was answered loses its line when fluxd ends, before the room is left', async () => {
  const { start, relay, box } = await wholeBox();
  const running = await start();
  await atTerminal(running.folder, 'pair').until('Ctrl-C');
  const phone = await callBox(relay, await person(), box);
  await phone.call();
  await running.close();
  // Else it would stay in the room, and only hear that the box has left.
  await phone.closed;
  expect(phone.texts.size()).toBe(0);
});
