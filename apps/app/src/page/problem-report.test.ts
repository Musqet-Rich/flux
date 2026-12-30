import { expect, test } from 'vitest';

import type { ProblemFacts } from './problem-report.ts';
import { problemReport } from './problem-report.ts';

const facts: ProblemFacts = {
  version: '3.0.0',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26.0 Safari/604.1',
  info: { version: '3.0.0-dev.0', system: 'mac' },
  agent: {
    id: 'claude',
    version: '2.2.0',
    tested: { oldest: '2.1.1', newest: '2.1.9', is: 'newer' },
  },
};

test('it has the versions, the kind of system and the browser, and the link has the same text', () => {
  const { title, body, href } = problemReport(facts);
  expect(body.split('\n').slice(-4)).toEqual([
    'Flux: app 3.0.0, box 3.0.0-dev.0',
    'Coding tool: Claude Code, version 2.2.0, untested',
    'System of the box: macOS',
    'Browser: Safari on iPhone',
  ]);
  const { origin, pathname, searchParams } = new URL(href);
  expect(origin + pathname).toBe('https://github.com/Musqet-Rich/flux/issues/new');
  expect([...searchParams]).toEqual([
    ['title', title],
    ['body', body],
  ]);
});

test('what is not known is said to be so', () => {
  const lines = problemReport({ version: '3.0.0', userAgent: '' }).body.split('\n').slice(-4);
  expect(lines).toEqual([
    'Flux: app 3.0.0, box not known',
    'Coding tool: not known',
    'System of the box: not known',
    'Browser: Browser',
  ]);
});

test.each([
  'secret-project',
  '3.0.0 secret',
  '3.0.0-secret',
  '3.0.0-dev.secret',
  '3.0.0\nsecret',
  '192.0.2.7:8080/secret',
  '192.0.2.7',
  'secret',
])('whatever else a box says in place of a version or a name is left out: %s', (secret) => {
  const report = problemReport({
    version: secret,
    userAgent: `Mozilla/5.0 (Macintosh; ${secret}) Firefox/150.0 ${secret}`,
    info: { version: secret, system: secret },
    agent: {
      id: secret,
      version: secret,
      tested: { oldest: secret, newest: secret, is: secret },
    },
  });
  expect(decodeURIComponent(JSON.stringify(report))).not.toMatch(/secret|192/u);
  expect(report.body).toContain('Coding tool: another one, version not known, untested');
});
