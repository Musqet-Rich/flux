import { titleText } from '../list/title-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { SettingInSight } from '../page/setting-in-sight.ts';
import { useSetting } from './useSetting.ts';
import { useTeam } from './useTeam.ts';

export interface TeamLimit extends SettingInSight<'team-limit'> {
  isUp: boolean;
  // There is nobody to go by it without a Director and without a Lead.
  isShown: boolean;
  // Under whom more are open than it allows.
  over: readonly string[];
}

// How many may be open under one, and where there are more than that.
export const useTeamLimit = (parts: Pick<AppParts, 'connection' | 'changes'>): TeamLimit => {
  const state = useSetting(parts, 'team-limit');
  const { isKnown, director, leads } = useTeam(parts);
  const limit = state.value ?? Number.POSITIVE_INFINITY;
  const over = [
    ...(leads.length > limit ? [`${String(leads.length)} Leads`] : []),
    ...leads
      .filter(({ open }) => open > limit)
      .map(({ row, open }) => `${String(open)} Builders of “${titleText(row.title)}”`),
  ];
  return { ...state, isShown: isKnown && (director !== undefined || leads.length > 0), over };
};
