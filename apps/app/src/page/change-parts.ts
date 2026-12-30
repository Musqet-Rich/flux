import type { Connection } from '../connection/connection.ts';
import type { LastChosen } from '../model/last-chosen.ts';
import { lastChosen } from '../model/last-chosen.ts';
import type { SettingChanges } from './setting-changes.ts';
import { settingChanges } from './setting-changes.ts';

// What this page has changed, until the values and rows of the boxes say it themselves.
export interface ChangeParts {
  changes: SettingChanges;
  lastChosen: LastChosen;
}

export const changeParts = (connection: Connection): ChangeParts => ({
  changes: settingChanges(connection),
  lastChosen: lastChosen(connection),
});
