import { ids } from '@flux/protocol';

// A session is called `<box>-<uuid>`, and its agent knows it by that uuid. So its history can be
// found from the log alone, also if fluxd died right after it started the agent.
export const sessionNames = {
  of: (box: string, uuid: string): string => `${box}-${uuid}`,
  forAgent: (session: string): string => session.slice(ids.boxOf(session).length + 1),
};
