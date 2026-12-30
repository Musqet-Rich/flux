import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { HistoryPlace } from '../agent.ts';
import { HistoryUnreadableError } from '../history-unreadable-error.ts';
import { claudeFolder } from './claude-folder.ts';
import { deadLink } from './dead-link.ts';
import { isMissing } from '../is-missing.ts';
import { keptBySession } from './kept-by-session.ts';

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu;

const noneIfMissing = (error: unknown): [] => {
  if (isMissing(error)) return [];
  throw error;
};

// A link that leads nowhere, as to a disk that is not there now, says nothing about what it held.
const mustBeAbsent = async (path: string, session: string): Promise<void> => {
  const link = await deadLink(path);
  if (link !== undefined) throw new HistoryUnreadableError(session, link);
};

// Whatever else is wrong with it must not pass for "no history": the messages in it would be
// given a second time.
const isThere = async (path: string, session: string): Promise<boolean> => {
  try {
    if ((await stat(path)).isFile()) return true;
  } catch (error) {
    if (!isMissing(error)) throw error;
    await mustBeAbsent(path, session);
    return false;
  }
  throw new HistoryUnreadableError(session);
};

const sideFiles = async (path: string): Promise<readonly string[]> => {
  const folder = path.slice(0, -'.jsonl'.length);
  const found = await readdir(folder, { recursive: true, withFileTypes: true }).catch(
    noneIfMissing,
  );
  return found.filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name));
};

// The file stays in the folder of the place the session began in, so every project folder is
// looked in.
const filesOf = async ({ session, ...place }: HistoryPlace): Promise<readonly string[]> => {
  if (!uuid.test(session)) return [];
  const projects = join(claudeFolder(place), 'projects');
  const names = await readdir(projects).catch(noneIfMissing);
  if (names.length === 0) await mustBeAbsent(projects, session);
  const paths = names.map((name) => join(projects, name, `${session}.jsonl`));
  const there = await Promise.all(paths.map((path) => isThere(path, session)));
  return paths.filter((_, at) => there[at] === true);
};

// Claude puts a history aside, whole, rather than write over it.
const isSetAside = (name: string, session: string): boolean =>
  name.startsWith(`${session}.jsonl.superseded-`) ||
  (name.startsWith(`${session}.orphaned-`) && name.endsWith('.jsonl'));

const setAside = async (project: string, session: string): Promise<readonly string[]> => {
  const names = await readdir(project).catch(noneIfMissing);
  return names.filter((name) => isSetAside(name, session)).map((name) => join(project, name));
};

// All there is of a session, as whole folders and files. What is beside a history or kept elsewhere
// comes before it, and can be there without it. Rejects as `of` does.
const allOf = async (place: HistoryPlace): Promise<readonly string[]> => {
  const files = await filesOf(place);
  if (!uuid.test(place.session)) return [];
  const folder = claudeFolder(place);
  const kept = await keptBySession(folder, place.session);
  const projects = join(folder, 'projects');
  const names = await readdir(projects).catch(noneIfMissing);
  const inProjects = names.map((name) => join(projects, name));
  const aside = await Promise.all(inProjects.map((path) => setAside(path, place.session)));
  const beside = inProjects.map((path) => join(path, place.session));
  return [...kept, ...aside.flat(), ...beside, ...files];
};

// The files a session has: its histories, and what is kept beside one of them.
export const historyFiles = { of: filesOf, beside: sideFiles, all: allOf };
