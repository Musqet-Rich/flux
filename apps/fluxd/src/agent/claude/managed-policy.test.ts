import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { boxOf } from '../../../test/fake-program.ts';
import { personAndRepo, type TheirSettings } from '../../../test/person-and-repo.ts';
import { tempFolder } from '../../../test/temp-folder.ts';
import type { AgreedSignIn, SignInPlace } from '../agent.ts';
import { findSignIns } from './find-sign-ins.ts';
import { holdSignIn } from './hold-sign-in.ts';
import { whoPays } from './who-pays.ts';

const names = ['policyHelper', 'policyHelpers', 'forceLoginGatewayUrl', 'inferenceIdpOidc'];

interface Started {
  readonly box: ReturnType<typeof boxOf>;
  readonly place: SignInPlace;
}

const start = async (managed: object, settings: TheirSettings = {}): Promise<Started> => {
  const [inside, { home, folder }] = [await tempFolder(), await personAndRepo(settings)];
  await writeFile(join(inside, 'managed-settings.json'), JSON.stringify(managed));
  return { box: boxOf(inside), place: { folder, env: { HOME: home } } };
};

test.each(names.flatMap((name) => [[name, 'x'] as const, [name, { path: 'hidden' }] as const]))(
  'an organisation’s %s is told, and a session starts only with a yes to it: %j',
  async (name, value) => {
    const { box, place } = await start({ [name]: value });
    const found = await findSignIns(place, box);
    expect(found).toMatchObject([{ kind: 'other', name, from: 'managed' }]);
    expect(JSON.stringify(found)).not.toContain('hidden');
    expect(whoPays(found, { signedIn: true, account: { pays: 'subscription' } })).toBe('unknown');
    const notHeld = async (agreed: AgreedSignIn): Promise<readonly string[]> =>
      (await holdSignIn({ ...place, agreed }, box)).notHeld;
    expect(await notHeld({ beside: [] })).toEqual([name]);
    expect(await notHeld({ beside: found as AgreedSignIn['beside'] })).toEqual([]);
  },
);

test('anywhere else they do nothing, and so are not told', async () => {
  const theirs = Object.fromEntries(names.map((name) => [name, 'x']));
  const { box, place } = await start({}, { person: theirs, repo: theirs, local: theirs });
  expect(await findSignIns(place, box)).toEqual([]);
});
