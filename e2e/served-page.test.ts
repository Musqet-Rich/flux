import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startRelay } from './start-relay.ts';

// The app as the built relay serves it runs its own files and nothing else. Whoever gets a script to
// run in the page acts as the operator, and in a browser that keeps the key wrapped it could copy
// the key out (3-security, 2.3). `pnpm run e2e` builds both before this runs.

// What each kind of thing may be loaded from, with what it falls back to (Content Security Policy,
// level 3).
const fallbacks: Record<string, string[]> = {
  'script-src-elem': ['script-src-elem', 'script-src', 'default-src'],
  'script-src-attr': ['script-src-attr', 'script-src', 'default-src'],
  'script-src': ['script-src', 'default-src'],
  'worker-src': ['worker-src', 'child-src', 'script-src', 'default-src'],
  'object-src': ['object-src', 'default-src'],
  'base-uri': ['base-uri'],
};

const readPolicy = (policy: string): Map<string, string> => {
  // Of two parts with one name a browser takes the first, and two policies in one header are cut by
  // a comma.
  assert.doesNotMatch(policy, /,/u);
  const parts = policy.split(';').map((part) => part.trim().split(/\s+/u));
  const names = parts.map(([name]) => name);
  assert.equal(new Set(names).size, names.length);
  return new Map(parts.map(([name = '', ...sources]) => [name.toLowerCase(), sources.join(' ')]));
};

const allowed = (policy: Map<string, string>, kind: string): string | undefined =>
  fallbacks[kind]?.map((name) => policy.get(name)).find((sources) => sources !== undefined);

// The start of the app, places inside it, and a file as it is: each could be opened by a link.
const pages = ['/', '/index.html', '/session/1', '/a/b/c?x=<script>1</script>'];

await test('the page runs its own files only', { timeout: 30_000 }, async (t) => {
  const { address } = await startRelay(t, {});
  const scripts = new Set<string>();
  for (const path of pages) {
    // eslint-disable-next-line no-await-in-loop -- a few pages, and a failure names its page
    const response = await fetch(`${address}${path}`);
    // eslint-disable-next-line no-await-in-loop -- the same
    const page = await response.text();
    assert.match(page, /<title>Flux<\/title>/u, path);
    const policy = readPolicy(response.headers.get('content-security-policy') ?? '');
    // Nothing written into the page, no text run as code, no other address, no exception by hash.
    for (const kind of ['script-src', 'script-src-elem', 'script-src-attr', 'worker-src']) {
      assert.equal(allowed(policy, kind), "'self'", `${path}: ${kind}`);
    }
    for (const kind of ['object-src', 'base-uri']) {
      assert.equal(allowed(policy, kind), "'none'", `${path}: ${kind}`);
    }
    // So the page itself has to do without them, and all it starts comes from here.
    const tags = [...page.matchAll(/<script\b(?<rest>[^>]*)>(?<text>[^<]*)/gu)];
    assert.ok(tags.length > 0, path);
    for (const { groups } of tags) {
      const from = /\ssrc="(?<url>\/[^/"][^"]*)"/u.exec(groups?.['rest'] ?? '')?.groups?.['url'];
      assert.ok(from !== undefined, `${path}: a script that is no file of ours`);
      assert.equal(groups?.['text']?.trim(), '');
      scripts.add(from);
    }
    assert.doesNotMatch(page, /\son\w+=|javascript:/iu, path);
  }
  for (const script of scripts) {
    // eslint-disable-next-line no-await-in-loop -- one or two files
    const response = await fetch(`${address}${script}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^text\/javascript/u);
  }
});

// A browser that kept an old one would go on with it, and one of another type it refuses.
await test(
  'the service worker is one script of ours, looked for anew',
  { timeout: 30_000 },
  async (t) => {
    const { address } = await startRelay(t, {});
    const response = await fetch(`${address}/service-worker.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^text\/javascript/u);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    assert.doesNotMatch(await response.text(), /\bimport\b|\bimportScripts\b/u);
  },
);

// Else an address made by somebody else could be used as a script of ours.
await test('what is no file of the app is no script', { timeout: 30_000 }, async (t) => {
  const { address } = await startRelay(t, {});
  for (const path of ['/healthz', '/assets/no.js?alert(1)', '/alert(1).js', '/x?alert(1)//']) {
    // eslint-disable-next-line no-await-in-loop -- a few of them
    const { headers } = await fetch(`${address}${path}`);
    assert.doesNotMatch(headers.get('content-type') ?? '', /javascript|ecmascript/iu, path);
    assert.equal(headers.get('x-content-type-options'), 'nosniff', path);
  }
});
