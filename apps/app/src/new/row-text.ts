import type { NewModel } from '../hooks/useNewModel.ts';
import type { NewRepo } from '../hooks/useNewRepo.ts';
import { modelText } from '../model/model-text.ts';
import { repoChoice } from './repo-choice.ts';

// What one menu of the row shows, and says to a screen reader.
export interface RowText {
  shown: readonly string[];
  says: string;
}

type Runs = Pick<NewModel, 'tool' | 'options' | 'choice' | 'fromSettings'>;
type Place = Pick<NewRepo, 'chosen' | 'repo' | 'branch' | 'isBranchWrong'>;

const unsaid = 'Default';

// Whose choice it is, if nobody made one for this session.
const whose = (isChosen: boolean, isFromSettings: boolean): string =>
  isChosen ? '' : isFromSettings ? 'the default from Settings' : "the agent's own default";
const withWhose = (what: string, its: string): string => [what, its].filter(Boolean).join(', ');

// The model and the effort. An agent that is not the usual one comes first.
const model = ({ tool, options, choice, fromSettings }: Runs): RowText => {
  const { meant, name } = options;
  const hasEfforts = meant.model !== undefined && meant.model.efforts.length > 0;
  const effort = meant.effort === null ? undefined : modelText.effortName(meant.effort);
  const agent = tool.isUsual ? [] : [modelText.agentName(tool.meant)];
  const runs = withWhose(name ?? '', whose(choice.model !== null, fromSettings.model));
  const how = withWhose(
    `effort ${effort ?? ''}`.trim(),
    whose(choice.effort !== null, fromSettings.effort),
  );
  return {
    shown: [...new Set([...agent, name ?? unsaid, ...(hasEfforts ? [effort ?? unsaid] : [])])],
    says: [...agent, runs, ...(hasEfforts ? [how] : [])].join('; '),
  };
};

const lastPart = (path: string): string => path.split(/[/\\]/u).findLast(Boolean) ?? path;

// Where it is to work. A path in full is for the name of the button, as only its end is shown.
const place = ({ chosen, repo, branch, isBranchWrong }: Place, folder: string): RowText => {
  const { choice, name } = chosen;
  const path = folder.trim();
  if (choice.is === 'none' && path !== '') {
    return { shown: [lastPart(path)], says: `the folder ${path}` };
  }
  const its = choice.is === 'address' && repo !== undefined ? repoChoice.nameAmong(repo, []) : name;
  // What is no branch is not repeated: it may be an address with a password in it.
  const on = choice.is === 'none' || isBranchWrong ? '' : branch.trim();
  return on === ''
    ? { shown: [its], says: its }
    : { shown: [its, on], says: `${its}, on the branch ${on}` };
};

export const rowText = { model, place };
