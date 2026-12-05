import { expect, test } from 'vitest';

import { sessionHarness } from '../../test/session-harness.ts';
import { claudeAdapter } from '../claude/claude-adapter.ts';
import { createGitService } from '../create-git-service.ts';
import { createSessionSupervisor } from '../create-session-supervisor.ts';
import { DaemonError } from '../daemon-error.ts';
import { createInboxStore } from '../routing/create-inbox-store.ts';
import { createDelivery } from './create-delivery.ts';

// ADR 0042 § 7: entries that rode along with an operator write whose agent could not be spawned
// (a spawn that throws as it is called) go back to `queued` with a failure, so the manager's next
// write or wake can take them, rather than staying bound to a turn that never starts.

test('a ride whose spawn throws settles its entries as failed', async () => {
  const h = await sessionHarness();
  h.db.prepare('UPDATE sessions SET manager = 1, chain = 1').run();
  h.sessions.create({ ...h.sessions.get('s1'), session: 'c', parent: 's1', manager: false });
  const supervisor = createSessionSupervisor({
    record: h.sessions.get('s1'),
    log: h.log,
    sessions: h.sessions,
    git: createGitService(),
    adapter: claudeAdapter(h.worktree, { configDir: h.configDir }),
    spawn: () => {
      throw new DaemonError('agent_unavailable', 'no agent');
    },
    emit: () => {},
    emitEphemeral: () => {},
  });
  const inbox = createInboxStore(h.db, () => new Date());
  const delivery = createDelivery({ ...h, inbox, settings: { getRouting: () => true } });
  delivery.connect({ emit: () => {}, supervisor: () => supervisor, chainGate: true });
  inbox.add(
    { id: 'e1', manager: 's1', child: 'c', kind: 'done', waking: true, text: 'ok' },
    () => {},
  );
  const ride = () => delivery.rideAlong('s1');
  const sent = supervisor.send('hi', [], [], null, [], 'operator', undefined, ride);
  await expect(sent).rejects.toMatchObject({ code: 'agent_unavailable' });
  expect(inbox.entries('s1', ['queued'])).toMatchObject([{ state: 'queued', failures: 1 }]);
  delivery.stop();
  await h.supervisor.close();
});
