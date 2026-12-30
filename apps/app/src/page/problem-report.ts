import type { BoxInfo, OfferedAgent } from '@flux/protocol';

import { modelText } from '../model/model-text.ts';
import { deviceName } from '../pair/device-name.ts';

export interface ProblemFacts {
  // Of the app.
  version: string;
  // Of the browser, as it says it.
  userAgent: string;
  // Of the box that it is about, if one is known.
  info?: Pick<BoxInfo, 'version' | 'system'> | undefined;
  agent?: Pick<OfferedAgent, 'id' | 'version' | 'tested'> | undefined;
}

export interface ProblemReport {
  title: string;
  body: string;
  // Where it can be sent from, by the person.
  href: string;
}

const issues = 'https://github.com/Musqet-Rich/flux/issues/new';
const systems: ReadonlyMap<string, string> = new Map([
  ['mac', 'macOS'],
  ['linux', 'Linux'],
]);
const unknown = 'not known';

// Up to three numbers, as four can be an address, and the usual words for one that is not finished.
// Anything else that a box says in its
// place could be private.
const versionOf = (text: string | null | undefined): string =>
  /^\d{1,6}(?:\.\d{1,6}){1,2}(?:-(?:dev|alpha|beta|rc)(?:\.\d{1,6})?)?$/u.test(text ?? '')
    ? String(text)
    : unknown;

const agentLine = ({ id, version, tested }: NonNullable<ProblemFacts['agent']>): string => {
  const name = modelText.knownAgent(id) ?? 'another one';
  const mark = tested ? `, ${tested.is === 'tested' ? 'tested' : 'untested'}` : '';
  return `${name}, version ${versionOf(version)}${mark}`;
};

// An issue for Flux's own repo, which anybody can read. Every word in it is one of Flux's own or the
// number of a version: nothing of a chat, and no name of a session, repo, box, account or folder.
export const problemReport = ({ version, userAgent, info, agent }: ProblemFacts): ProblemReport => {
  const title = 'Problem: ';
  const body = [
    'What went wrong, and what did you do just before? Everybody can read this, so leave out what is private.',
    '',
    '',
    '',
    `Flux: app ${versionOf(version)}, box ${versionOf(info?.version)}`,
    `Coding tool: ${agent ? agentLine(agent) : unknown}`,
    `System of the box: ${systems.get(info?.system ?? '') ?? unknown}`,
    `Browser: ${deviceName(userAgent)}`,
  ].join('\n');
  return { title, body, href: `${issues}?${new URLSearchParams({ title, body }).toString()}` };
};
