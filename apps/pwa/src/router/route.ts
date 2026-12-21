// The PWA's screens as URL paths (ADR 0004: a hand-rolled route switch, no vue-router). The
// fragment is reserved for pairing links (protocol.md § 1), so routes live in the path and query.
// A renamed file's diff carries its old path as `from`, which is what the base revision has.
// The editor takes the same `path` query and saves to the worktree. The shared folder (ADR 0063
// § 9) is the daemon's, not the session's, but it opens in the session's panel beside the repo
// browser, so a path in the chat opens next to it: `path` is the folder shown and `file` the
// file open in it, if any, both from the folder's root.

export type Route =
  | { name: 'sessions' }
  | { name: 'new' }
  | { name: 'settings' }
  | { name: 'runner' }
  | { name: 'spend' }
  | { name: 'help' }
  | { name: 'session'; session: string }
  | { name: 'changes'; session: string }
  | { name: 'preview'; session: string }
  | { name: 'processes'; session: string }
  | { name: 'files'; session: string; path: string }
  | { name: 'shared'; session: string; path: string; file?: string }
  | { name: 'diff'; session: string; path: string; from?: string }
  | { name: 'edit'; session: string; path: string; dir?: string };

// The editor and diff both live under `path`. The editor also carries `dir` when it was opened
// from the file browser, so its back returns to the browser at that directory, not to changes.
const file = (tail: string, session: string, search: string): Route | null => {
  const query = new URLSearchParams(search);
  const path = query.get('path');
  const from = query.get('from');
  const dir = query.get('dir');
  if (path === null) return null;
  if (tail === 'edit')
    return dir === null ? { name: 'edit', session, path } : { name: 'edit', session, path, dir };
  return from === null ? { name: 'diff', session, path } : { name: 'diff', session, path, from };
};

const shared = (session: string, search: string): Route => {
  const query = new URLSearchParams(search);
  const opened = query.get('file');
  const path = query.get('path') ?? '';
  return opened === null || opened === ''
    ? { name: 'shared', session, path }
    : { name: 'shared', session, path, file: opened };
};

const sharedPath = (base: string, r: Extract<Route, { name: 'shared' }>): string => {
  const query = new URLSearchParams();
  if (r.path !== '') query.set('path', r.path);
  if (r.file !== undefined) query.set('file', r.file);
  const tail = query.toString();
  return tail === '' ? `${base}/shared` : `${base}/shared?${tail}`;
};

const parse = (pathname: string, search = ''): Route => {
  const parts = pathname.split('/').filter((p) => p !== '');
  if (parts.length === 0) return { name: 'sessions' };
  if (parts[0] === 'new' && parts.length === 1) return { name: 'new' };
  if (parts[0] === 'settings' && parts.length === 1) return { name: 'settings' };
  if (parts[0] === 'runner' && parts.length === 1) return { name: 'runner' };
  if (parts[0] === 'spend' && parts.length === 1) return { name: 'spend' };
  if (parts[0] === 'help' && parts.length === 1) return { name: 'help' };
  const session = parts[1];
  if (parts[0] !== 's' || session === undefined) return { name: 'sessions' };
  const tail = parts[2];
  const id = decodeURIComponent(session);
  if (parts.length === 2) return { name: 'session', session: id };
  if (tail === 'changes' && parts.length === 3) return { name: 'changes', session: id };
  if (tail === 'preview' && parts.length === 3) return { name: 'preview', session: id };
  if (tail === 'processes' && parts.length === 3) return { name: 'processes', session: id };
  if (tail === 'files' && parts.length === 3)
    return { name: 'files', session: id, path: new URLSearchParams(search).get('path') ?? '' };
  if (tail === 'shared' && parts.length === 3) return shared(id, search);
  const isFile = (tail === 'diff' || tail === 'edit') && parts.length === 3;
  const target = isFile ? file(tail, id, search) : null;
  return target ?? { name: 'session', session: id };
};

const path = (r: Route): string => {
  if (r.name === 'sessions') return '/';
  if (r.name === 'new') return '/new';
  if (r.name === 'settings') return '/settings';
  if (r.name === 'runner') return '/runner';
  if (r.name === 'spend') return '/spend';
  if (r.name === 'help') return '/help';
  const base = `/s/${encodeURIComponent(r.session)}`;
  if (r.name === 'session') return base;
  if (r.name === 'changes') return `${base}/changes`;
  if (r.name === 'preview') return `${base}/preview`;
  if (r.name === 'processes') return `${base}/processes`;
  if (r.name === 'files')
    return r.path === ''
      ? `${base}/files`
      : `${base}/files?${new URLSearchParams({ path: r.path }).toString()}`;
  if (r.name === 'shared') return sharedPath(base, r);
  const query = new URLSearchParams({ path: r.path });
  if (r.name === 'edit') {
    if (r.dir !== undefined) query.set('dir', r.dir);
    return `${base}/edit?${query.toString()}`;
  }
  if (r.from !== undefined) query.set('from', r.from);
  return `${base}/diff?${query.toString()}`;
};

export const route: { parse: typeof parse; path: typeof path } = { parse, path };
