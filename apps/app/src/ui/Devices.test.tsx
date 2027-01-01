// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { choosers } from '../../test/choosers.ts';
import type { Answer, Question } from '../connection/seam.ts';
import { watched } from '../connection/watched.ts';
import { handNetwork, people } from '../../test/hand-network.ts';
import { readQr } from '../../test/read-qr.ts';

const link = `https://relay.example.com/#${'k'.repeat(42)}A.${'s'.repeat(21)}A`;
const question = {
  id: 'q1',
  member: 'newcomer'.padEnd(22, '-'),
  digits: '123456',
  name: '654321',
  type: 'app',
};

type Network = NonNullable<Parameters<typeof openPage>[1]>['network'];

const text = (one: OpenPage): string => choosers.dialog(one.page).textContent;
const news = (one: OpenPage, more: object): void => {
  one.box(() => {
    one.seam.line.live('pairing', { pairing: 'p1', ...more });
  });
};
// A link is made, and shown.
const invited = async (network: Network = handNetwork()): Promise<OpenPage> => {
  const one = openPage([], { settings: { page: 'devices' }, network });
  one.click('Add a device');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('pairing.open'), {
      pairing: 'p1',
      link,
      until: 600_000,
    });
  });
  await one.settled();
  return one;
};
const codeIn = ({ page }: OpenPage): string => {
  const code = page.querySelector('.qr');
  if (code === null) throw new Error('there is no code');
  return readQr(code);
};
const settledClick = (one: OpenPage, name: string): void => {
  const now = performance.now();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(now + 600);
  one.click(name);
  clock.mockRestore();
};

test('every device is there, the newest first, with what it came in through', () => {
  const one = openPage([], { settings: { page: 'devices' }, network: handNetwork() });
  const rows = [...one.page.querySelectorAll('dialog:not(.new-menu) li.set')].map(
    ({ textContent }) => textContent,
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatch(
    /^TabletAdded through Harbour, first heard of \d+d ago\. Id: tablet-+Remove$/u,
  );
  expect(rows[1]).toMatch(/^My phone · This deviceAdded through Workshop/u);
  expect(() => one.button('Remove My phone')).toThrow('no button');
});

test('a device is added by a link and its code, and digits that are compared', async () => {
  const one = await invited();
  expect(one.seam.line.last('pairing.open').params).toEqual({ type: 'app' });
  expect(document.activeElement?.textContent).toBe('Open this on the new device');
  expect(one.page.querySelector('.link')?.textContent).toBe(link);
  expect(codeIn(one)).toBe(link);
  news(one, { state: 'asks', question });
  // It is used now, and shown nowhere.
  expect(text(one)).not.toContain(link);
  expect(one.page.querySelector('.qr')).toBeNull();
  expect(one.page.querySelector('.digits [aria-hidden]')?.textContent).toBe('123456');
  // The name can be six digits too, so it is the last there is.
  expect(text(one)).toMatch(/It calls itself: 654321Cancel$/u);
  // A tap that was meant for "Cancel".
  one.click('They are the same, let it in');
  expect(one.seam.line.asked('pairing.answer')).toEqual([]);
  settledClick(one, 'They are the same, let it in');
  expect(one.seam.line.last('pairing.answer').params).toEqual({
    pairing: 'p1',
    question: 'q1',
    same: true,
  });
  expect(() => one.button('Cancel')).toThrow('no button');
  news(one, { state: 'joined', member: people.tablet });
  expect(text(one)).toContain('Tablet is in');
});

test('what it says of itself is a warning if it does not fit, also in a word not known here', async () => {
  const one = await invited();
  news(one, { state: 'asks', question: { ...question, warning: 'says_box' } });
  expect(text(one)).toContain('Careful: it says that it is a box');
  const other = await invited();
  news(other, { state: 'asks', question: { ...question, warning: 'from_later' } });
  expect(text(other)).toContain('Careful: the box warns of it');
});

test('digits that differ are a no, and it says why nobody was let in', async () => {
  const one = await invited();
  news(one, { state: 'asks', question });
  settledClick(one, 'No, they differ');
  expect(one.seam.line.last('pairing.answer').params).toMatchObject({ same: false });
  expect(text(one)).toContain('somebody else may have the link');
  one.click('Make a new link');
  expect(one.seam.line.asked('pairing.open')).toHaveLength(2);
});

test('the link is gone from the page and ends at the box when the page is left', async () => {
  const one = await invited();
  one.click('Appearance');
  expect(one.seam.line.last('pairing.cancel').params).toEqual({ pairing: 'p1' });
  one.click('Devices');
  expect(text(one)).not.toContain(link);
  expect(one.page.innerHTML).not.toContain(link.slice(-22));
});

test('a link that comes after the page was left is ended', async () => {
  const one = openPage([], { settings: { page: 'devices' }, network: handNetwork() });
  one.click('Add a device');
  one.click('Close settings');
  one.box(() => {
    const result = { pairing: 'p2', link, until: 5 };
    one.seam.line.answer(one.seam.line.last('pairing.open'), result);
  });
  await one.settled();
  expect(one.seam.line.last('pairing.cancel').params).toEqual({ pairing: 'p2' });
});

test('the link ends with its line, and none is asked for again by itself', async () => {
  const one = await invited();
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(text(one)).not.toContain(link);
  expect(text(one)).toContain('the connection to the box ended, and the link with it');
  one.box(() => {
    one.parts.connection.tryNow();
    one.seam.line.hello();
  });
  expect(one.seam.line.asked('pairing.open')).toEqual([]);
});

test('a line that ends after a yes leaves it open whether it is in', async () => {
  const one = await invited();
  news(one, { state: 'asks', question });
  settledClick(one, 'They are the same, let it in');
  one.box(() => {
    one.seam.line.events.closed();
  });
  await one.settled();
  expect(text(one)).toContain('The new one may be in all the same');
});

test('a yes that the box does not answer leaves it open as well', async () => {
  const one = await invited();
  news(one, { state: 'asks', question });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  settledClick(one, 'They are the same, let it in');
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  vi.useRealTimers();
  expect(text(one)).toContain('The new one may be in all the same');
});

test('nobody is let in while boxes say of each other that they were removed', () => {
  const box = { id: people.harbour };
  const asked = watched<readonly Question[]>([{ is: 'named', member: box, by: [] }]);
  const network = { ...handNetwork(), questions: { ...asked, answer: () => {} } };
  const one = openPage([], { settings: { page: 'devices' }, network });
  expect(one.button('Add a device').hasAttribute('disabled')).toBe(true);
  expect(text(one)).toContain('once you have answered who was removed');
  one.box(() => {
    asked.set([]);
  });
  expect(one.button('Add a device').hasAttribute('disabled')).toBe(false);
});

test('another pairing that is open is said, and so is the end that the box gives', async () => {
  const one = openPage([], { settings: { page: 'devices' }, network: handNetwork() });
  one.click('Add a device');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('pairing.open'), 'already_open');
  });
  await one.settled();
  expect(text(one)).toContain('another pairing is open');
  const late = await invited();
  // One of another pairing says nothing of this one.
  late.box(() => {
    late.seam.line.live('pairing', { pairing: 'p0', state: 'ended', why: 'cancelled' });
  });
  expect(text(late)).toContain(link);
  news(late, { state: 'ended', why: 'too_late' });
  expect(text(late)).toContain('Nobody was let in: the ten minutes are over.');
});

test('the link goes to another app without a title, and only where the browser can do that', async () => {
  const plain = await invited();
  expect(() => plain.button('Share')).toThrow('no button');
  const share = vi.fn<(data: ShareData) => Promise<void>>().mockResolvedValue();
  Object.defineProperty(navigator, 'share', { value: share, configurable: true });
  const one = await invited();
  await act(async () => {
    one.button('Share').click();
    await Promise.resolve();
  });
  Reflect.deleteProperty(navigator, 'share');
  expect(share).toHaveBeenCalledExactlyOnceWith({ text: link });
  expect(document.title).not.toContain('relay');
});

// The box says that `member` is in, and then who it is. Gives what was answered about it.
const joins = async (step: 'nothing' | 'digits' | 'yes', member: string): Promise<string[]> => {
  const asked = watched<readonly Question[]>([]);
  const answers: string[] = [];
  const answer = (one: Answer): void => {
    answers.push(`${one.is} ${one.member}`);
  };
  const one = await invited({ ...handNetwork(), questions: { ...asked, answer } });
  const steps = {
    nothing: () => {},
    digits: () => {
      news(one, { state: 'asks', question });
    },
    yes: () => {
      steps.digits();
      settledClick(one, 'They are the same, let it in');
    },
  };
  steps[step]();
  news(one, { state: 'joined', member });
  one.click('Close settings');
  one.box(() => {
    const who = { id: member, type: 'app' } as const;
    asked.set([{ is: 'new', member: who, through: undefined, isLeft: false }]);
  });
  return answers;
};

test('the device whose digits were just compared is not asked about again', async () => {
  expect(await joins('yes', question.member)).toEqual([`keep ${question.member}`]);
});

test('a box that says somebody is in without a yes, or somebody else, does not spare the question', async () => {
  expect(await joins('nothing', question.member)).toEqual([]);
  expect(await joins('digits', question.member)).toEqual([]);
  expect(await joins('yes', people.tablet)).toEqual([]);
});
