import type { SessionRow } from '@flux/protocol';

import { quotedName } from '../session/quoted-name.ts';
import { timeAgo } from '../time-ago.ts';
import { boxLine } from './box-line.ts';
import type { Reader } from './reader.ts';
import { setApart } from './set-apart.ts';
import { shownTitle } from './shown-title.ts';
import { stateWords } from './state-words.ts';
import { stoppedWords } from './stopped-words.ts';
import { team } from './team.ts';

const roles = { director: 'Director', lead: 'Lead', builder: 'Builder', ordinary: 'Session' };

const nameOf = ({ log }: Reader, row: SessionRow): string =>
  `${roles[team.roleOf(log, row)]} ${shownTitle(row)}, id ${row.session}`;

const repoWords = ({ repo, state }: SessionRow): string => {
  const place = state?.repo ?? repo ?? undefined;
  if (!place) return 'Repo: none.';
  const branch = state?.branch ?? undefined;
  const name = quotedName(place.remote ?? place.folder ?? '');
  return `Repo: ${name}${branch === undefined ? '' : `, branch ${quotedName(branch)}`}.`;
};

const contextWords = ({ state }: SessionRow): string => {
  const tokens = state?.context ?? undefined;
  return `Context: ${tokens === undefined ? 'not known' : `${tokens.toLocaleString('en')} tokens`}.`;
};

const waitsWords = ({ queued, state }: SessionRow): string[] => {
  const running = (state?.background ?? []).length;
  return [
    ...(queued > 0 ? [`Messages that wait for it: ${String(queued)}.`] : []),
    ...(running > 0 ? [`Still running in the background: ${String(running)}.`] : []),
  ];
};

// All that there is to say of a session but its reports.
const head = (reader: Reader, row: SessionRow): string => {
  const { log, now } = reader;
  const since = row.state?.since ?? undefined;
  const ago = since === undefined ? [] : [`Since: ${timeAgo(log.toOurs(row.owner, since), now)}.`];
  return [
    `${nameOf(reader, row)}${team.isOpen(row) ? '' : ', settled'}`,
    [`State: ${stateWords(row)}.`, ...ago, ...waitsWords(row)].join(' '),
    ...stoppedWords(reader, row),
    `${repoWords(row)} ${contextWords(row)} Account: ${boxLine.account(log, row.owner) ?? 'none yet'}.`,
    ...(typeof row.asks === 'string' ? ['It asks:', setApart(row.asks)] : []),
  ].join('\n');
};

// Of a Builder below a Lead, for the Director.
const line = (reader: Reader, row: SessionRow): string =>
  [`- ${nameOf(reader, row)}: ${stateWords(row)}.`, ...stoppedWords(reader, row)].join(' ');

export const memberBlock = { head, line };
