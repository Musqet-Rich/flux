import { expect, test } from 'vitest';

import { resolveRepoName } from './resolve-repo-name.ts';

// The box this was reported on: `musqet` is a plain directory holding repositories, not one
// itself, and `musqet-mono` sits beside it.
const root = '/home/u/code';
const repos = [
  `${root}/flux`,
  `${root}/musqet-mono`,
  `${root}/voice-scribe`,
  `${root}/musqet/muster`,
  `${root}/musqet/mob/musqet-build`,
];

// `dirs` maps each plain directory to the repositories a scan finds under it.
const sources = (
  known: string[] = repos,
  isRepo: string[] = known,
  dirs: Record<string, string[]> = {},
) => {
  const asked: string[] = [];
  return {
    asked,
    sources: {
      reposDir: root,
      isRepo: (path: string) => {
        asked.push(path);
        return Promise.resolve(isRepo.includes(path));
      },
      reposIn: (dir: string) => Promise.resolve(dirs[dir] ?? null),
      known: () => Promise.resolve(known),
    },
  };
};

test('a path that is a repository is used as given, relative or absolute', async () => {
  const { sources: s } = sources();
  await expect(resolveRepoName('musqet/muster', s)).resolves.toBe(`${root}/musqet/muster`);
  await expect(resolveRepoName(`${root}/flux`, s)).resolves.toBe(`${root}/flux`);
  await expect(resolveRepoName(' flux\n', s)).resolves.toBe(`${root}/flux`);
});

test('an exact basename names the repository wherever it sits under reposDir', async () => {
  const { sources: s } = sources();
  await expect(resolveRepoName('muster', s)).resolves.toBe(`${root}/musqet/muster`);
  await expect(resolveRepoName('musqet-build', s)).resolves.toBe(`${root}/musqet/mob/musqet-build`);
});

test('a unique basename prefix names the repository', async () => {
  const { sources: s } = sources();
  await expect(resolveRepoName('voice', s)).resolves.toBe(`${root}/voice-scribe`);
  await expect(resolveRepoName('fl', s)).resolves.toBe(`${root}/flux`);
});

test('the reported box: a plain directory is refused, its repositories and matches listed', async () => {
  // Only `muster` is known (an earlier session); the scan finds `musqet-build` too.
  const known = [`${root}/flux`, `${root}/musqet-mono`, `${root}/musqet/muster`];
  const inMusqet = [`${root}/musqet/muster`, `${root}/musqet/mob/musqet-build`];
  const { sources: s } = sources(known, known, { [`${root}/musqet`]: inMusqet });
  const message =
    'repo "musqet" is a directory under /home/u/code, not a git repository; pass one of these paths instead: musqet-mono, musqet/mob/musqet-build, musqet/muster';
  await expect(resolveRepoName('musqet', s)).rejects.toThrow(message);
  await expect(resolveRepoName(`${root}/musqet/`, s)).rejects.toThrow(
    'pass one of these paths instead: musqet/mob/musqet-build, musqet/muster',
  );
});

test('a plain directory holding no repository lists the known ones instead', async () => {
  const { sources: s } = sources(repos, repos, { [`${root}/empty`]: [] });
  await expect(resolveRepoName('empty', s)).rejects.toThrow(
    'repo "empty" is a directory under /home/u/code with no git repository in it; known repositories: flux, musqet-mono,',
  );
});

test('an exact basename wins over a prefix it shares with others', async () => {
  const { sources: s } = sources([`${root}/app`, `${root}/app-web`, `${root}/app-api`]);
  await expect(resolveRepoName('app', s)).resolves.toBe(`${root}/app`);
});

test('a tie at the deciding tier is refused, with the tied paths to pass instead', async () => {
  const { sources: s } = sources([...repos, `${root}/voice-web`]);
  await expect(resolveRepoName('voice', s)).rejects.toThrow(
    'repo "voice" matches several repositories under /home/u/code; pass one of these paths instead: voice-scribe, voice-web',
  );
  const { sources: twins } = sources([`${root}/a/app`, `${root}/b/app`]);
  await expect(resolveRepoName('app', twins)).rejects.toThrow(/instead: a\/app, b\/app$/u);
  await expect(resolveRepoName('a/app', twins)).resolves.toBe(`${root}/a/app`);
});

test('no match is refused with every known repository listed', async () => {
  const { sources: s } = sources();
  const refused = resolveRepoName('nope', s);
  await expect(refused).rejects.toMatchObject({ code: 'bad_params' });
  await expect(refused).rejects.toThrow(
    'known repositories: flux, musqet-mono, musqet/mob/musqet-build, musqet/muster, voice-scribe',
  );
});

test('only a bare name is matched by name: a path that is not a repository is not', async () => {
  const { sources: s } = sources();
  await expect(resolveRepoName('musqet/mus', s)).rejects.toThrow(/and matches none; known/u);
  await expect(resolveRepoName(`${root}/fl`, s)).rejects.toThrow(/and matches none; known/u);
  await expect(resolveRepoName('voice/', s)).resolves.toBe(`${root}/voice-scribe`);
});

test('reposDir itself is a plain directory, so every repository in it is listed', async () => {
  const { sources: s } = sources(repos, repos, { [root]: repos });
  const listing =
    'pass one of these paths instead: flux, musqet-mono, musqet/mob/musqet-build, musqet/muster, voice-scribe';
  await expect(resolveRepoName('.', s)).rejects.toThrow(listing);
  await expect(resolveRepoName('', s)).rejects.toThrow(listing);
});

test('a path escaping reposDir is refused before anything is looked up', async () => {
  const { asked, sources: s } = sources();
  await expect(resolveRepoName('../etc', s)).rejects.toThrow('path escapes /home/u/code');
  await expect(resolveRepoName('/etc', s)).rejects.toThrow('path escapes /home/u/code');
  await expect(resolveRepoName('flux/../../x', s)).rejects.toThrow(/path escapes/u);
  expect(asked).toEqual([]);
});

test('known repositories outside reposDir, gone, or listed twice are not candidates', async () => {
  const known = ['/elsewhere/flux2', `${root}/flux2-gone`, `${root}/flux`, `${root}/flux/`];
  const { sources: s } = sources(known, ['/elsewhere/flux2', `${root}/flux`]);
  await expect(resolveRepoName('flux2', s)).rejects.toThrow('known repositories: flux');
  await expect(resolveRepoName('fl', s)).resolves.toBe(`${root}/flux`);
});

test('a sibling of reposDir sharing its prefix is outside it', async () => {
  const { sources: s } = sources([`${root}-old/flux`]);
  await expect(resolveRepoName('flux', s)).rejects.toThrow('known repositories: (none)');
});

test('a scan reaching outside reposDir lists nothing from there', async () => {
  const { sources: s } = sources(repos, repos, { [`${root}/linked`]: ['/elsewhere/app'] });
  await expect(resolveRepoName('linked', s)).rejects.toThrow(
    'is a directory under /home/u/code with no git repository in it',
  );
});

// #232: a general's refusal names only the repositories within its reach; resolving is unchanged.
test('with a reach, a refusal lists only what is within it', async () => {
  const reach = [`${root}/flux`, `${root}/musqet/muster`];
  const dirs = { [`${root}/musqet`]: [`${root}/musqet/muster`, `${root}/musqet/mob/musqet-build`] };
  const { sources: s } = sources(repos, repos, dirs);
  const within = { ...s, reach };
  await expect(resolveRepoName('nope', within)).rejects.toThrow(
    'matches none; repositories in your reach: flux, musqet/muster',
  );
  await expect(resolveRepoName('musqet', within)).rejects.toThrow(
    'not a git repository; pass one of these paths instead: musqet/muster',
  );
  // Several matches, none within reach: refused as matching none, naming only the reach.
  await expect(resolveRepoName('musqet-', within)).rejects.toThrow(
    'matches none; repositories in your reach: flux, musqet/muster',
  );
  await expect(resolveRepoName('muster', within)).resolves.toBe(`${root}/musqet/muster`);
  // Past the reach a name still resolves, as the open resolves it.
  await expect(resolveRepoName('voice-scribe', within)).resolves.toBe(`${root}/voice-scribe`);
  // A plain directory with repositories only past the reach lists none of them.
  const mob = { ...within, reach: [`${root}/flux`] };
  await expect(resolveRepoName('musqet', mob)).rejects.toThrow(
    `is a directory under ${root}, not a git repository; repositories in your reach: flux`,
  );
});
