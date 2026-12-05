# Flux: protocol

Status: draft v2, 2026-08-29. Protocol version `2` (version 1 derived channel keys without the handshake transcript; see § 3 and `adr/0019`). Breaking changes bump the version; both ends refuse to talk across versions.

All types here are the contract implemented in `packages/protocol`. That package contains the TypeScript types, hand-written type guards (no schema library, see `adr/0009`), binary framing, and crypto helpers. All three apps import from it and nothing else defines wire shapes.

## 1. Identity and pairing

### Keys

- Box: static X25519 keypair, generated on first `flux daemon` run, stored in the daemon's SQLite. `boxPub` is 32 bytes.
- Device: static X25519 keypair, generated on first PWA run, stored in IndexedDB. `devPub` is 32 bytes.
- Room id: `base64url(sha256(boxPub))[0..22]`. Derivable by anyone who knows `boxPub`, meaningless to anyone else.
- Room token: `base64url(HMAC-SHA256(key = sha256("flux-room" || boxPub), msg = roomId))`. Presented to the relay to join as `host`. Guests need no token; possessing the room id is enough to _connect_, and connecting yields nothing without the keys. Rationale: keeps the relay ignorant while stopping a stranger from squatting the host slot.

### Pairing URL

```
https://<relay-host>/#<base64url(boxPub)>.<base64url(secret)>
```

- `secret` is 16 random bytes, single use, expires 10 minutes after `flux pair` prints it.
- The payload is in the URL fragment so it never reaches the relay's HTTP logs.
- Opening the URL loads the PWA, which reads and clears the fragment, then starts pairing.

### Pairing handshake

Runs inside a normal connection handshake (section 3) but with `devPub` not yet trusted by the box.

1. Device connects to room as guest, completes the encrypted handshake using its static key. The box does not yet know `devPub`, so it accepts the handshake provisionally.
2. Device sends `pair.request { devPub, proof }` where `proof = HMAC-SHA256(secret, devPub || boxPub)`.
3. Box checks `secret` is live, verifies `proof`, stores `devPub` with a generated device id and name, burns the secret, replies `pair.ok { deviceId }`.
4. Any failure: `pair.fail` and the box closes the connection. Three failures burn the secret.

Subsequent connections skip this; the handshake alone authenticates a trusted `devPub`.

## 2. Relay

WebSocket at `wss://<relay-host>/ws/<roomId>`, derived from the relay origin the operator configured (`FLUX_RELAY_URL` on the box, the pairing link's origin on the device) by `relayEndpoint.websocket`. The transport must be TLS: a party refuses to open `ws://` (or an `http://` origin) unless the host is `localhost`, `127.0.0.1` or `::1`, with the error code `insecure_transport`, before any socket is opened. Frames are end-to-end encrypted regardless, but a plaintext path still sees room ids and both handshake hellos and can drop or replay handshakes; the loopback exception is for development, where the relay and the box are the same machine.

First message from a connecting party, plaintext JSON:

```ts
{ v: 2, role: 'host', token: string }   // box
{ v: 2, role: 'guest' }                 // device
```

Relay replies `{ ok: true }` or `{ ok: false, error: 'bad_version' | 'bad_token' | 'host_present' | 'room_full' }` and closes on error.

After that, all messages are binary and opaque to the relay:

- Host → relay: broadcast to all guests.
- Guest → relay: forwarded to host. If no host is present, the relay sends the guest `{ type: 'no_host' }` (plaintext JSON control frame) and drops the message.
- Relay → all: `{ type: 'host_joined' }` / `{ type: 'host_left' }` plaintext control frames so guests can show connection state without waiting for a timeout.

Liveness: the relay sends every socket a WebSocket ping every 30 s and terminates one that has not answered the previous ping, so a party that vanished without closing (a rebooted box, a phone that lost its network) frees its host slot or guest place in 30 to 60 s (`adr/0040`). Clients answer pings at the WebSocket layer; nothing in the protocol does. The box gives up a socket on which the pings have stopped for 75 s and reconnects (`adr/0041`).

Limits (initial, hard-coded): frame ≤ 1 MiB, guests per room ≤ 8, connections per IP per minute ≤ 30. The IP is the socket's peer address, or the last hop of `X-Forwarded-For` when the relay runs with `FLUX_TRUST_PROXY=1` behind a reverse proxy (never inferred). Counters only; no address is logged.

Room tokens: the relay cannot derive a token (it never sees `boxPub`), so the first host to claim a room registers its token and later claims must present the same one. Tokens are kept in memory for the relay's lifetime, so a squatter cannot take the host slot while the real box is reconnecting.

Web Push is sent by the box directly to the push services; the relay has no push routes and holds no subscriptions (`adr/0013`).

## 3. Encrypted channel

Between box and one device, over the relay. Noise-inspired, not Noise-compliant; kept small because WebCrypto gives us X25519, HKDF and AES-GCM and nothing else without a dependency.

Binary frame layout (after handshake):

```
byte 0        : frame kind   0x01 handshake, 0x02 data, 0x03 data-compressed
bytes 1..12   : nonce (96-bit, per-direction counter, big-endian, never reused)
bytes 13..    : AES-256-GCM ciphertext + 16-byte tag
```

### Handshake

Device initiates. Each side has a static keypair and generates an ephemeral X25519 keypair per connection. A connection is one handshake, not one device: every tab of a browser profile holds the same static key, so one device may have several channels open at once, each with its own keys and nonce counters. The box keeps them all and answers each on the channel its frame opened on; a data frame carries the device's fingerprint (below), not a connection id, so the box tries the device's channels and exactly one decrypts. The relay broadcasts everything the box sends, so a device also sees the box hellos and the data frames of every other connection, its own other tabs included; a frame that is not for a channel (another fingerprint, a handshake frame, or one that does not decrypt) is dropped, never a reason to reconnect. The relay does not tell the host when a guest leaves, so the box caps channels per device at the relay's guest limit and, past it, drops channels that have not yet been confirmed (step 4) first, oldest first (one under 2 s old is spared while the device has at most 8 unconfirmed, so tabs opened together can all confirm), and a confirmed channel only for a newly confirmed one, then the one it heard from least recently, so a replayed handshake under a device's key never costs it a working channel; an unconfirmed channel is dropped 30 s after its handshake in any case; a device that wants to keep a channel keeps talking on it (the PWA calls `hello` once a minute).

1. Device → box (kind `0x01`, plaintext payload `helloD`):
   `{ v: 2, devPub, devEph, nonceD }` where `nonceD` is 16 random bytes.
2. Box → device (kind `0x01`, plaintext payload `helloB`):
   `{ v: 2, boxEph, nonceB, to }` where `to` is the device's fingerprint (below), so the other guests in the room, who also receive this broadcast, can ignore it.
3. Both compute:
   ```
   ss = X25519(static_self, static_peer)
   es = X25519(eph_self,    eph_peer)
   ikm = es || ss
   salt = nonceD || nonceB
   info = "flux-v2" || SHA-256(helloD || helloB)
   keys = HKDF-SHA256(ikm, salt, info, 64 bytes)
   k_d2b = keys[0..32]    // device → box
   k_b2d = keys[32..64]   // box → device
   ```
   `info` is 39 bytes: the 7 ASCII bytes `66 6c 75 78 2d 76 32` followed by the 32-byte digest. `helloD` and `helloB` are the handshake payloads exactly as they went over the wire, the bytes after the frame kind, concatenated with nothing between them. Neither side re-serialises: the sender hashes the bytes it sent, the receiver the bytes it received, so the two sides agree only if the transcript was not touched. The whole of both hellos is thereby authenticated, including the fields the DH does not cover: `v` on both sides and `to`. Any change to either hello on the path (a downgraded `v`, a redirected `to`, so much as a byte of whitespace) yields different keys on the two sides, and the connection fails at step 4 rather than carrying on with an altered handshake. (`roomId`, which version 1 put in `info`, is a hash of `boxPub`, already bound through `ss`.)
4. Key confirmation, without an extra round trip: the device sends the first data frame, the `hello` RPC (§ 7), with nonce 0. If `devPub` is not trusted and no pairing secret is live, the box does not answer the handshake at all. A device that can decrypt the `hello` result knows the box holds `boxPriv` and derived the same transcript; a box that opens the frame knows the same of the device and marks the channel confirmed. A data frame with nonce 0 for a device's fingerprint that opens on none of that device's channels is a failed confirmation: the box drops every channel of that device still waiting for its first frame (there is at most one in the common case; with several tabs handshaking at once it cannot tell which one failed, and they all reconnect), and never keeps a channel it has not been able to decrypt. A failed frame with a later nonce drops nothing, so a corrupt or stray frame cannot cut a working channel. (Any guest in the room can send a junk nonce-0 frame under a device's fingerprint and so evict that device's unconfirmed channels, at most a handshake's worth; the same guest can already fill the room or flood handshakes, so this is accepted, `adr/0019`.) The drop is silent, so the device's side of the confirmation is the timeout: a `hello` call that goes unanswered, the first one or a later keepalive, closes the socket and the device handshakes afresh, never keeping a channel that does not decrypt. Only `hello` does this; other methods may take as long as they take. An untrusted device may only call `pair.request` until it is paired (`not_paired` otherwise). A paired device that gets `not_paired` has been revoked (§ 6) and must forget its keys.

Both guards accept any positive integer `v`, so a peer on another version still parses. A box that receives a device hello with `v ≠ 2` answers with its own hello (`v: 2`, a fresh `boxEph` and `nonceB`) but derives nothing and keeps no channel; a device that receives a box hello for its fingerprint with `v ≠ 2` stops, tells the operator which side to update (`bad_version`: "Box is on protocol 1; update it"), and retries at the full backoff in case the box is updated meanwhile. A box on version 1 does not reach this point: the relay refuses its join (§ 2), and its console says so.

Properties: mutual authentication via `ss`, forward secrecy via `es`, transcript authentication and downgrade resistance via `info`. Replay across connections is impossible because `es` and `salt` are fresh. Nonces are counters per direction starting at 0; a receiver rejects any nonce ≤ the last seen. Senders must therefore emit frames in counter order even though encryption is asynchronous (the reference implementation queues seals per channel).

Because the box broadcasts to all guests via the relay, each data frame carries the device's `devPub` fingerprint (first 8 bytes of `sha256(devPub)`) in the plaintext associated data so a guest can discard frames not meant for it without attempting decryption. Concretely: AAD = `kind || fingerprint`, and the fingerprint is prepended to the frame on the wire between `kind` and `nonce`. Final layout:

```
kind(1) | fingerprint(8) | nonce(12) | ciphertext+tag
```

### Compression

Kind `0x03` is a data frame whose plaintext was compressed with raw deflate (`CompressionStream('deflate-raw')`, available in Node 24 and browsers) _before_ encryption. The sender uses it for any payload over 1 KiB; the receiver must accept both kinds regardless of size. Ciphertext cannot be compressed, so this is the only place compression can happen; it matters for diffs and file contents (typically 5 to 10x smaller) and is skipped for small frames where the header overhead would exceed the saving.

Known trade: compress-then-encrypt reveals compressed length, which is exploitable (CRIME/BREACH) when attacker-controlled text shares a frame with a secret. Flux frames carry no secrets, so the leak is bounded to "roughly how large is this diff". Accepted.

## 4. Messages inside the channel

Decrypted payloads are UTF-8 JSON. Three message families, discriminated by top-level `kind`:

```ts
type Wire =
  | { kind: 'event'; event: FluxEvent; alert?: true } // box → device, logged, replayable
  | { kind: 'ephemeral'; data: Ephemeral; alert?: true } // either direction, never logged
  | { kind: 'rpc'; id: string; method: string; params: unknown } // device → box
  | { kind: 'rpc.result'; id: string; ok: true; result: unknown } // box → device
  | { kind: 'rpc.result'; id: string; ok: false; error: RpcError };
```

`alert` is the box's stamp on a live frame that qualifies for a push under the operator's settings (ADR 0042 § 13), set whether or not any device subscribed, and never on a logged event, so `events.sync` and any replay carry none. Today it is set on `ask`, `notify` `done`/`blocked` and `session.state` `idle` after `running`, each under its toggle, on an idle that carries a folded context push, and on the `session.context` frame that carries `ring: true`. A device that saw `hello.alerts: true` rings on the stamp alone; with an older box it applies those rules itself.

```ts
interface RpcError {
  code: string;
  message: string;
  data?: unknown;
}
```

## 5. Event log

One log per session. `seq` is per session, starts at 1, gapless. Events are immutable once appended.

```ts
interface Envelope<T extends string, P> {
  seq: number;
  ts: string; // ISO 8601, box clock
  session: string; // flux session id (ulid)
  type: T;
  payload: P;
  parent?: string; // the Agent call (`tool.start.toolId`) this event belongs to, when a subagent produced it; absent on every top-level event
}

type FluxEvent =
  // lifecycle
  | Envelope<
      'session.created',
      {
        repo: string; // absolute path on box
        worktree: string; // absolute path on box
        branch: string;
        base: string; // commit the branch was created from; diffs default to this
        harness: 'claude' | 'pi' | 'opencode';
        agentSessionId?: string; // agent-native id, for resume
        title?: string;
      }
    >
  | Envelope<
      'session.state',
      {
        state: 'idle' | 'running' | 'waiting_user' | 'ended';
        reason?: string;
      }
    >
  | Envelope<'session.renamed', { title: string }>
  | Envelope<'session.head', { head: string }> // the worktree's HEAD moved, to another branch (an agent's `git switch`) or off any (detached, given as its short sha); checked when a turn ends, at a `vcs.changed` notice and before the message that spawns an agent, so `SessionSummary.head` follows
  | Envelope<'session.cleared', Record<string, never>> // the agent's context was dropped (sessions.clear, or a bare `/clear` sent as a message); what follows is a fresh conversation, and where a device's timeline opens

  // conversation, normalised across agents
  | Envelope<
      'msg.user',
      {
        text: string;
        refs?: CodeRef[];
        commentIds?: string[];
        replyTo?: number;
        attachments?: Attachment[]; // files stored on the box for this message (§ 7, attach.*)
        deferred?: boolean; // held while the session saves its notes and compacts (ADR 0042 § 20)
        draftOf?: number; // the `seq` of a dropped held write this resends from its draft
      }
    >
  | Envelope<'msg.assistant', { text: string }>
  | Envelope<'tool.start', { toolId: string; name: string; input: unknown; summary: string }>
  | Envelope<'tool.end', { toolId: string; ok: boolean; summary: string; output?: unknown }>
  | Envelope<'turn.started', { provenance?: string[]; writes?: number[] }> // a turn began, the session going from `idle` or `ended` to `running` (ADR 0042 § 4); `provenance` is the sources of the writes it takes: `operator`, `manager:<session>`, `wake`, `self` (an open set), empty for a turn the agent started itself; `writes`, the seqs of the `msg.user` rows it took as its own
  | Envelope<
      'turn.ended',
      {
        costUsd?: number;
        durationMs?: number;
        numTurns?: number;
        stopReason?: string;
        usage?: TokenUsage;
        contextTokens?: number; // the session's context size as the turn ended (ADR 0042 § 20): its last main-agent `agent.context` reading, never `usage`; absent with no reading (opencode, or none yet since a clear)
      }
    >
  | Envelope<'rate_limit', { windows: RateWindow[] }> // emitted when the agent reports a change
  | Envelope<'agent.spec', { model: string; effort?: string }> // what the agent reports it is running (ADR 0028); logged when it changes

  // operator interaction, owned by flux tools
  | Envelope<'ask', { askId: string; question: string; options?: string[]; timeoutAt: string }>
  | Envelope<
      'ask.answered',
      {
        askId: string;
        answer: string;
        by: 'device' | 'timeout' | 'aborted';
        manager?: string; // the manager session that answered with flux_session_answer; `by` is 'device' then
      }
    > // aborted: the agent gave up waiting (operator interrupt), answer is ''
  | Envelope<'notify', { level: 'info' | 'done' | 'blocked'; summary: string }>
  | Envelope<'file.offered', { attachment: Attachment; note?: string }> // the agent offered a file to download (flux_file_send, ADR 0036)

  // code
  | Envelope<
      'files.changed',
      { files: { path: string; status: 'A' | 'M' | 'D' | 'R'; from?: string }[] }
    >
  | Envelope<'comment.added', { commentId: string; ref: CodeRef; text: string }>
  | Envelope<'comment.removed', { commentId: string }>
  | Envelope<'comment.sent', { commentIds: string[]; msgSeq: number }>

  // agent signals (Claude Code system lines, architecture.md § Adapter)
  | Envelope<
      'task.started',
      {
        taskId: string;
        toolUseId: string;
        description: string;
        background: boolean;
        agentType?: string; // the Agent call's `subagent_type` ('Explore', 'general-purpose', …) when the box saw it
      }
    >
  | Envelope<'task.progress', { taskId: string; description: string; tokens?: number }> // what the task is doing now, for the device's agents strip; tokens its usage so far when reported
  | Envelope<'task.ended', { taskId: string; status: string; summary: string; tokens?: number }> // status: 'completed' | 'failed' | whatever the agent adds next; summary is the subagent's final report; tokens its own usage when reported
  | Envelope<
      'pr.published',
      { provider: string; url: string; repo: string; identifier: string; action: string }
    > // action: 'created' from the agent; the box's own git.pr logs 'created' or 'existing'
  | Envelope<
      'hook.failed',
      { hookName: string; hookEvent: string; exitCode?: number; stderr: string }
    >
  | Envelope<
      'compact.boundary',
      {
        trigger: string; // 'manual' | 'auto' | whatever Claude adds; open set
        preTokens: number; // context size before the compaction
        postTokens: number; // context size after
        durationMs: number; // how long the compaction took
        result: string; // 'success' | 'failure'; open set, from the status line's compact_result
      }
    > // Claude Code compacted the conversation (architecture.md § Adapter)

  // manager surface (ADR 0025)
  | Envelope<
      'manager.acted',
      {
        actor: string; // the manager session that acted
        action: 'open' | 'send' | 'close' | 'read'; // `list` is read-only and not audited
        target: string; // the session acted on (the new session for `open`)
        detail: string; // one-line description of what the manager did
      }
    > // a manager agent acted on another session; appended to the target session's log
  | Envelope<
      'manager.answered',
      {
        actor: string; // the manager session that answered
        target: string; // the session that asked
        askId: string; // the ask it settled
        detail: string; // one-line copy of the answer
      }
    > // a manager answered another session's ask (flux_session_answer, ADR 0042 § 9); on the asking session's log
  | Envelope<
      'write.dropped',
      {
        seq: number; // the held `msg.user` (with `deferred`) that will never be delivered
        by: string; // who sent it: `operator` or `manager` (an open set)
        manager?: string; // the manager session, when `by` is `manager`
        reason: string; // `interrupt`, `restart`, `clear`, `archive`, `daemon restarted`, `delivery failed`, `closed` (an open set)
      }
    > // a held write dropped unsent (ADR 0042 § 20)

  // routing audit (ADR 0042 § 16); entry kinds and reasons are open sets
  | Envelope<
      'routed',
      {
        target: string; // the manager whose inbox took the outcome
        entryId: string; // the inbox entry; copies to several managers share it
        kind: string; // `ask`, `done`, `blocked`, `info`, `stopped`, `crashed`, `restarted`, `idle`, `context-high`, … (an open set)
        waking: boolean; // wakes the manager, or waits as digest
      }
    > // one of this session's outcomes went to a manager's inbox; on the child's log
  | Envelope<
      'wake',
      {
        entries: string[]; // the entry ids the delivery carried
        superseded: string[]; // the entry ids they had replaced (coalescing)
      }
    > // a delivery to this manager, or entries riding along with the operator's message; on the manager's log
  | Envelope<
      'escalated',
      {
        reason: string; // `stuck`, `last_call`, `rate_limited`, `parent_down`, `storm`, `routing_off`, `unchained` (an open set)
        entryId?: string; // the entry that left the inbox, when there was one
        target?: string; // the manager whose inbox it left
      }
    > // an outcome of this session went to the phone instead of its manager; on the child's log

  // escape hatch
  | Envelope<'raw', { agent: string; data: unknown }>

  // any type added after this build shipped (§ 8); payload is opaque
  | UnknownEvent;

interface UnknownEvent {
  seq: number;
  ts: string;
  session: string;
  type: string; // none of the types above
  payload: unknown;
  parent?: string;
}

interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}
interface RateWindow {
  name: string;
  utilisation: number;
  resetsAt: string;
} // utilisation 0..1

interface CodeRef {
  path: string; // relative to worktree
  rev: string; // commit sha, or 'worktree' for uncommitted state
  range?: { startLine: number; endLine: number }; // 1-based, inclusive
}

interface Attachment {
  id: string; // from attach.end
  name: string; // as stored on the box: [A-Za-z0-9._-] only
  mime: string;
  size: number; // bytes
  image: boolean; // the box also sent it to the agent as an image block (png, jpeg, gif or webp within 5 MiB); on `file.offered`, the same rule says the device may show a thumbnail
}
```

Rules:

- `summary` on `tool.start` / `tool.end` is a one-line, human-readable string produced by the adapter (for example `Write src/foo.ts`, `Bash: pnpm test (exit 0)`). The PWA renders summaries and only fetches `input` / `output` on expand.
- `output` on `tool.end` is capped at 64 KiB by the adapter; longer output is truncated with a marker. Full output is available via the agent's transcript on the box if ever needed.
- `files.changed` is emitted by the daemon after any `tool.end` whose adapter flags a filesystem write, computed from `git status --porcelain` in the worktree. It reflects the full current set, not a delta.
- A `type` the receiver does not know is accepted with its payload untouched and kept in the log (§ 8).
- `msg.user.refs` are the code references rendered into the text sent to the agent. The daemon renders each ref as a fenced block with path and line range plus the referenced lines, so the agent sees the actual code.
- `msg.user.replyTo` is the `seq` of an earlier top-level `msg.user` or `msg.assistant` in the same log that this message answers. The device sends the seq, never the quote: the daemon reads the quoted text from the log (the raw message, never a rendering of it) and puts it before the message as a `>` block (capped at 20 lines and 4000 characters, `…` marking a cut) headed `In reply to your earlier message:` or `In reply to my earlier message:`, so the agent knows which message the operator means and the device can show the reply linked to its source. A `replyTo` that is not such a message in that log is `bad_params`: a seq from another session, a non-message row, or a subagent's row (`parent` set; its `msg.user` is the agent's prompt, not the operator's). The field is optional on both sides: a device that predates it never sends it and ignores it on rows, a daemon that predates it ignores the param (guards check the fields they know) and sends the message unquoted, and the row it logs carries no `replyTo`, so a newer device shows no chip rather than a wrong one.
- `msg.user.attachments` lists the files sent with the message (`adr/0020`), in the order the device named them in `agent.send`. The daemon renders each as a line `Attached: <absolute path on the box> (<mime>, <size>)` after the message and its code references, so the agent can open the file with its own tools; an `image` one is also sent to the agent as a base64 image content block. Absent when the message had none; a device that predates the field shows the text alone.
- `task.started` / `task.ended` bracket a tool call the agent runs as a task (`toolUseId` is that call's `tool.start.toolId`); `background` says the agent did not wait for it. `status` and `pr.published.action` are open sets: the receiver shows the string it gets and styles only the values it knows. `agentType` is absent when the agent did not name one; `tokens` when it reported no usage. `task.progress` rows between the two restate what the task is doing (its `description` replaces the strip's line while the task runs); a receiver may get none, one or many per task.
- `parent` is set on every event a subagent produced (its prompt as `msg.user`, its `msg.assistant`, `tool.start`, `tool.end`, `files.changed`, `hook.failed`, `raw`, …) and names the Agent call that spawned it, which is the `toolUseId` of a `task.started` in the same log. It is absent, never `null`, on top-level events, so a log without subagents is what it was before the field and a device that predates it ignores it. Nested subagents chain: a grandchild's `parent` is the child's own Agent call, so the tree is walked through `task.started` rows; the `task.*` rows themselves carry the `parent` of the agent that spawned the task (none at the top level). Task boundaries are not synthesised: a task with no `task.ended` when the session leaves `running` (its `session.state` `idle` or `ended`, or `session.cleared`) was interrupted, and the device shows it so. `ask` and `notify` are always top-level: the Flux tools reach the box over the control socket, not the agent's stream.
- `pr.published` is logged when the agent opens a pull request itself and when the operator opens one through `git.pr`, so a session's PR is always the latest `pr.published` in its log. `repo` and `identifier` are empty strings when the URL is not a GitHub pull request URL.
- `hook.failed` is logged only for a hook whose outcome is not `success`; `stderr` is capped at 2 KiB by the adapter. `exitCode` is absent when the agent did not report one.
- `manager.acted` is appended to the **target** session's log each time a manager agent (ADR 0025) successfully runs a mutating verb against another session: `open` (on the newly created session), `send`, `close` (archive) or `read`. `list` is read-only, has no single target and is not audited, so it is not an `action` value. `actor` is the manager's own session; `detail` is a short human-readable line. It is additive (§ 8): a daemon that predates it never emits it, and a device that predates it renders it as an opaque row.
- `manager.answered` is appended to the asking session's log, straight after its `ask.answered`, when a manager agent answers that session's open `ask` with `flux_session_answer` (ADR 0042 § 9). That `ask.answered` keeps `by: 'device'` and carries the optional `manager` (the answering manager's session), so a device that predates the field still reads a valid answer from a device. The answer is a new event type rather than a new `manager.acted` action because that `action` guard is a strict enum: a device that predates a new value would reject the whole `events.sync` page, while an unknown type renders as an opaque row (§ 8). `actor` is the manager's own session, `target` the asking session, `askId` the ask it settled, `detail` a one-line copy of the answer. The first answer to an ask wins, whoever gives it (a device, a manager, the timeout); a later `agent.answer` gets `not_found`, a later `flux_session_answer` `already_answered`.
- `msg.user.deferred` (ADR 0042 § 20) marks a write the box is holding: the session's context was over a threshold when the write would have started its next turn, so the box first sends the session one message (logged as a `msg.user` beginning `Flux:`) asking it to save its notes to `.flux/state.md`, then sends `/compact` itself (logged as a `msg.user`), and only then delivers what it held. The held writes go out as one turn, in arrival order with the operator's last; a held slash command goes alone before them. A held write is logged when it arrives, with every field it was sent with, so `agent.send` returns its `seq` as usual; delivery sends that logged message to the agent and logs nothing new. The session is reported `running` from the hold until the delivered turn ends, so there is one idle. A held write that will never be delivered gets a `write.dropped`. `draftOf` is the `seq` of a dropped write a device offered back as a draft and the operator resent, so other devices clear the same offer. A device that predates either field shows the held write as delivered, and the resend as a plain message.
- `write.dropped` is logged when a held write (`msg.user` with `deferred`) will never be delivered, and when a manager's `/compact` (ADR 0042 § 20) that waited for a turn the harness started never went (an interrupt, a close, reason `closed`, or a send that failed; `by` is `manager`, its row not `deferred`): the operator interrupted or restarted the session, it was cleared or archived, the daemon started after anything other than a self-update (after a self-update the held writes are delivered), or the agent could not be started to take them. `seq` names the held write, `by` and `manager` its sender. A device offers a dropped operator write back to the operator as a draft, whole (its text, attachments and refs from the logged `msg.user`), and treats it as reversing that message's `comment.sent`: the box puts those comments back to pending. Every open device shows the offer; dismissing it is local, and a resend carrying `draftOf` clears it everywhere. Additive (§ 8): a daemon that predates it never emits it, and a device that predates it renders it as an opaque row.
- `routed`, `wake` and `escalated` are the routing audit (ADR 0042 § 16), so every suppression and merge is visible. A `routed` is appended to a child's log in the same transaction as the inbox entry it names; a `wake` to a manager's log for each delivery, or for entries riding along with the operator's message (that `msg.user` keeps only the operator's text); an `escalated` to a child's log when an entry or outcome goes to the phone instead. Nothing emits them until routing is switched on (the last step 2 PR).
- `agent.spec` is what the agent reports it is running, as against the configured `model`/`effort` on `SessionSummary` (§ 7), which are what the session was asked for: `model` is the model id as the harness names it on its stream (Claude Code's `message_start` lines, the resolved id rather than the configured name on `init`; pi's assistant `message_end`; opencode names none), and `effort` is the level when the box can learn it — for Claude Code, from the newest assistant line of the transcript it writes under its projects directory, read at each turn's end, since its stream never says (ADR 0028), or from its confirmation of the operator's `/effort <level>`, logged at once (ADR 0031); absent when unknown, which is not the same as none: a row without an effort never unsays the effort on record. The box logs a row only when the pair differs from the last one in the session's log (a model alone differing by its model only), so the latest `agent.spec` in a log is the current spec and a session's first turn typically logs one row at its first model call (model alone) and one at its end (model and effort, once the transcript has a line). The device shows it as a chip in the toolbar and keeps it out of the timeline. Additive (§ 8): a daemon that predates it never emits it, and a device that predates it renders it as an opaque row.
- `file.offered` is logged when the agent offers the operator a file with `flux_file_send` (ADR 0036). The box has already copied the file into the session's attachments (§ 7, `attach.*`; under `<dataDir>/attachments/<session>/`, never a worktree), so `attachment.id` is read back with `attach.read` exactly as an inbound one is, and later edits to the source do not change it. `attachment.mime` is typed from the file's extension (`application/octet-stream` when unknown) and `attachment.image` says whether the device may show a thumbnail; `note` is the agent's line about the file, absent when it gave none. It is top-level, like `ask` and `notify`, and pushes nothing. Additive (§ 8): a daemon that predates it never emits it, and a device that predates it renders it as an opaque row.

- `turn.started` is logged when a turn begins: straight after the `session.state` row that takes a session from `idle` or `ended` to `running` (never from `waiting_user`: an answered ask carries the same turn on); with no state row for a turn the box starts while the session is already `running` (a held-write sequence's next step, ADR 0042 § 20); and at the first line of the agent's own `flux_compact` turn, which never shows the session running, or of a turn whose edge came while that `/compact` waited, which only its first line can tell apart. Each turn has exactly one. `provenance` lists, sorted, who the turn is for: `operator` (a device's write or create), `manager:<session>` (a manager's `flux_session_send`), `wake` (a daemon wake, ADR 0042 § 7) and `self` (the box's own sends: a held-write sequence's steps, the agent's `flux_compact`, a manager's `/compact`); a batch of held writes lists every sender. A write sent while a turn runs joins that turn's provenance on an agent that folds it in (Claude, and pi, whose follow-up run stays inside the turn), and starts its own on one that runs it after (opencode); the agent's own `/compact` counts only for its own turn, `["self"]`. A turn the agent started by itself (a background task finishing) carries an empty list. `writes` lists the seqs of the `msg.user` rows the turn took as its own, the delivered-as-they-arrived writes whose seq the box passed down (a held batch's and a sequence step's are not listed); a write folded into a running turn is in none, and on opencode a write queued behind a turn is listed by the turn that runs it. It is absent when empty. It is a record for routing: a device need not show it, though the PWA draws the `msg.user` a `["self"]` turn took (the latest top-level one logged since the previous `turn.started`, a `/compact` first) as the box's own message rather than the operator's.
- `compact.boundary` is logged once when Claude Code finishes compacting the conversation (a `/compact` turn, or an automatic compaction), carrying the before/after context sizes and how long it took. `result` is read from the `compact_result` on the separate status line Claude emits for the compaction (`success`, `failure`; an open set), defaulting to `success` when that line was not seen. The compaction is a black box with no incremental progress, so the device infers an indeterminate "Compacting…" indicator client-side — the session is `running`, the latest top-level `msg.user` is exactly `/compact`, and no `compact.boundary` has arrived since — and this event ends it. Additive (§ 8): a daemon that predates it never emits it, and a device that predates it renders it as an opaque row.

## 6. Ephemeral messages

Never logged, may be dropped.

```ts
type Ephemeral =
  | { type: 'delta'; session: string; forSeq: number; text: string } // streaming assistant text; forSeq is the seq the final msg.assistant will take
  | { type: 'typing'; session: string; deviceId: string } // optional, P2
  | { type: 'agent.status'; session: string; status: 'thinking' | 'tool' | 'idle' }
  | { type: 'agent.thinking'; session: string; active: boolean; estimatedTokens?: number } // a thinking block is open; the count is the agent's running estimate
  | { type: 'agent.context'; session: string; tokens: number; model: string; window?: number } // context in use after a model call: the prompt size and, when the box knows it, the model's window
  | { type: 'vcs.changed'; session: string; kind: string } // the agent changed git state (kind: 'push', …); the device refetches its changes data
  | {
      type: 'session.context';
      session: string;
      contextTokens?: number;
      contextLevel: string;
      ring?: true;
    } // the session's context size and level (ADR 0042 § 20): at each turn end, on a level change, and for every session with a size when a threshold changes
  | {
      type: 'session.attention';
      session: string;
      attention: string;
      lastStatus?: string;
      unreadSeq?: number;
    } // the tree row's chip, status line or unread seq changed (ADR 0042 § 17)
  | { type: 'session.parent'; session: string; parent?: string; chain?: boolean; down?: boolean } // the session's place in the manager tree changed: the whole position, an absent field meaning none or false
  | { type: 'device.revoked'; deviceId: string } // box → the device being revoked, then the box forgets its channel
  | { type: 'update.progress'; phase: 'fetching' | 'verifying' | 'installing' | 'restarting' } // self-update phase (ADR 0022)
  | {
      type: 'update.failed';
      reason:
        | 'bad_signature'
        | 'download_failed'
        | 'already_current'
        | 'unsupported'
        | 'disk_error';
    } // self-update aborted
  | { type: 'shell.output'; runId: string; stream: 'stdout' | 'stderr'; chunk: string } // command-runner output (ADR 0026)
  | {
      type: 'shell.exited';
      runId: string;
      code: number | null;
      signal: string | null;
      truncated: boolean;
    }; // command-runner exit
```

`agent.thinking` is sent with `active: true` when a thinking block starts, again with `estimatedTokens` as the agent reports progress (the box sends at most one report per 500 ms or per 100-token change), and with `active: false` when the block ends. The device shows the indicator while active and drops it on `active: false`, on the first streamed text, and when the session leaves `running`, since a turn that ends mid-thought never sends the stop.

`agent.context` is sent once per model call: `tokens` is the whole prompt size of that call, which is the context in use, and `model` is the model id. For Claude Code it comes from `message_start` (`input + cache_creation + cache_read`) as the response begins; for pi from the assistant `message_end` (`input + cacheRead + cacheWrite`) as it ends, since pi's per-message usage is that one call's. `window` is the model's context window when the box can name it (a hand-maintained table keyed by model-id prefix, overridable by `FLUX_CONTEXT_WINDOW`), and is omitted for an unknown model, in which case the device shows the raw token count with no percentage. `turn.ended.usage` is a per-turn sum and is not this.

`session.context` is live only, like every ephemeral: a device that misses one reads the same two values from its next `SessionSummary`, and a device built before it drops the unknown frame. `contextTokens` is absent after a clear, until the next model call. `contextLevel` is `ok`, `high` (shown amber) or `red`, judged against `flux.contextHighTokens` and `flux.contextRedTokens` (§ 7), each capped at 75% and 90% of the model's window when the box knows it; it is a loose string, so a later value never fails a cached guard. After a successful compaction `contextTokens` is the compaction's own post-compact count until the next model call, while the level stays where it was, since that count leaves out the system prompt and tools. `ring: true` is set only when a reading took the session into red and the box pushed `context-red` for it: never on a re-level from a threshold or window change, never when the operator was at the session (their write started or joined the turn, or they answered its ask), and never when all three notify toggles are off.

`session.attention` and `session.parent` are live only, like `session.context`: a device that misses one reads the same fields from its next `SessionSummary`, and a device built before them drops the unknown frame. Each is sent only when what it carries changed: `session.attention` after any logged event that moved the chip, the `status:` line or the unread seq (a chain manager's turn end re-checks its children, whose open inbox entries may have been delivered), `session.parent` after an operator tree call or an unarchive moved the session, and for a new session that has a parent. Neither is sent while the box's chain gate is closed. "Needs you" is what reached the operator: an open ask, a `blocked` or a crash of a session that is not routed, a field marshal's `done` whose `needs:` is not exactly `none`, or anything escalated to the phone; it clears on the session's next `operator` turn, its next `done` or `blocked`, for a routed session its manager's next send, and for a crash its next `running` (clearing only what the crash set); an escalated ask clears once answered (`waiting_user` to `running`). A routed session's open entry in its manager's inbox is `with_manager`.

`device.revoked` is the one ephemeral without a session. The box sends it on the channel of a device that has just been removed (`devices.remove`, or `flux devices rm` on the box) and then drops that channel: later frames from it are ignored, and a fresh handshake is treated as a stranger's (§ 3). A device that removed itself gets its `rpc.result` first, then the notice. On receipt the device forgets its keys and returns to pairing.

`forSeq` is the daemon's next seq for that session at the time the assistant message begins. If a tool call is logged in between (which takes that seq), the daemon sends a fresh `delta` with the corrected `forSeq` and an empty `text` to reset the client buffer. The client treats deltas as display hints only.

`update.progress` and `update.failed` are the other two session-less ephemerals, emitted by the daemon during a self-update (`daemon.update`, § 7, ADR 0022). `update.progress` names the phase the daemon has reached (`fetching` → `verifying` → `installing` → `restarting`); `update.failed` names the reason it aborted, the running daemon untouched. Like every ephemeral they are never logged and may be dropped. Success has **no** event: the daemon exits after the swap, the channel drops, and the device reconnects and reads the new `hello.version`, which is how it learns the update landed.

`shell.output` and `shell.exited` are the command-runner's session-less ephemerals (ADR 0026, § 7 `shell.*`). While an operator-started one-off command runs, its stdout and stderr stream as `shell.output` chunks (coalesced by the daemon before broadcast), and `shell.exited` ends it with the process's `code`/`signal` (one is null, as usual for a child exit) and `truncated` (true when the daemon killed the process on the 256 KiB output cap or the 10-minute wall-clock). `runId` ties them to the `shell.run` that started the run. Like every ephemeral they are **never logged** — command output touches neither the event log nor the database — and may be dropped; on reconnect in-flight output is simply missed. They carry no `session`: a run is not a session.

## 7. RPC methods

Device → box. Params are validated by type guards on the box (`rpcMethods`), results on the device (`rpcResults`); a result that fails its guard is a `bad_reply` on the device, never a trusted value.

| method                | params                                                                                                 | result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hello`               | `{ protocol: 2; client: string }`                                                                      | `{ protocol: 2; daemon: string; sessions: SessionSummary[]; vapidPublicKey?: string; agents?: ('claude' \| 'pi' \| 'opencode')[]; version?: string; home?: string; context?: boolean; alerts?: boolean; attention?: boolean }` (`agents`: the harness binaries the box found at start; absent means claude only. `version`: the daemon's app version, ADR 0021; absent from daemons before this shipped. `home`: the box's home directory, for showing a path as `~/…`; absent from daemons before this shipped. `context`: true from a daemon that tracks context size and takes the two context thresholds in settings, ADR 0042 § 20; absent before, when the device must not offer those settings. `alerts`: true from a daemon that stamps `alert` on live frames (§ 4, ADR 0042 § 13); absent before, when the device judges its own ring. `attention`: true from a daemon that computes the tree rows' data (`SessionSummary.attention`, `lastStatus`, `unreadSeq`, ADR 0042 § 17), sent while its chain gate is open; a session with no `attention` from such a box has no chip, and without the flag the device falls back to reading `waiting_user` as needs you) |
| `events.sync`         | `{ session; since: number }`                                                                           | `{ events: FluxEvent[]; complete: boolean }` (paged, 500 per call)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `sessions.list`       | `{}`                                                                                                   | `SessionSummary[]`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `sessions.cost`       | `{ session }`                                                                                          | `{ costUsd: number; usage: TokenUsage; turns: number }` (aggregated from `turn.ended`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `sessions.create`     | `{ repo; branch; base?: string; harness; title?; agent?; model?; effort?; parent?: string }`           | `SessionSummary` (`harness` is the runtime `claude`/`pi`/`opencode`; `agent` is the name of a saved Agent, ADR 0023 § 2, whose model/effort/role seed the session — `bad_params` for an unknown name; `model`/`effort` are loose non-empty strings the box compiles to harness flags, ADR 0023, and override the Agent's; all omitted to spawn on the box defaults. The resolved `role` is persisted on the box and appended to the system prompt, not returned on the wire; an Agent in `Settings.chainAgents` makes a `chain` session, and `bad_params` on a harness other than `claude`, or `conflict` while another non-archived parentless `chain` session, the field marshal, exists. `parent` (ADR 0042 § 1) puts the session under that live `chain` manager by the tree rules: `bad_params` while the chain gate is off, for a plain manager Agent, for a parent that is not a live `chain` manager, or past the depth limit, and `conflict` at 8 children; an older daemon ignores it)                                                                                                                                                                            |
| `sessions.createHelp` | `{ question: string }`                                                                                 | `SessionSummary` (opens a daemon-managed **Help** session, ADR 0008: the daemon creates a read-only session on its own throwaway help repo under `<dataDir>/help` — never a repo under `reposDir` — with the shared Help role and read-only tools applied inline, then delivers `question` as the first `msg.user` through the same path `agent.send` uses. `question` is trimmed and `bad_params` when blank. Same result shape as `sessions.create`.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `sessions.archive`    | `{ session; removeWorktree?: boolean; deleteBranch?: boolean; discard?: boolean }`                     | `{}` (closes the agent, marks the session archived; `removeWorktree` also `git worktree remove`s it, refused as `dirty` while it holds uncommitted files or unpushed commits unless `discard`, which forces; `deleteBranch`, only with `removeWorktree`, then `git branch -D`, `git_error` when git refuses, as for the default branch or one checked out elsewhere; a worktree already gone from disk is pruned from git instead, so its branch can still go; `bad_params` for a worktree outside the box's own worktrees directory, which the daemon never removes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sessions.unarchive`  | `{ session }`                                                                                          | `{}` (marks it not archived; `not_found` when its worktree is gone from the box; the next `agent.send` resumes the agent as it would after a restart)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `sessions.clear`      | `{ session }`                                                                                          | `{}` (the `/clear` of a terminal session: closes the agent and forgets its session id, so the next `agent.send` starts a fresh agent context in the same worktree; every open `ask` is answered `aborted` on its connection and logged `ask.answered by: 'aborted'` before the agent goes, then `session.cleared`; pending comments survive)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `sessions.rename`     | `{ session; title }`                                                                                   | `{}` (sets the session's title, the tab's label, archived or not; trimmed, `bad_params` when blank or over 200 characters; logged as `session.renamed`, which is how every device's tab learns the new name)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `sessions.setMeter`   | `{ session; on: boolean }`                                                                             | `{}` (turns the session meter on or off from the next write: while on, the text the agent is sent for each write, never the logged `msg.user`, ends with one line reading its context size, time on task and tokens; see § 7 Session meter. Kept on the session row, shown as `SessionSummary.meter`; nothing is logged)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `sessions.restart`    | `{ session; model?: string \| null; effort?: string \| null }`                                         | `{}` (settles the agent's open asks as aborted and closes it; the next `agent.send` respawns it resuming its context. `model`/`effort` (ADR 0032) replace the session's configured ones for this and every later spawn: a string sets one, `null` clears it to the box's default, absent keeps it; loose free-text like `sessions.create`, trimmed, a blank one `bad_params`, so what is typed is what the harness flag gets)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `sessions.setChain`   | `{ session; chain: boolean }`                                                                          | `TreeChange` (ADR 0042 § 1: sets or clears `chain` on a manager, closing its agent as `sessions.restart` does, and on every session losing `chain`; setting what is set changes nothing. On: the session must be a non-archived manager on `claude` (`bad_params`), idle or ended (`conflict` while `running` or `waiting_user`), and pass the tree rules, so a parentless one becomes the field marshal (`conflict` if one exists); it then adopts the parentless non-archived sessions it opened, oldest first, each as the tree rules allow (the child cap; a manager among them is left to be placed by hand). Off: its live children go to Unassigned, a `chain` one losing `chain` and its children in turn, and it leaves its own parent; each session losing `chain` must be idle or ended. `bad_params` while the chain gate is off)                                                                                                                                                                                                                                                                                                                               |
| `sessions.setParent`  | `{ session; parent: string \| null }`                                                                  | `TreeChange` (ADR 0042 § 1: puts a non-archived session under the live `chain` manager `parent` by the tree rules, its subtree with it, without closing its agent; a plain manager given a parent becomes a general in the same call, as `sessions.setChain` on. `null` sends it to Unassigned, `bad_params` for a `chain` manager with a parent, which cannot be detached. `bad_params` while the chain gate is off)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `agent.send`          | `{ session; text; commentIds?: string[]; replyTo?: number; attachments?: string[]; draftOf?: number }` | `{ seq: number }` (`bad_params` while the session is archived, a bare `/clear` included: the device reopens it with `sessions.unarchive` first. `draftOf` is the `seq` of a dropped held write this resends, copied onto the `msg.user`; an older daemon ignores it. A write may be held while the session saves its notes and compacts (ADR 0042 § 20): its `msg.user` carries `deferred` and `seq` is its as usual. `attachments` are ids from `attach.end`, each complete and the session's own, else `bad_params`; `too_large` when they total over 50 MiB; `conflict` when the session closed while the message was being prepared. A `text` that is `/clear` alone, whitespace trimmed, is `sessions.clear` (ADR 0034): no `msg.user` is logged, the agent's context goes, and `seq` is the `session.cleared` marker's; `commentIds` are left pending for the next message, and with `replyTo` or `attachments` it is `bad_params`, since there is no message for them to ride on)                                                                                                                                                                                    |
| `agent.answer`        | `{ session; askId; answer }`                                                                           | `{}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `agent.interrupt`     | `{ session }`                                                                                          | `{}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `comments.add`        | `{ session; ref: CodeRef; text }`                                                                      | `{ commentId }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `comments.remove`     | `{ session; commentId }`                                                                               | `{}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `git.status`          | `{ session }`                                                                                          | `{ files: FileStatus[] }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `git.diff`            | `{ session; path?: string; from?: string; to?: string }`                                               | `{ diff: string }` (unified, `from` defaults to `base`, `to` defaults to `worktree`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `git.show`            | `{ session; path; rev }`                                                                               | `FileContent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `git.log`             | `{ session; limit? }`                                                                                  | `{ commits: Commit[] }` (the commits the session added on top of its base, newest first, `limit` default 50; the base's own history is not listed, so a session that has not committed yet gets `[]`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `git.commit`          | `{ session; message; paths?: string[] }`                                                               | `{ sha }` (stages and commits `paths` only, or all changes incl. untracked; `bad_params` on an empty message, an empty list, `''`/`.` or a path outside the worktree; a renamed file needs both its paths)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `git.push`            | `{ session; setUpstream?: boolean }`                                                                   | `{ remote; branch }` (never forces; a branch's first push sets its upstream; `git_error` when detached, without a remote, or rejected by the remote)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `git.pr`              | `{ session; title; body?; base?; draft?: boolean }`                                                    | `{ url }` (`gh pr create` in the worktree; the branch's _open_ PR is returned instead if there is one, a closed or merged one is not; `base` defaults to the session's base when that is a branch of the repository, otherwise to gh's choice, the repository's default branch)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `fs.read`             | `{ session; path }`                                                                                    | `FileContent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `fs.write`            | `{ session; path; content: string; ifMatch?: string }`                                                 | `{ hash: string }` (P2; atomic, UTF-8, inside the worktree only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `fs.list`             | `{ session; path }`                                                                                    | `{ entries: { name; kind: 'file' \| 'dir' }[] }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `repos.list`          | `{}`                                                                                                   | `{ repos: { path; name; branches: string[] }[] }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `pair.request`        | `{ devPub; proof }`                                                                                    | `{ deviceId }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `push.subscribe`      | `{ subscription: PushSubscriptionJSON }`                                                               | `{}` (stored on the box, which sends pushes itself, `adr/0013`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `devices.list`        | `{}`                                                                                                   | `Device[]` (`current` marks the caller)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `devices.remove`      | `{ deviceId }`                                                                                         | `{}` (`not_found` if unknown; the device is told and cut off, § 6; self-removal allowed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `settings.get`        | `{}`                                                                                                   | `Settings`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `settings.set`        | `{ flux?: Partial<FluxSettings>; harnessConfig?: Partial<HarnessConfig>; agents?: AgentSpec[] }`       | `Settings` (the whole state after the patch; `bad_params` and nothing written if any part is invalid, including an unknown key, a blank Agent name, or two Agents with the same name; `agents` replaces the whole saved-Agents list; `agent_unavailable` when `flux.defaultHarness` names a harness the box did not find, see `hello.agents`; a `chainAgents` patch, the `Settings` field, is handled as described there)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `skills.list`         | `{}`                                                                                                   | `{ skills: Skill[] }` (every `<name>/SKILL.md` under the flux user's `~/.claude/skills`, by name; a dir without a readable `SKILL.md` is skipped, a missing skills dir is an empty list. A daemon too old to have the method answers `not_found`, which the device reads as "no skills" — no editor, no slash autocomplete — never a hard failure)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `skills.write`        | `{ name; body }`                                                                                       | `{}` (creates or overwrites `~/.claude/skills/<name>/SKILL.md`, making the `<name>/` dir as needed. `name` is a safe single path segment — `bad_params` for the empty string, `.`/`..`, a `/` or `\`, an absolute path or a control character, so nothing is ever written outside the skills dir)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `skills.delete`       | `{ name }`                                                                                             | `{}` (removes the skill's `<name>/` directory; a name that is not there is a no-op. `name` is validated as for `skills.write`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `daemon.update`       | `{ version: string }`                                                                                  | `{}` (self-update, ADR 0022: the daemon fetches that GitHub release, verifies its signature, atomically swaps its files and exits for the supervisor to restart. Returns at once; progress and failure come as the `update.progress` / `update.failed` ephemerals (§ 6), success as the reconnect's new `hello.version`. `unsupported` when the target is not valid semver, not newer than the running build, below the 1.0.0 floor, or the daemon runs from source)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `daemon.checkUpdate`  | `{}`                                                                                                   | `{ current: string; latest: string \| null; available: boolean; verified: boolean \| null; reason?: string }` (update discovery + a verify-only dry-run, ADR 0021/0022. `current` is the running build; `latest` is the newest **published** release version — the box queries `GET https://api.github.com/repos/<repo>/releases/latest` and reads `tag_name`, which already excludes drafts and prereleases — or `null` (offline, no release, API error); `available` is whether a newer, floor-satisfying release could be installed (false on a source build, below the 1.0.0 floor, up to date, or `latest === null`); `verified` is the fetch-and-verify dry-run of that available release (`true`/`false`) or `null` when none ran; `reason` (non-empty when set) names the not-available or not-verified cause: `source_build` \| `below_floor` \| `up_to_date` \| `unreachable` \| `bad_signature` \| `bad_hash` \| `malformed`. The dry-run NEVER applies, NEVER writes the install dir and NEVER runs the fetched bytes. A daemon too old to have this method answers `not_found`; the device treats that (and `unsupported`) as "cannot check" and degrades)     |
| `attach.begin`        | `{ session; name; mime; size: number }`                                                                | `{ attachmentId }` (`too_large` over 20 MiB; `not_found` for an unknown session)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `attach.chunk`        | `{ attachmentId; index: number; data: string }`                                                        | `{}` (`data` is standard base64 of at most 512 KiB raw; `index` runs from 0 in order; out of order, repeated, oversized or past the declared size is `bad_params`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `attach.end`          | `{ attachmentId; hash }`                                                                               | `{ path; size }` (`hash` is the sha256 hex of the whole file; a mismatch or fewer bytes than declared is `bad_params` and the partial file is deleted; `path` is where the box put it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `attach.read`         | `{ attachmentId; offset: number; length: number; session? }`                                           | `{ data; size; mime; name }` (a slice of a complete attachment, `length` at most 512 KiB, `bad_params` past that; `data` is standard base64, shorter than asked at the end of the file; `session`, sent by every current device, must exist and own the attachment, else `not_found` as for an unknown id, so one session's id never reads another's file)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `attach.delete`       | `{ attachmentId; session? }`                                                                           | `{}` (removes the file and its row, an unfinished upload included; `not_found` if unknown, and, as on `attach.read`, when `session` is given and does not exist or does not own it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `shell.run`           | `{ command: string; cwd?: string }`                                                                    | `{ runId }` (operator command runner, ADR 0026: spawns `sh -c <command>` with `cwd` defaulting to the repos dir — an optional `cwd` must resolve **inside** it (ADR-0018 `inside`), else `bad_params` — in a copy of the daemon env with every `FLUX_*` variable scrubbed plus `FORCE_COLOR=1`, and returns a `runId` at once. Output streams as the session-less `shell.output` / `shell.exited` ephemerals (§ 6), never logged, bounded to 256 KiB and 10 minutes. `conflict` when this device already has an active run — one at a time. Reachable only by a paired device; **no `flux_*` MCP tool exposes it and no agent can invoke it**.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `shell.interrupt`     | `{ runId }`                                                                                            | `{}` (escalates SIGINT→SIGTERM→SIGKILL on that run within a bounded budget, ADR 0017/0026. `not_found` for an unknown run or one belonging to another device, so a device can never see or kill another's run. A device disconnect or unpair kills its own active run — no orphaned processes.)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

```ts
interface SessionSummary {
  session: string;
  title: string;
  repo: string;
  branch: string; // the branch the session was created on, the one archive can delete
  head?: string; // where the worktree's HEAD is once the box has seen it move off `branch` (`session.head`), a detached HEAD as its short sha; absent until then, and from daemons before this shipped
  worktree?: string; // the worktree's absolute path on the box; absent from daemons before this shipped
  harness: 'claude' | 'pi' | 'opencode';
  model?: string; // the model the session spawns with: configured at create (ADR 0023) or set by a restart since (ADR 0032); absent on the box's default. Distinct from the running model, the log's latest `agent.spec` (§ 5)
  effort?: string; // the effort the session spawns with: configured at create (ADR 0023), set by a restart (ADR 0032) or in-band (ADR 0031) since; absent on the box's default
  state: 'idle' | 'running' | 'waiting_user' | 'ended';
  lastSeq: number;
  createdAt?: string; // when the session was created; the device orders tabs by it, never by activity. Absent from a daemon built before 2026-08-29; the device then orders by id
  updatedAt: string;
  archived?: boolean; // hidden from the tab strip, listed under Archived; `sessions.list` and `hello` carry archived sessions too
  worktreeExists?: boolean; // false once the worktree is gone from the box (removed on archive, or by hand): such a session cannot be reopened. Both absent from a daemon built before 2026-08-29, which listed live sessions only
  contextTokens?: number; // the prompt size of the last main-agent model call (ADR 0042 § 20); absent until the box has a reading, and after a clear
  contextLevel?: string; // `ok`, `high` or `red` against the context thresholds (§ 6 `session.context`), present with `contextTokens`; a loose string
  compactedAt?: string; // when the session last compacted successfully (a main-agent compaction boundary not marked failed, or pi's `compaction_end` not aborted and with no `errorMessage`)
  parent?: string; // the `chain` manager this session reports to (ADR 0042 § 1); absent when it has none
  chain?: boolean; // a `chain` manager, resolved from `Settings.chainAgents` at create or set by `sessions.setChain`/`setParent`; absent (never false) otherwise
  down?: boolean; // a `chain` manager whose agent cannot run (ADR 0042 § 10); absent (never false) otherwise
  meter?: boolean; // the session meter is on (`sessions.setMeter`); absent (never false) when off, the default
  attention?: string; // the tree row's one state chip (ADR 0042 § 17), by precedence `needs_you`, `down`, `crashed`, `paused`, `held`, `with_manager`, `running`, `idle`; a loose string. Absent while the box's chain gate is closed
  lastStatus?: string; // the `status:` of the session's last parseable report (ADR 0042 § 6), one line, capped at 120 characters
  unreadSeq?: number; // the seq of its newest unread-eligible event: not an audit row (`routed`, `escalated`, `manager.acted`, `manager.answered`, `wake`, `turn.started`) and not inside a wake row (from a `wake` to the next turn that is not `wake`-only)
}

interface TreeChange {
  adopted: string[]; // sessions the call put under the named one (a manager made `chain` adopting those it opened)
  unassigned: string[]; // sessions it left Unassigned: children of a session losing `chain`, or opened sessions that could not be placed (past the child cap, or a manager that must be placed by hand)
}

interface Device {
  deviceId: string;
  name?: string;
  pairedAt: string;
  lastSeenAt?: string; // set on each hello
  current: boolean; // the device making the call
}

interface Settings {
  flux: FluxSettings; // runtime settings, stored on the box, changeable while it runs
  env: EnvSettings; // set only by the daemon's environment; read-only here
  harnessConfig: HarnessConfig;
  agents?: AgentSpec[]; // saved Agents (ADR 0023 § 2); a `settings.set` `agents` patch replaces the whole list. Absent from a daemon built before this shipped, which the device reads as no saved Agents; the box that has it always sends it
  chainAgents?: string[]; // the saved Agents, by unique name, whose sessions are `chain` managers (ADR 0042 § 1); a patch replaces the whole list. See below
}

// `chainAgents` is top level, not an `AgentSpec` field, because the `AgentSpec` guard refuses
// unknown keys: a device cached before it would fail every `settings.get` once a `chain` Agent was
// saved. The box sends it only once `chain` can be set (until then a non-empty patch is
// `bad_params`). Each name must be a saved Agent with `manager` on: a name no Agent has (renamed or
// deleted, by this patch's `agents` or an earlier one) or whose Agent has `manager` off is dropped
// from the list, which the box logs; one whose Agent pins a harness other than `claude` is
// `bad_params`, for that Agent's `agents` patch too.

// A saved Agent (ADR 0023 § 2): a named, reusable preset picked at session create. `harness` pins
// the runtime when set (advisory: the create call's harness wins); `model`/`effort`/`role` are
// loose non-empty strings the box compiles to harness flags, each omitted when unset. `role` is
// appended after the Flux system prompt on both harnesses, never replacing it. `tools` is the
// Agent's tool policy (§ 4), omitted when unset (== mode `all`). Names are unique within the list;
// a blank or duplicate name fails `settings.set` with `bad_params`. `manager` (ADR 0025) opts the
// Agent into the audited fleet-control tools (list/open/send/close/read on OTHER sessions);
// omitted (never `false`) when off, which is every ordinary Agent.
interface AgentSpec {
  name: string;
  harness?: 'claude' | 'pi' | 'opencode';
  model?: string;
  effort?: string;
  role?: string;
  tools?: AgentTools;
  manager?: boolean;
}

// An Agent's tool policy (ADR 0023 § 4/§ 5). `all` is today's behaviour (the full toolset). `allow`
// and `deny` carry a non-empty `list` of loose tool names (built-ins such as `Bash`, `Edit`;
// suggested, not an enum); `list` is omitted for `all`/`none`, and present-but-for-`all`/`none`, or
// an empty/blank-membered list for `allow`/`deny`, fails `settings.set` with `bad_params`. `none`
// removes every non-Flux tool. The Flux tools (`flux_ask`/`flux_notify`/`flux_compact`/`flux_file_send`/`flux_help`) stay available in every
// mode — the box keeps them out of any denylist and they survive `none` (they ride on
// `--mcp-config`). The resolved policy is persisted on the box's session row (not on the wire
// summary) so a restart re-spawns identically.
interface AgentTools {
  mode: 'all' | 'allow' | 'deny' | 'none';
  list?: string[];
}

interface FluxSettings {
  reposDir: string; // absolute; where `repos.list` and `sessions.create` look (direct children only; a symlink to a repo elsewhere counts, under the link's name)
  defaultHarness: 'claude' | 'pi' | 'opencode'; // must be in hello.agents; settings.set answers agent_unavailable otherwise
  notifyOnAsk: boolean; // push on `ask`
  notifyOnIdle: boolean; // push on running → idle
  notifyOnDone: boolean; // push on `notify` done | blocked
  contextHighTokens?: number; // a session is `high` (amber) above this many tokens of context; default 150000, at least 50000 (ADR 0042 § 20)
  contextRedTokens?: number; // and `red` above this; default 300000, at least 120000 and above contextHighTokens, judged against the stored value of whichever a patch leaves out (`bad_params` otherwise). Both optional so a device's guard passes against a daemon from before them; the daemon that has them always sends both. Changing either re-levels every session at once, silently
  routing?: boolean; // the routing kill switch (ADR 0042 § 15), default true; sent, and accepted in a patch, only while the box's chain gate is open (`bad_params` otherwise). Setting it false sends every open ask and waking inbox entry to the phone now (an `escalated` row with reason `routing_off`), drops queued digest entries and returns the box to flat notifications; setting it true again routes only new events
}

interface EnvSettings {
  relayUrl: string;
  dataDir: string;
  daemonName: string;
  pushSubject: string;
  claudeCommand: string;
}

// The harness's global config files on the box, verbatim: ~/.claude/CLAUDE.md and
// ~/.claude/settings.json of the user the daemon runs as (ADR 0023). Empty string when a file is
// absent. `settingsJson` must be a JSON object on `settings.set`.
interface HarnessConfig {
  claudeMd: string;
  settingsJson: string;
}

// A box-side skill (`skills.*`): a `<name>/SKILL.md` file under the flux user's `~/.claude/skills`
// (Claude's skills convention). `name` is the skill's directory name, a safe single path segment;
// `body` is that file's contents. Flux only reads and writes these files — it is not an execution
// surface. Validated on `skills.write`/`skills.delete` so a name can never escape the skills dir.
interface Skill {
  name: string;
  body: string;
}
```

```ts
interface FileContent {
  content: string; // UTF-8 text, or base64 when `binary`
  binary: boolean;
  hash?: string; // sha256 hex of the whole file's bytes
  truncated?: boolean; // `content` is only the first 1 MiB; the file must not be written back
}
```

`git.show` and `fs.read` cap `content` at 1 MiB and set `truncated` instead of sending the rest; `hash` still covers the whole file. `binary` is set for anything that is not valid UTF-8 (a NUL in the first 8 KiB, or a decode failure), because a lossy decode would be written back as different bytes under the same hash; such a file cannot be edited.

Attachments (`adr/0020`): a file the operator attaches to a message goes over the channel in chunks, since every frame is capped at 1 MiB (§ 2) and the relay must stay ignorant. The device calls `attach.begin`, then `attach.chunk` for each 512 KiB of the file in order, then `attach.end` with the file's sha256, and names the id in `agent.send.attachments`; the box stores the bytes under `<dataDir>/attachments/<session>/<id>-<name>` (the name reduced to `[A-Za-z0-9._-]`, never inside a worktree) and lists them on the logged `msg.user`. Caps: 20 MiB per file, 50 MiB per message, 512 KiB raw per chunk and per `attach.read`. An upload with no `attach.end` within 10 minutes (the channel went away, say) and a complete attachment never named in an `agent.send` within 24 hours are deleted lazily, at daemon start and before the next `attach.begin`. A sent attachment stays until the session is deleted (`sessions.archive` with `removeWorktree`); a plain archive keeps it, so a reopened session can still show it. `attach.read` is for the device to show a sent image again (thumbnails) and to fetch a file the agent offered (`file.offered`, ADR 0036); it pages through the file 512 KiB at a time. An offered file is stored the same way, at most 50 MiB, is complete from the start, is never swept as unsent, and stays until the session is deleted.

`fs.write` writes `content` as UTF-8 to a temp file in the same directory, gives it the existing file's mode, and renames it over the file, so a reader never sees a half-written file. Every path a device names for `fs.read`, `fs.write`, `fs.list` or `git.show` at `worktree` must resolve, symlinks included, to somewhere under the session's worktree (`bad_params` otherwise; absolute paths and `..` are refused before touching the disk); a symlink that stays inside is read and written through, so the link survives. A path with a `.git` segment at any depth, in any letter case, before or after symlink resolution, is `bad_params`: editing the repository's own metadata (a submodule's included) can break the worktree or run code on the box. A path through a file or over a directory is `bad_params`; a missing directory, or a missing file when `ifMatch` is given, is `not_found`. With `ifMatch`, the write only happens when the file's current hash equals it; otherwise `conflict` and nothing changes, which is how two editors of one file find out about each other. Writes to one file are serialised on the box, so two devices saving with the same `ifMatch` get exactly one success; an agent writing the same file through its own tools is not in that queue, so device-versus-agent detection is best effort (an agent write between the check and the rename is lost). Without `ifMatch` the write is unconditional. The result's `hash` is the hash of what was written, for the next `ifMatch`.

Session meter: while a session's meter is on (`sessions.setMeter`, off by default), the box appends one line to the text the agent is sent for each write, for example `meter: ctx 142k / 150k, 47 min on task, 3.1M tokens`. It is a reading, never an instruction. `ctx` is the session's context size (`contextTokens`) over the amber threshold (`flux.contextHighTokens`, capped by the model's window as § 6 `session.context` is); the time and tokens count from the write that started the current run from idle (a write a nudge sequence held, from its own turn's first model call; a command that only sets or shows something, such as `/model`, starts no run; the run ends when the session goes idle, so a turn the session starts by itself carries no time or tokens), the tokens being the prompt sizes of the main agent's model calls in that run summed, the nudge sequence's own excluded. The size is rounded down, so a session just under the threshold never reads as at it. A part the box does not know is left out, and a write that starts a run has no time or tokens yet. Slash commands, and the turns and held writes of a nudge sequence (ADR 0042 § 20), never carry it. The logged `msg.user` keeps the operator's text; the line is not an event.

Error codes: `bad_params`, `not_found`, `not_paired`, `agent_unavailable`, `git_error`, `gh_error`, `conflict`, `dirty`, `too_large`, `unsupported`, `internal`. `unsupported` is returned by `daemon.update` for an update target the daemon refuses outright (ADR 0022): not valid semver, not newer than the running build, below the 1.0.0 floor, or a daemon running from source. `too_large` is returned by `attach.begin` for a file over 20 MiB and by `agent.send` for attachments totalling over 50 MiB. `conflict` is returned by `agent.send` for a message the session closed under while it was being prepared (an archive or restart from another device), by `fs.write` when `ifMatch` does not match the current file, and by `shell.run` (ADR 0026) when the calling device already has a command running. `dirty` is returned by `sessions.archive` with `removeWorktree` when the worktree holds uncommitted files or commits the delete would lose (ADR 0039: reachable from HEAD, and from the session's branch when `deleteBranch`, but from no remote-tracking ref and no surviving local branch) and `discard` is not set; the message is lines of plain text saying what is at risk and listing those commits (short sha, subject, `(possibly merged)` when `git cherry` finds the patch on a remote default branch or an upstream), for the device to show before asking again with `discard`.

`git_error` and `gh_error` carry the tool's own stderr (or stdout when stderr is empty, as for "nothing to commit") as the message, so the device shows what git or gh said. `gh_error` also covers `gh` missing from the box's PATH, with the message `gh not found on PATH`. Git actions emit no events, except that `git.pr` logs `pr.published` (§ 5) so the session's PR has one source; the device refreshes `git.status` and `git.log` after each one (`adr/0014`).

## 8. Versioning

`protocol: 2` is exchanged in `hello`, in both handshake hellos (`v`) and in the relay's first message. Additive changes (new event types, new optional fields, new RPC methods) do not bump the version. Removing or changing the meaning of anything bumps the version.

The `daemon.update` method, the `update.progress` / `update.failed` ephemerals and the `unsupported` error code (self-update, ADR 0022) are all additive: a new method, two new session-less ephemerals and a new error string, none of which change an existing shape, so `protocol` stays 2. `daemon.checkUpdate` (update discovery + the verify-only dry-run, ADR 0021/0022) is additive in the same way — one new method, no existing shape changed — so a PWA served after it ships may hit an older self-updated daemon that lacks it; that daemon answers `not_found`, which the PWA treats as "cannot check" and degrades, never a hard failure.

The `manager.acted` event and the optional `AgentSpec.manager` boolean (the manager agent, ADR 0025) are additive in the same way — one new event type and one new optional field, no existing shape changed — so `protocol` stays 2. The manager surface adds **no** RPC method: it is control-socket-only, agent↔daemon. A device that predates the event renders it as an opaque row (§ 8); a daemon that predates the field refuses an `agents` patch carrying it as `bad_params`, and a device that predates it fails `settings.get` once a manager Agent is saved, because the `AgentSpec` guard refuses unknown keys. Guards check only the fields they know where they accept unknown keys (event payloads, `SessionSummary`, the top level of `Settings`), not for `AgentSpec`, `AgentTools` or a patch.

The `manager.answered` event and the optional `ask.answered.manager` field (`flux_session_answer`, ADR 0042 § 9) are additive in the same way: one new event type and one new optional field, no existing enum gains a value (`ask.answered.by` stays `'device'` for a manager's answer, and `manager.acted.action` keeps its four values), so `protocol` stays 2. No RPC method is added: the tool reaches the box over the control socket. A cached device that predates them shows a manager's answer as answered from a device, and the `manager.answered` row as an opaque row, until it reloads; its guards accept both (the `ask.answered` guard checks only the fields it knows, and an unknown event type passes `fluxEvent.is`), so its sync never fails. A daemon that predates them never emits either.

The optional `session` on `attach.read` and `attach.delete` is additive in the same way: a new optional param, so `protocol` stays 2. It is optional only for the device that predates it, whose reads and deletes name no session and are served as before; an older daemon's guards check only the fields they know, so a newer device's `session` passes and is ignored there. The next version bump makes it required.

The `file.offered` event and the `offerBytes` limit (the agent offering a file, ADR 0036) are additive in the same way: one new event type, no RPC method (the tool reaches the box over the control socket and the device reads the file with the existing `attach.read`), no existing shape changed, so `protocol` stays 2. A device that predates the event renders it as an opaque row; a daemon that predates it never emits it.

The `sessions.createHelp` method (the "Ask about Flux" entry point, ADR 0008) is additive in the same way — one new method whose result reuses the existing `SessionSummary`, no existing shape changed — so `protocol` stays 2. It adds no event type: a Help session reuses the normal session machinery (`session.created`, `msg.user`, …) on a daemon-managed throwaway repo. A PWA served after it ships may hit an older self-updated daemon that lacks it; that daemon answers `not_found`, which the device can degrade (hide the entry point), never a hard failure.

The `shell.run` / `shell.interrupt` methods and the `shell.output` / `shell.exited` ephemerals (the operator command runner, ADR 0026) are additive in the same way — two new methods and two new session-less ephemerals, no existing shape changed — so `protocol` stays 2. They add no event type: command output is ephemeral by design and is never logged. A PWA served after they ship may hit an older self-updated daemon that lacks them; that daemon answers `not_found`, which the device degrades (it hides the command-runner entry point), never a hard failure.

The `skills.list` / `skills.write` / `skills.delete` methods (box-side skill files under the flux user's `~/.claude/skills`) are additive in the same way — three new methods, no existing shape changed — so `protocol` stays 2. A PWA served after they ship may hit an older self-updated daemon that lacks them; that daemon answers `not_found`, which the PWA reads as "no skills" and degrades (no skills editor, no slash-command autocomplete), never a hard failure.

Held writes (ADR 0042 § 20, build step 1) are additive in the same way: `msg.user.deferred` and `draftOf`, `agent.send.draftOf` and the `write.dropped` event are a new optional field, a new optional param and a new event type, and no existing enum gains a value, so `protocol` stays 2. A cached device shows a held write as delivered, a dropped one's row as opaque, and offers no draft, until it reloads; its guards accept all of it (`msg.user`'s guard checks only the fields it knows, and an unknown event type passes `fluxEvent.is`), so its sync never fails. A newer device against an older daemon never sees either field, and its `draftOf` is ignored. The session is reported `running` through the hold with the existing `running` state, so a cached device rings once, at the end. The `restarted` push (a daemon start that dropped held writes) has a type an older service worker does not know, so it shows under its default title.

Turn provenance (ADR 0042 § 4, build step 2) is additive in the same way: `turn.started` is one new event type whose fields are optional (`provenance`, loose strings; `writes`, seqs), so a later source never fails a guard, and `protocol` stays 2. A cached device that predates it shows each one as an unknown row (its type, the payload behind a tap) until it updates.

Context size (ADR 0042 § 20, build step 1) is additive in the same way: `turn.ended.contextTokens`, `SessionSummary.contextTokens`, `contextLevel` and `compactedAt`, `hello.context`, the two optional threshold settings and the live-only `session.context` ephemeral are all new optional fields or a new ephemeral, so `protocol` stays 2. A cached older device drops the unknown frame, ignores the new fields and never sends the new settings keys (it patches only the fields it knows); a newer device offers the thresholds only when `hello.context` is true, since an older daemon's patch guard refuses unknown keys. The `context-red` push (the box's Web Push payload, not a wire message) has a type an older service worker does not know, so it shows under its default title.

The alert stamp (ADR 0042 § 13) is additive in the same way: the envelope's `alert` and `hello.alerts` are new optional fields, so `protocol` stays 2. A cached older device ignores both and rings by its own rule; a newer device with an older box sees no `hello.alerts` and does the same. The stamp, the flag and the device's ring shipped in one release, so no box stamps without devices that honour it, and no device waits on a stamp no box sends.

The tree rows' data (ADR 0042 § 17) is additive too: `SessionSummary.attention`, `lastStatus` and `unreadSeq`, `hello.attention` and the two frames `session.attention` and `session.parent` are optional or new, so `protocol` stays 2. `attention` is a loose string, so a later chip never fails a cached guard.

The manager tree's state (ADR 0042 § 1, build step 2) is additive in the same way: `Settings.chainAgents` and `SessionSummary.parent`, `chain` and `down` are new optional fields, so `protocol` stays 2. `chainAgents` sits at the top level of `Settings`, whose guard accepts unknown keys, so a cached device's `settings.get` still passes; the device offers it only behind `hello.hierarchy` (a later step), since an older daemon's patch guard refuses the key. The tree fields are absent on every session outside the tree, so its summary is unchanged.

The operator's tree calls (ADR 0042 § 1) are additive too: `sessions.setChain` and `sessions.setParent` are new methods, and `sessions.create`'s `parent` a new optional param, so `protocol` stays 2. Both methods answer `TreeChange`: the sessions the call put under the named one, and those it left Unassigned (children of a session losing `chain`, or sessions it opened that could not be placed: past the child cap, or a manager that must be placed by hand), the named session never among them. A daemon that predates them answers `not_found` for the methods and ignores `parent`, so a device offers them only behind `hello.hierarchy`. Until the chain gate flips, a daemon that has them refuses all three as `bad_params`.

The routing audit events (ADR 0042 § 16, build step 2) are additive in the same way: `routed`, `wake` and `escalated` are three new event types whose entry kinds and reasons are loose strings, so a later value never fails a guard, and `protocol` stays 2. A cached device renders them as opaque rows until it reloads.

The app version (semver) is a separate thing, exchanged in the `hello` RPC result as `version` (§ 7, ADR 0021), never in the handshake hellos (those bytes are bound into key derivation, § 3). It is distinct from `protocol`: it moves every release, while `protocol` only changes on a breaking wire change. Being optional, adding it is additive and does not bump `protocol` — a daemon built before it shipped simply omits it, and the device feature-detects rather than assuming it is present. Version 2 (2026-08-29) changed key derivation to bind the handshake transcript (§ 3, `adr/0019`), so version 1 and 2 peers derive different keys: the relay refuses a version 1 join with `bad_version`, a box answers a version 1 device hello with its own version and no channel, and a device shown a box hello with another version reports `bad_version` rather than waiting on a channel that cannot decrypt.

Unknown event types are version skew, not corruption. A receiver accepts any envelope whose `type` is a string it does not know, with whatever `payload` it carries, both as a live `event` message and inside an `events.sync` page; dropping it would leave a gap in `seq` and force a sync that can never complete. The event is kept in the log and rendered like `raw`: the type name and the payload as opaque JSON. A known type whose payload fails its guard is still rejected.
