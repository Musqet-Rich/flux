import type { SettingPlace } from '../agent.ts';
import { record } from '../record.ts';
import { settingsText } from './settings-text.ts';
import { signInSettings } from './sign-in-settings.ts';

type Entry = readonly [name: string, value: string];

const { helpers, cloud, managed } = signInSettings;
const all = new Set<string>([...helpers, ...cloud, ...managed]);

// What an organisation sets can be a list or an object. That it is there is all there is to tell.
const setAtAll = (value: unknown): string | undefined =>
  typeof value === 'object' && value !== null ? 'set' : settingsText(value);

// All that is set in one settings file, or in an environment given as `{ env }`, by name. A
// variable that is named like a setting is not that setting, and is left out.
export const signInEntries = (
  settings: Readonly<Record<string, unknown>>,
  from: SettingPlace['from'],
): readonly Entry[] => {
  const variables = Object.entries(record(settings['env']))
    .filter(([name]) => !all.has(name))
    .map(([name, value]) => [name, settingsText(value)] as const);
  const own = [...helpers, ...cloud].map((name) => [name, settingsText(settings[name])] as const);
  const theirs = from === 'managed' ? managed : [];
  const only = theirs.map((name) => [name, setAtAll(settings[name])] as const);
  return [...variables, ...own, ...only].flatMap(([name, value]) =>
    value === undefined ? [] : [[name, value] as const],
  );
};
