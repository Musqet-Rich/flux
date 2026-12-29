import type { Frame } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { doorWorld } from '../../test/door-world.ts';
import { MessageTooLongError } from './message-too-long-error.ts';

// What is promised to whoever answers a member.

const ask = (id: string): Frame => ({ type: 'req', id, method: 'sessions.list', params: {} });

test('frames that wait when a member leaves are not dealt with any more', async () => {
  const frame = vi.fn<() => void>();
  const { member, visit, events } = await doorWorld({ serve: () => ({ frame, gone: () => {} }) });
  const app = visit(await member());
  await app.greet();
  await app.data(await app.seal(ask('1')));
  expect(frame).toHaveBeenCalledOnce();
  const waiting = await Promise.all(['2', '3', '4'].map((id) => app.seal(ask(id))));
  const dealt = waiting.map((sealed) => app.data(sealed));
  events.left(app.number);
  await Promise.all(dealt);
  expect(frame).toHaveBeenCalledOnce();
});

test('a line that ends while it is given to whoever answers is gone for them too', async () => {
  const gone = vi.fn<() => void>();
  const { member, visit } = await doorWorld({
    serve: (line) => {
      line.close();
      return { frame: () => {}, gone };
    },
  });
  const app = visit(await member());
  await app.greet();
  await app.dropped;
  expect(gone).toHaveBeenCalledOnce();
});

test('a message that is too long is refused to whoever sends it, and the line goes on', async () => {
  const { member, visit, served } = await doorWorld();
  const app = visit(await member());
  await app.greet();
  const { line } = await served.next();
  const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString('base64url');
  const of = (length: number): Frame => ({
    type: 'live',
    topic: 'weather',
    data: noise.repeat(14).slice(0, length),
  });
  // Bytes count, and not letters.
  const wide: Frame = { type: 'live', topic: 'weather', data: 'あ'.repeat(400_000) };
  expect(() => {
    line.send(wide);
  }).toThrow(MessageTooLongError);
  expect(() => {
    line.send(of(1_048_000));
  }).toThrow(MessageTooLongError);
  line.send(of(1_047_000));
  expect(await app.read()).toEqual(of(1_047_000));
});

test('whoever sends hears once that a message has left, and not of one that waits', async () => {
  const { member, visit, served, jam } = await doorWorld();
  const app = visit(await member());
  await app.greet();
  const { line } = await served.next();
  const [first, second] = [vi.fn<() => void>(), vi.fn<() => void>()];
  line.send(ask('1'), first);
  await app.read();
  expect(first).toHaveBeenCalledOnce();
  jam();
  line.send(ask('2'), second);
  await app.read();
  expect(second).not.toHaveBeenCalled();
  expect(first).toHaveBeenCalledOnce();
});

test('whoever sends does not hear that a message has left once the line has ended', async () => {
  const { member, visit, served, events, jam, free } = await doorWorld();
  const [app, other] = [visit(await member()), visit(await member())];
  const [gone, there] = [vi.fn<() => void>(), vi.fn<() => void>()];
  await app.greet();
  const { line } = await served.next();
  await other.greet();
  const { line: stays } = await served.next();
  jam();
  line.send(ask('1'), gone);
  stays.send(ask('1'), there);
  await Promise.all([app.read(), other.read()]);
  events.left(app.number);
  free();
  expect(there).toHaveBeenCalledOnce();
  expect(gone).not.toHaveBeenCalled();
});

test('an answer that is too long ends the line, and the operator hears that it did', async () => {
  const { member, visit, warnings } = await doorWorld({
    serve: (line) => ({
      frame: () => {
        line.send({ type: 'live', topic: 'weather', data: 'private'.repeat(200_000) });
      },
      gone: () => {},
    }),
  });
  const app = visit(await member());
  await app.greet();
  await app.say(ask('1'));
  await app.dropped;
  expect(warnings).toEqual(['a device or box could not be answered, and has to connect again.']);
});

test('what is being sealed when a member leaves does not go out', async () => {
  const { member, visit, served, events } = await doorWorld();
  const [who, other] = [await member(), await member()];
  const app = visit(who);
  await app.greet();
  const { line } = await served.next();
  const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
  const spy = vi.spyOn(crypto.subtle, 'encrypt').mockImplementation((...given) => {
    events.left(app.number);
    return encrypt(...given);
  });
  line.send(ask('1'));
  await vi.waitFor(() => {
    expect(spy).toHaveBeenCalledOnce();
  });
  spy.mockRestore();
  // By then it would have gone out: its number may be somebody else's.
  await visit(other).greet();
  expect(app.got.size()).toBe(0);
});
