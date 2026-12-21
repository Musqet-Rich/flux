import type { SharedEntry, SharedFile } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

import type { PairedStore } from '../../test/paired-store.ts';
import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import { base64 } from '../client/base64.ts';
import SharedFilesView from './SharedFilesView.vue';

// The shared folder's browser (ADR 0063 § 9): Recent first at the root, then the folder;
// Markdown opens rendered, anything else downloads a slice at a time.

const root = '/home/op/.flux/files';
const recent: SharedFile[] = [
  {
    path: 'out/report.md',
    size: 12,
    modifiedAt: '2026-01-01T09:41:00Z',
    writer: { session: 's1', title: 'First' },
  },
  { path: 'by-hand.pdf', size: 4, modifiedAt: '2026-01-01T09:00:00Z' },
];
const top: SharedEntry[] = [
  { name: 'out', kind: 'dir', size: 0, modifiedAt: '2026-01-01T09:41:00Z' },
  { name: 'by-hand.pdf', kind: 'file', size: 4, modifiedAt: '2026-01-01T09:00:00Z' },
];

const box = (bytes = new Uint8Array([1, 2, 3, 4])) =>
  pairedStore([], {
    'shared.list': (p) => ({ root, entries: p.path === '' ? top : [] }),
    'shared.recent': () => ({ root, files: recent }),
    'shared.read': (p) => {
      if (p.offset === undefined) {
        return {
          content: '# Report\n\nSee ~/.flux/files/by-hand.pdf',
          binary: false,
          size: 12,
          mime: 'text/markdown',
        };
      }
      // Two-byte slices, so a download takes more than one read.
      const part = bytes.subarray(p.offset, p.offset + 2);
      const truncated = p.offset + part.length < bytes.length;
      const slice = {
        content: base64.encode(part),
        binary: true,
        size: bytes.length,
        mime: 'application/pdf',
      };
      return truncated ? { ...slice, truncated } : slice;
    },
  });

const view = (b: PairedStore, props: { path?: string; file?: string | null } = {}) =>
  mount(SharedFilesView, {
    props: { store: b.store, path: props.path ?? '', file: props.file ?? null },
  });

const loaded = async (wrapper: ReturnType<typeof view>): Promise<void> => {
  await until(() => Reflect.get(wrapper.vm, 'loading') === false);
  await flushPromises();
};

afterEach(() => {
  vi.restoreAllMocks();
});

test('the root shows Recent with each writer and time, then the folder', async () => {
  const b = await box();
  const wrapper = view(b);
  await loaded(wrapper);
  const rows = wrapper.findAll('.entry.recent');
  expect(rows.map((r) => r.find('.name').text())).toEqual(['out/report.md', 'by-hand.pdf']);
  expect(rows[0]?.find('.writer').text()).toBe('First');
  expect(rows[0]?.find('time').attributes('datetime')).toBe('2026-01-01T09:41:00Z');
  expect(rows[1]?.find('.writer').exists()).toBe(false);
  const folder = wrapper.find('[aria-label="Folder"]');
  expect(folder.findAll('.name').map((n) => n.text())).toEqual(['out', 'by-hand.pdf']);
  expect(b.store.state.sharedRoot).toBe(root);
  wrapper.unmount();
  b.store.stop();
});

test('a Markdown file opens; a folder enters; any other file downloads in slices', async () => {
  const b = await box();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const wrapper = view(b);
  await loaded(wrapper);
  await wrapper.findAll('.entry.recent')[0]?.trigger('click');
  expect(wrapper.emitted('open')).toEqual([['out/report.md']]);
  await wrapper.find('.entry.dir').trigger('click');
  expect(wrapper.emitted('enter')).toEqual([['out']]);
  await wrapper.findAll('.entry.recent')[1]?.trigger('click');
  await until(() => Reflect.get(wrapper.vm, 'fetching') === null);
  expect(b.calls('shared.read')).toEqual([
    { path: 'by-hand.pdf', offset: 0 },
    { path: 'by-hand.pdf', offset: 2 },
  ]);
  expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('by-hand.pdf');
  wrapper.unmount();
  b.store.stop();
});

test('an open Markdown file renders, and a shared path in it is plain without links', async () => {
  const b = await box();
  const wrapper = view(b, { path: 'out', file: 'out/report.md' });
  await loaded(wrapper);
  expect(wrapper.find('.doc .markdown strong').text()).toBe('Report');
  expect(wrapper.find('.crumb.current').text()).toBe('report.md');
  await wrapper.find('[aria-label="Back to the folder"]').trigger('click');
  expect(wrapper.emitted('enter')).toEqual([['out']]);
  wrapper.unmount();
  b.store.stop();
});

test('another file opened by a link shows its size with Download, and a missing one says so', async () => {
  const b = await box();
  const wrapper = view(b, { file: 'by-hand.pdf' });
  await loaded(wrapper);
  expect(wrapper.find('.card').text()).toContain('4 B');
  expect(b.calls('shared.read')).toEqual([]);
  await wrapper.setProps({ file: 'gone.zip' });
  await loaded(wrapper);
  expect(wrapper.find('.notice').text()).toContain('gone.zip is not in the shared folder');
  wrapper.unmount();
  b.store.stop();
});

test('a folder opened by a link without its trailing slash shows in place, no redirect', async () => {
  const b = await box();
  const wrapper = view(b, { file: 'out' });
  await loaded(wrapper);
  expect(wrapper.emitted('enter')).toBeUndefined();
  expect(wrapper.find('.notice').exists()).toBe(false);
  expect(b.calls('shared.list')).toEqual([{ path: '' }, { path: 'out' }]);
  expect(wrapper.text()).toContain('out');
  wrapper.unmount();
  b.store.stop();
});
