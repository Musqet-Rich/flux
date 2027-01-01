// @vitest-environment happy-dom
import { expect, onTestFinished, test, vi } from 'vitest';

import { handSight, until } from '../../test/hand-files.ts';
import { openChat } from '../../test/open-chat.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';

const picture = { id: 'picture-picture-picture-1', name: 'cat.png', size: 8, mime: 'image/png' };
const paper = { id: 'paper-paper-paper-paper-1', name: 'plan.svg', size: 6, mime: 'image/svg+xml' };
const png = '\u0089PNG\r\n\u001A\n';

const open = (...attachments: object[]): OpenPage =>
  openChat({}, [['msg.user', { id: 'm1', turn: 't1', from: 'operator', text: '', attachments }]]);

const answers = async (one: OpenPage, content: string): Promise<void> => {
  const data = btoa(content).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('detail.get'), { data, size: content.length });
  });
  await until(() => {
    expect(one.page.textContent).not.toContain('Loading');
  });
};

const addresses = () => {
  const make = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made');
  const drop = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
  onTestFinished(() => {
    make.mockRestore();
    drop.mockRestore();
  });
  return { make, drop };
};

test('a picture is fetched when it is seen, opens in full, and its address is given back', async () => {
  const { make, drop } = addresses();
  const sight = handSight();
  const one = open(picture);
  expect(one.seam.line.asked('detail.get')).toEqual([]);
  sight.show();
  expect(one.seam.line.last('detail.get').params).toMatchObject({
    sort: 'attachment',
    id: picture.id,
  });
  await answers(one, png);
  expect(one.page.querySelector('.pic img')?.getAttribute('alt')).toBe('cat.png');
  expect(make.mock.calls[0]?.[0]).toMatchObject({ type: 'image/png' });
  one.click('Open cat.png');
  expect(one.page.querySelector('dialog.full img')?.getAttribute('src')).toBe('blob:made');
  one.click('Close');
  expect(one.page.querySelector('dialog.full')).toBeNull();
  expect(drop).not.toHaveBeenCalled();
  one.box(() => {
    one.parts.navigation.openNew();
  });
  expect(drop).toHaveBeenCalledWith('blob:made');
});

test('a picture in full can be saved', async () => {
  addresses();
  const saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  onTestFinished(() => {
    saved.mockRestore();
  });
  const sight = handSight();
  const one = open(picture);
  sight.show();
  await answers(one, png);
  one.click('Open cat.png');
  one.click('Save');
  await until(() => {
    expect(saved.mock.instances[0]).toMatchObject({ download: 'cat.png' });
  });
});

test('what only claims to be a picture is a file to save, whatever it is called', async () => {
  const { make } = addresses();
  const sight = handSight();
  const one = open(picture);
  sight.show();
  await answers(one, '<svg/>??');
  expect(one.page.querySelector('.me img')).toBeNull();
  expect(make).not.toHaveBeenCalled();
  expect(one.button('Save: cat.png')).toBeDefined();
});

test('any other file is only fetched to be saved, and then as bytes of no kind', async () => {
  const { make } = addresses();
  const saved = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  onTestFinished(() => {
    saved.mockRestore();
  });
  const one = open(paper);
  expect(one.page.querySelector('.file')?.textContent).toBe('plan.svg 6 bytes');
  expect(one.seam.line.asked('detail.get')).toEqual([]);
  one.click('Save: plan.svg');
  await answers(one, '<svg/>');
  expect(make.mock.calls[0]?.[0]).toMatchObject({ type: 'application/octet-stream', size: 6 });
  expect(saved.mock.instances[0]).toMatchObject({ download: 'plan.svg' });
});

test('a file that is not there says so in a plain word, and can be asked for again', async () => {
  const sight = handSight();
  const one = open(picture);
  sight.show();
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('detail.get'), 'not_found');
  });
  await until(() => {
    expect(one.page.querySelector('.file output')?.textContent).toBe(
      'Your box does not have this file, or not all of it yet.',
    );
  });
  one.click('Try again: cat.png');
  expect(one.seam.line.asked('detail.get')).toHaveLength(2);
});
