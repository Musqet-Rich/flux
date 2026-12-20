import type { RpcMethods } from '@flux/protocol';

import type { Peer } from './create-device-channels.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';
import { sharedFiles } from './shared/shared-files.ts';

// The shared-folder methods of protocol.md § 7 (`shared.list`/`shared.recent`/`shared.read`,
// ADR 0063 § 9). The root is read from the settings at every call, so changing it moves the
// folder with no restart; each path is contained by shared/shared-files.ts.

export type SharedHandlers = Pick<
  {
    [M in keyof RpcMethods]: (
      params: RpcMethods[M]['params'],
      peer: Peer,
    ) => Promise<RpcMethods[M]['result']>;
  },
  'shared.list' | 'shared.recent' | 'shared.read'
>;

const rootOf = (ctx: HandlerContext): string => {
  const root = ctx.settings.get().sharedFolder;
  if (root === undefined) throw new DaemonError('not_found', 'no shared folder is set');
  return root;
};

// The writer's title is the session's current one; a deleted session leaves only its id.
const writerOf = (ctx: HandlerContext) => {
  const titles = new Map(ctx.sessions.list().map((s) => [s.session, s.title]));
  return (real: string): { session: string; title?: string } | undefined => {
    const session = ctx.sharedWriters.writer(real);
    if (session === undefined) return undefined;
    const title = titles.get(session);
    return title === undefined ? { session } : { session, title };
  };
};

export const createSharedHandlers = (ctx: HandlerContext): SharedHandlers => ({
  'shared.list': async (p) => {
    const root = rootOf(ctx);
    return { root, entries: await sharedFiles.list(root, p.path) };
  },
  'shared.recent': async (p) => {
    const root = rootOf(ctx);
    return { root, files: await sharedFiles.recent(root, p.limit ?? 50, writerOf(ctx)) };
  },
  'shared.read': (p) => sharedFiles.read(rootOf(ctx), p.path, p.offset),
});
