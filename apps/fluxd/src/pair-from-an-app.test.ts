import type { Called } from '@flux/protocol';
import { rcFormat } from '@flux/protocol';
import { expect, test } from 'vitest';

import { atTerminal } from '../test/at-terminal.ts';
import type { Person } from '../test/people.ts';
import { person } from '../test/people.ts';
import type { Caller } from '../test/real-relay.ts';
import { callBox } from '../test/real-relay.ts';
import { secretIn } from '../test/secret-in.ts';
import type { WholeBox } from '../test/whole-box.ts';
import { wholeBox } from '../test/whole-box.ts';

// All of fluxd and the real relay. Only the app and the new device are made here.

type Message = Record<string, unknown>;

const hello = { type: 'hello', version: '3', features: [], clock: 1, rcFormat };

// The next message. If the box closes the line instead, that is said at once.
const next = async (caller: Caller): Promise<Message> => {
  const closed = async (): Promise<never> => {
    await caller.closed;
    throw new TypeError('the box closed the line');
  };
  return Promise.race([caller.read(), closed()]);
};

const greeted = async ({ relay, app, box }: WholeBox): Promise<Caller> => {
  const caller = await callBox(relay, app, box);
  await caller.greet();
  await caller.say(hello);
  expect(await next(caller)).toMatchObject({ type: 'hello' });
  return caller;
};

const ask = async (caller: Caller, method: string, params: object): Promise<Message> => {
  const id = crypto.randomUUID();
  await caller.say({ type: 'req', id, method, params });
  const answer = await next(caller);
  expect(answer).toMatchObject({ type: 'res', id, ok: true });
  return answer['result'] as Message;
};

interface Asked {
  app: Caller;
  who: Person;
  phone: Caller;
  called: Called;
  pairing: unknown;
  // The digits of the phone, and what the app was asked.
  digits: string;
  question: Message;
}

// An app opened a pairing, somebody came by its link, and the app is asked.
const asked = async (whole: WholeBox): Promise<Asked> => {
  const app = await greeted(whole);
  const { link, pairing } = await ask(app, 'pairing.open', { type: 'app' });
  expect(link).toContain(`${whole.relay.url.origin}/#${whole.box.pair.publicKey}.`);
  const who = await person();
  const phone = await callBox(whole.relay, who, whole.box);
  const called = await phone.call();
  const { frame, digits } = await called.pair({ secret: secretIn(String(link)), as: 'app' });
  phone.send(frame);
  const news = (await next(app)) as { data: { question: Message } };
  expect(news).toMatchObject({ type: 'live', topic: 'pairing', data: { state: 'asks' } });
  return { app, who, phone, called, pairing, digits, question: news.data.question };
};

// The new device goes on with the line it was let in on.
const isIn = async (phone: Caller): Promise<void> => {
  expect(await next(phone)).toMatchObject({ type: 'members' });
  await phone.say({ type: 'members', records: [] });
  await phone.say(hello);
  expect(await next(phone)).toMatchObject({ type: 'hello' });
  expect(await ask(phone, 'sessions.list', {})).toEqual({ sessions: [] });
};

test('an app lets a new device in, which then reads the sessions on the same line', async () => {
  const whole = await wholeBox();
  await whole.start();
  const { app, who, phone, pairing, digits, question } = await asked(whole);
  expect(question).toMatchObject({ digits, member: who.id });
  await app.say({
    type: 'req',
    id: 'yes',
    method: 'pairing.answer',
    params: { pairing, question: question['id'], same: true },
  });
  await isIn(phone);
  // The app hears of the new member in its list too.
  const told = [await next(app), await next(app), await next(app)];
  expect(new Set(told.map(({ type }) => type))).toEqual(new Set(['live', 'members', 'res']));
  expect(told.find(({ type }) => type === 'live')).toMatchObject({
    data: { pairing, state: 'joined', member: who.id },
  });
  expect(whole.said).toEqual([]);
});

test('an app whose line drops loses its pairing, and can open another', async () => {
  const whole = await wholeBox();
  await whole.start();
  const { app, phone } = await asked(whole);
  app.close();
  await phone.closed;
  const again = await greeted(whole);
  expect(await ask(again, 'pairing.open', { type: 'app' })).toHaveProperty('link');
});

test('after a yes the new device gets in, though the line of the app drops', async () => {
  const whole = await wholeBox();
  await whole.start();
  const { app, phone, pairing, question } = await asked(whole);
  // Its answer says that the yes was heard, and may come before the new device is stored.
  await ask(app, 'pairing.answer', { pairing, question: question['id'], same: true });
  app.close();
  await isIn(phone);
  const again = await greeted(whole);
  expect(await ask(again, 'pairing.open', { type: 'app' })).toHaveProperty('link');
  expect(whole.said).toEqual([]);
});

test('an app that is removed loses its pairing', async () => {
  const whole = await wholeBox();
  await whole.start();
  const { phone } = await asked(whole);
  const terminal = atTerminal(whole.folder, 'members', 'remove', whole.app.id);
  await terminal.answer('(yes/no)', 'yes');
  await phone.closed;
  expect(await terminal.code).toBe(0);
});

test('fluxd ends while an app is asked: the new device is let go, and nothing goes wrong', async () => {
  const whole = await wholeBox();
  const running = await whole.start();
  const { phone } = await asked(whole);
  await running.close();
  await phone.closed;
  expect(whole.said).toEqual([]);
});
