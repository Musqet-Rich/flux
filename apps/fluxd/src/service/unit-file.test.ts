import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';

import { StartError } from '../start-error.ts';
import { unitFile } from './unit-file.ts';

const settings = {
  starter: '/home/a b/100% $x/fluxd',
  home: '/home/a b %h',
  env: { PATH: '/usr/bin:/a "b"\\c/%n $HOME', FLUXD_DATA: '/data' },
};
const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');

test('says what it was given, whatever signs are in it, and can be read again', () => {
  const text = unitFile.write(settings);
  expect(text).toContain('\nExecStart="/home/a b/100%% $x/fluxd" service run\n');
  expect(text).toContain('\nWorkingDirectory=/home/a b %%h\n');
  expect(text).toContain(String.raw`Environment="PATH=/usr/bin:/a \"b\"\\c/%%n $HOME"`);
  expect(unitFile.read(text)).toEqual({ ...settings, isChanged: false });
});

test('has only the three variables, whatever else is there', () => {
  const env = { ...settings.env, FLUX_SESSION: 'one', FLUX_TOKEN: 'two', FLUXD_RELAY: 'x' };
  expect(unitFile.write({ ...settings, env })).toBe(unitFile.write(settings));
});

// As the first version with systemd writes it, with its hash as it came out then. Never change this text: each
// later version has to read such files.
const ofFirst = `[Unit]
Description=fluxd, which runs the agents of Flux
StartLimitIntervalSec=0

[Service]
ExecStart="/home/a/.local/share/fluxd/fluxd" service run
WorkingDirectory=/home/a
Environment="PATH=/home/a/.local/bin:/usr/bin:/bin"
Environment="FLUXD_DATA=/home/a/data"
Environment="FLUXD_REPOS=/home/a/code"
Environment="XPC_SERVICE_NAME=me.fluxagent.fluxd"
Restart=always
RestartSec=3
TimeoutStopSec=30
KillMode=mixed
OOMPolicy=continue

[Install]
WantedBy=default.target
# Written by fluxd, sha256 e29d8fe86b8107075ca03eba5c8b88e66829bc14ce58eada599e15d50004968a
`;

test('reads the file of the first version, which is what this one writes', () => {
  const first = {
    starter: '/home/a/.local/share/fluxd/fluxd',
    home: '/home/a',
    env: {
      PATH: '/home/a/.local/bin:/usr/bin:/bin',
      FLUXD_DATA: '/home/a/data',
      FLUXD_REPOS: '/home/a/code',
    },
  };
  expect(unitFile.read(ofFirst)).toEqual({ ...first, isChanged: false });
  expect(unitFile.write(first)).toBe(ofFirst);
  expect(unitFile.pathIn('/h')).toBe('/h/.config/systemd/user/me.fluxagent.fluxd.service');
});

test('reads a file to which a later version added something, and sees a change by hand', () => {
  const text = unitFile.write(settings);
  const unit = text
    .slice(0, text.indexOf('# Written'))
    .replace('[Service]\n', '[Service]\nNice=1\nEnvironment="OTHER=x"\n');
  const later = `${unit}# Written by fluxd, sha256 ${hashOf(unit)}\n`;
  expect(unitFile.read(later)).toEqual({ ...settings, isChanged: false });
  for (const changed of [text.replace('RestartSec=3', 'RestartSec=9'), `${text}\n`]) {
    expect(unitFile.read(changed)).toEqual({ ...settings, isChanged: true });
  }
});

test('is not read if no fluxd wrote it', () => {
  const text = unitFile.write(settings);
  for (const other of ['', text.slice(0, text.indexOf('# Written'))]) {
    expect(unitFile.read(other)).toBeUndefined();
  }
});

test.each([
  ['a line that ends in the PATH', { env: { PATH: '/usr/bin\n/bin' } }],
  ['a line that ends in the home folder', { home: '/home/a\nb' }],
  ['a quotation mark in the program, which systemd refuses', { starter: '/home/"a"/fluxd' }],
  ['a backslash there', { starter: String.raw`/home/a\b/fluxd` }],
])('refuses %s', (_, more) => {
  expect(() => unitFile.write({ ...settings, ...more })).toThrow(StartError);
});
