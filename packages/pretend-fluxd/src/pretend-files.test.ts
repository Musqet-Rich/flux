import type { Attachment } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;
const file: Attachment = { id: 'a-file', name: 'a.txt', size: 6 };
const { id, size } = file;
const all = { id, size, from: 0, data: btoa('abcdef') };
const withFile = { text: 'Look', attachments: [file] };

const send = (app: TestApp, message: object, mode = 'queue'): string =>
  app.command(director, 'session.send', { message, mode });
const given = (app: TestApp): string[] => app.bodies('msg.user').map(({ text }) => text);

test('a gap stores nothing, another size starts again, and one that is whole stays', () => {
  const app = new TestApp();
  const part = { ...all, data: btoa('abc') };
  expect(app.ask('attachment.put', { ...part, from: 3 })).toEqual({ has: 0 });
  expect(app.ask('attachment.put', part)).toEqual({ has: 3 });
  expect(app.ask('attachment.put', { ...part, size: 3 })).toEqual({ has: 3 });
  expect(app.ask('attachment.put', { ...part, size: 3 })).toEqual({ has: 3 });
  expect(app.code('attachment.put', all)).toBe('bad_request');
  const { data } = app.ask('detail.get', { sort: 'attachment', id, from: 1 });
  expect(atob(data)).toBe('bc');
});

test('what is larger than a box takes is refused', () => {
  const app = new TestApp();
  expect(app.code('attachment.put', { ...all, size: attachmentLimits.file + 1 })).toBe(
    'bad_request',
  );
  expect(app.code('attachment.put', { ...all, from: 1 })).toBe('bad_request');
});

test('the queue goes on once the file is here, or the message is without it', () => {
  const app = new TestApp();
  const one = send(app, withFile);
  send(app, { text: 'Later' });
  app.clock.pass(10_000);
  expect(given(app)).toEqual([]);
  app.command(director, 'queue.edit', { message: one, edited: { text: 'Never mind' } });
  app.clock.pass(20_000);
  expect(given(app)).toEqual(['Never mind', 'Later']);
  const two = send(app, withFile);
  send(app, { text: 'And then' });
  app.command(director, 'queue.remove', { message: two });
  app.clock.pass(20_000);
  expect(given(app)).toEqual(['Never mind', 'Later', 'And then']);
});

test('a steer whose file comes goes into the turn that runs, and those behind it as well', () => {
  const app = new TestApp();
  send(app, { text: 'First' });
  send(app, withFile, 'steer');
  send(app, { text: 'Also' }, 'steer');
  expect(given(app)).toEqual(['First']);
  app.ask('attachment.put', all);
  expect(given(app)).toEqual(['First', 'Look', 'Also']);
  app.clock.pass(20_000);
  expect(app.bodies('turn.ended')).toHaveLength(1);
});

test('nobody waits for the file of another one: "carry on" goes ahead of it', () => {
  const app = new TestApp();
  send(app, withFile, 'steer');
  send(app, { text: 'Later' }, 'steer');
  app.command(director, 'session.continue', {});
  app.clock.pass(20_000);
  expect(app.bodies('msg.user').map(({ from }) => from)).toEqual(['flux']);
  app.ask('attachment.put', all);
  app.clock.pass(20_000);
  expect(given(app).slice(1)).toEqual(['Look', 'Later']);
});
