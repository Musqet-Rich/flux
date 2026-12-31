import { createHash } from 'node:crypto';
import { expect, test } from 'vitest';

import { StartError } from '../start-error.ts';
import { serviceFile } from './service-file.ts';

const settings = {
  starter: '/Users/a <b> & "c"/fluxd',
  home: '/Users/a &lt; b',
  env: { PATH: '/usr/bin:/a & b', FLUXD_DATA: '/data' },
};

test('says what it was given, whatever signs are in it, and can be read again', () => {
  const text = serviceFile.write(settings);
  expect(text).toContain('<string>/Users/a &lt;b&gt; &amp; "c"/fluxd</string>');
  expect(serviceFile.read(text)).toEqual({ ...settings, isChanged: false });
});

test('starts at login and whenever it ends, by the starter, under a name of its own', () => {
  const text = serviceFile.write({ ...settings, starter: '/p/fluxd' }).replaceAll(/\s+/gu, '');
  expect(text).toContain('<key>Label</key><string>me.fluxagent.fluxd</string>');
  expect(text).toContain(
    '<array><string>/p/fluxd</string><string>service</string><string>run</string></array>',
  );
  expect(text).toContain('<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>');
  expect(serviceFile.pathIn('/h')).toBe('/h/Library/LaunchAgents/me.fluxagent.fluxd.plist');
});

test('has only the three variables, whatever else is there', () => {
  const env = { ...settings.env, FLUX_SESSION: 'one', FLUX_TOKEN: 'two', FLUXD_RELAY: 'x' };
  expect(serviceFile.write({ ...settings, env })).toBe(serviceFile.write(settings));
});

// As 3.0.0-rc.1 writes it, with its hash as it came out then. Never change this text: such files are on
// Macs, and each later version has to read them.
const ofFirst = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>me.fluxagent.fluxd</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/a/R&amp;D/fluxd</string>
    <string>service</string>
    <string>run</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/bin:/bin</string>
    <key>FLUXD_DATA</key>
    <string>/Users/a/data</string>
    <key>FLUXD_REPOS</key>
    <string>/Users/a/code</string>
  </dict>
  <key>WorkingDirectory</key>
  <string>/Users/a</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ExitTimeOut</key>
  <integer>30</integer>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
<!-- Written by fluxd, sha256 b1f3dd923f8fe2fc62b28e21d57a4d4a652c893af31c0754e978f6a249a2224f -->
`;

test('reads the file of the first version', () => {
  expect(serviceFile.read(ofFirst)).toEqual({
    starter: '/Users/a/R&D/fluxd',
    home: '/Users/a',
    env: {
      PATH: '/opt/homebrew/bin:/usr/bin:/bin',
      FLUXD_DATA: '/Users/a/data',
      FLUXD_REPOS: '/Users/a/code',
    },
    isChanged: false,
  });
});

test('reads a file to which a later version added something, and sees a change by hand', () => {
  const text = serviceFile.write(settings);
  // With its own hash.
  const plist = text
    .slice(0, text.indexOf('<!-- Written'))
    .replace(
      '  <key>RunAtLoad</key>',
      '  <key>Nice</key>\n  <integer>1</integer>\n  <key>RunAtLoad</key>',
    );
  const hash = createHash('sha256').update(plist).digest('hex');
  const later = `${plist}<!-- Written by fluxd, sha256 ${hash} -->\n`;
  expect(serviceFile.read(later)).toEqual({ ...settings, isChanged: false });
  for (const changed of [text.replace('<integer>10<', '<integer>1<'), `${text}\n`]) {
    expect(serviceFile.read(changed)).toEqual({ ...settings, isChanged: true });
  }
});

test('is not read if no fluxd wrote it', () => {
  const text = serviceFile.write(settings);
  for (const other of ['', text.slice(0, text.indexOf('<!-- Written'))]) {
    expect(serviceFile.read(other)).toBeUndefined();
  }
});

test('refuses what no such file can hold', () => {
  const env = { PATH: '/usr/bin\n/bin' };
  expect(() => serviceFile.write({ ...settings, env })).toThrow(StartError);
});
