import type { SessionSummary } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { reactive } from 'vue';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import type { Store } from '../store/create-store.ts';
import PreviewView from './PreviewView.vue';

// The session panel's Preview tab (ADR 0044): the form when no URL is set, the framed page under
// its bar once one is, the one-line notice for an http address, a read-only bar on an archived
// session, nothing to set on a daemon that does not have it (`hello.preview`), and no claim either
// way before `hello` has said.

// A lane's dev server on the shared tailnet, through Tailscale Serve on its own port.
const servedUrl = 'https://box.tail1234.ts.net:5173';

const summary = (extra: Partial<SessionSummary>): SessionSummary => ({
  session: 's1',
  title: 'First',
  repo: '/repos/r',
  branch: 'flux/one',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

interface ViewOptions {
  session?: Partial<SessionSummary>;
  flag?: boolean;
  paned?: boolean;
  // In the document, for the focus to be read; happy-dom then logs that it does not load frames.
  attached?: boolean;
}

const view = async (options: ViewOptions = {}) => {
  const paired = await pairedStore([], {
    hello: () => ({
      protocol: 1,
      daemon: 'box',
      sessions: [summary(options.session ?? {})],
      ...(options.flag === false ? {} : { preview: true }),
    }),
    'sessions.setPreview': () => ({}),
  });
  await until(() => paired.store.state.sessions.length === 1);
  const wrapper = mount(PreviewView, {
    props: { store: paired.store, session: 's1', paned: options.paned ?? false },
    ...(options.attached === true ? { attachTo: document.body } : {}),
  });
  return { ...paired, wrapper };
};

test('with no URL set, the tab explains Tailscale Serve and allowedHosts and saves a URL', async () => {
  const { wrapper, calls, store } = await view({ attached: true });
  const text = wrapper.text();
  expect(text).toContain('Tailscale Serve');
  expect(text).toContain('server.allowedHosts');
  expect(text).toContain('.ts.net');
  expect(text).toContain('Some apps refuse to be framed');
  expect(wrapper.find('a[href="https://github.com/Musqet-Rich/flux#preview"]').exists()).toBe(true);
  expect(wrapper.find('iframe').exists()).toBe(false);
  // The empty state does not pull the keyboard up on a phone; only Edit focuses the field.
  expect(document.activeElement).toBe(document.body);
  const save = wrapper.find('button[type="submit"]');
  expect(save.attributes('disabled')).toBeDefined();
  await wrapper.find('input[type="url"]').setValue('javascript:alert(1)');
  expect(save.attributes('disabled')).toBeDefined();
  expect(wrapper.find('input').attributes('aria-describedby')).toBe('preview-url-hint');
  expect(wrapper.find('#preview-url-hint').text()).toContain('An http or https address');
  await wrapper.find('input[type="url"]').setValue(`  ${servedUrl}  `);
  expect(save.attributes('disabled')).toBeUndefined();
  expect(wrapper.find('input').attributes('aria-describedby')).toBeUndefined();
  await wrapper.find('form').trigger('submit');
  await until(() => calls('sessions.setPreview').length === 1);
  expect(calls('sessions.setPreview')).toEqual([{ session: 's1', url: servedUrl }]);
  wrapper.unmount();
  store.stop();
});

test('a Tailscale Serve URL frames in the sandbox, its host and port in the bar', async () => {
  const { wrapper, store } = await view({ session: { previewUrl: servedUrl } });
  const frame = wrapper.find('iframe');
  expect(frame.attributes('src')).toBe(servedUrl);
  expect(frame.attributes('sandbox')).toBe(
    'allow-scripts allow-same-origin allow-forms allow-popups allow-modals',
  );
  expect(frame.attributes('referrerpolicy')).toBe('no-referrer');
  expect(frame.attributes('allow')).toBeUndefined();
  expect(frame.attributes('title')).toBe('Preview of box.tail1234.ts.net:5173');
  expect(wrapper.find('.host').text()).toBe('box.tail1234.ts.net:5173');
  const open = wrapper.find('a[aria-label="Open in new tab"]');
  expect(open.attributes('href')).toBe(servedUrl);
  expect(open.attributes('target')).toBe('_blank');
  expect(open.attributes('rel')).toBe('noopener noreferrer');
  expect(wrapper.find('[aria-label="Back to session"]').exists()).toBe(true);
  wrapper.unmount();
  store.stop();
});

// In-frame navigation never changes the `src` attribute, so Reload assigns it even when it
// already reads as the set address: the assignment is what loads the page again.
test('Reload assigns the set address to the frame again', async () => {
  const { wrapper, store } = await view({ session: { previewUrl: servedUrl }, paned: true });
  const frame = wrapper.find('iframe').element as HTMLIFrameElement;
  const assigned = vi.spyOn(frame, 'src', 'set');
  await wrapper.find('[aria-label="Reload"]').trigger('click');
  expect(assigned).toHaveBeenCalledWith(servedUrl);
  expect(wrapper.find('[aria-label="Back to session"]').exists()).toBe(false);
  wrapper.unmount();
  store.stop();
});

test('Edit focuses the field on the URL, Cancel hands it back to Edit, Clear sends null', async () => {
  const { wrapper, calls, store } = await view({
    session: { previewUrl: servedUrl },
    attached: true,
  });
  await wrapper.find('[aria-label="Edit preview URL"]').trigger('click');
  const input = wrapper.find('input[type="url"]').element as HTMLInputElement;
  expect(input.value).toBe(servedUrl);
  expect(document.activeElement).toBe(input);
  expect(wrapper.find('iframe').exists()).toBe(false);
  await wrapper.find('button.cancel').trigger('click');
  await flushPromises();
  expect(wrapper.find('iframe').exists()).toBe(true);
  expect(document.activeElement).toBe(wrapper.find('[aria-label="Edit preview URL"]').element);
  await wrapper.find('[aria-label="Edit preview URL"]').trigger('click');
  await wrapper.find('button.clear').trigger('click');
  await until(() => calls('sessions.setPreview').length === 1);
  expect(calls('sessions.setPreview')).toEqual([{ session: 's1', url: null }]);
  wrapper.unmount();
  store.stop();
});

// Another device changed the URL while the form was open here: the stale draft goes, and the new
// address is framed.
test('a URL set elsewhere closes an open form and frames the new address', async () => {
  const { wrapper, store, relay, event } = await view({ session: { previewUrl: servedUrl } });
  await wrapper.find('[aria-label="Edit preview URL"]').trigger('click');
  expect(wrapper.find('form').exists()).toBe(true);
  const moved = 'https://box.tail1234.ts.net:5174';
  await relay.emit(event(1, 'session.preview', { url: moved }));
  await until(() => store.state.sessions[0]?.previewUrl === moved);
  await flushPromises();
  expect(wrapper.find('form').exists()).toBe(false);
  expect(wrapper.find('iframe').attributes('src')).toBe(moved);
  expect(wrapper.find('.host').text()).toBe('box.tail1234.ts.net:5174');
  wrapper.unmount();
  store.stop();
});

test('an http URL is not framed: one line says why, and Open in new tab stays', async () => {
  const { wrapper, store } = await view({ session: { previewUrl: 'http://box:3000' } });
  expect(wrapper.find('iframe').exists()).toBe(false);
  expect(wrapper.find('.notice').text()).toContain('will not show an http page inside Flux');
  expect(wrapper.find('.host').text()).toBe('box:3000');
  expect(wrapper.find('a[aria-label="Open in new tab"]').attributes('href')).toBe(
    'http://box:3000',
  );
  expect(wrapper.find('[aria-label="Reload"]').exists()).toBe(false);
  wrapper.unmount();
  store.stop();
});

test('an archived session shows its URL without Edit, and offers no form without one', async () => {
  const framed = await view({ session: { previewUrl: servedUrl, archived: true } });
  expect(framed.wrapper.find('iframe').attributes('src')).toBe(servedUrl);
  expect(framed.wrapper.find('[aria-label="Open in new tab"]').exists()).toBe(true);
  expect(framed.wrapper.find('[aria-label="Edit preview URL"]').exists()).toBe(false);
  framed.wrapper.unmount();
  framed.store.stop();
  const empty = await view({ session: { archived: true } });
  expect(empty.wrapper.find('form').exists()).toBe(false);
  expect(empty.wrapper.text()).toContain('This session is archived');
  empty.wrapper.unmount();
  empty.store.stop();
});

test('a daemon without Preview offers nothing to set', async () => {
  const { wrapper, store } = await view({ flag: false });
  await flushPromises();
  expect(wrapper.find('form').exists()).toBe(false);
  expect(wrapper.find('iframe').exists()).toBe(false);
  expect(wrapper.text()).toContain('update it to set one');
  wrapper.unmount();
  store.stop();
});

// Before `hello` (a reload, a deep link, a switch of box) the flag is not known yet: the tab says
// it is connecting rather than that the daemon lacks Preview.
test('before hello the tab claims nothing about the daemon', () => {
  const store = {
    state: reactive({ daemon: null, preview: false, sessions: [] }),
  } as unknown as Store;
  const wrapper = mount(PreviewView, { props: { store, session: 's1' } });
  expect(wrapper.text()).toContain('Connecting to the box');
  expect(wrapper.text()).not.toContain('update it');
  expect(wrapper.find('form').exists()).toBe(false);
});
