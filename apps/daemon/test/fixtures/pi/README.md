# pi fixtures

Raw stdout of `pi --mode rpc`, exactly as emitted, one file per run. Captured on 2026-12-12 with pi 0.84.4 under `--provider ollama --model gemma4:latest --thinking off`, against a local Ollama, so a capture needs no Anthropic key and costs nothing. The model is priced in the capture's own pi config (below) at a nominal $1 in, $5 out per million tokens, so the cost path is exercised with non-zero numbers; the dollar figures in the fixtures are made up, the token counts are real. `--thinking off` is passed because a provider's signed thinking blocks are opaque base64 the repo's secret scanner refuses; gemma4 ignores it and thinks anyway, with unsigned blocks, so `tools`, `flux-tools` and `interrupt` carry thinking events, which the parser drops. The daemon itself only passes `--thinking` when a session sets an effort. Never edit these by hand; re-capture with `capture.ts` when pi changes shape or the Flux prompt changes (engineering.md § Testing). `src/pi/pi-fixtures.test.ts` fails when a fixture's prompt no longer matches the one a flat session gets from `src/flux-prompt.ts`.

| file               | prompt                                                                                                                                                                            | notes                                                                                                                                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text-reply.jsonl` | `Reply with exactly the word: pong`                                                                                                                                               | session id `11111111-…`, new                                                                                                                                      |
| `tools.jsonl`      | `In one step, call two tools at once: read notes.txt in the current directory, and run \`ls\` with bash. Then reply in one short sentence with what you found.`                   | cwd holds `notes.txt`; a `read` and a `bash` call run in parallel                                                                                                 |
| `flux-tools.jsonl` | `Call flux_notify with summary 'starting' and level 'info'. Then call flux_ask with question 'Red or blue?' and options ['red','blue']. Reply with just the answer you received.` | the Flux extension loaded; a fake control socket answered `blue`                                                                                                  |
| `interrupt.jsonl`  | `Use the write tool to write the numbers from 1 to 300, one per line, to numbers.txt. Then say done.`                                                                             | `{"type":"abort"}` sent at the first `text_delta`; the model had already called `write` and `flux_notify` (the fourth try; the first three called `bash` instead) |
| `resume.jsonl`     | `What single word did you reply with earlier in this conversation? Answer with just that word.`                                                                                   | same `--session-id` as `text-reply`, a new process: pi resumed the session file                                                                                   |
| `bad-model.jsonl`  | `hi`                                                                                                                                                                              | `--model no-such-model`; pi exits 0, the failure is an assistant message with `stopReason: error`; `bad-model.stderr.txt` is pi's stderr                          |

Every run was started as the daemon starts pi for a flat session (`src/pi/spawn-pi.ts`, `src/for-agent.ts`), plus `--thinking off`:

```
pi --mode rpc --provider ollama --model gemma4:latest \
   --session-dir <dir> --session-id <uuid> --no-approve --no-extensions --no-skills \
   --no-prompt-templates --thinking off \
   --extension apps/daemon/src/pi/flux-pi-extension.ts \
   --append-system-prompt "<fluxPrompt.system(fluxPrompt.operatorReply), src/flux-prompt.ts>"
```

with `FLUX_CONTROL_SOCKET` pointing at the fake socket and `FLUX_SESSION=fixture` in the environment.

## Re-capturing

Point pi at Ollama through a pi config directory of its own, so your `~/.pi/agent` (and its auth) is never touched. With `ollama pull gemma4:latest` done, write `<dir>/models.json`:

```json
{
  "providers": {
    "ollama": {
      "baseUrl": "http://localhost:11434/v1",
      "api": "openai-completions",
      "apiKey": "ollama",
      "compat": { "supportsDeveloperRole": false, "supportsReasoningEffort": false },
      "models": [
        {
          "id": "gemma4:latest",
          "cost": { "input": 1, "output": 5, "cacheRead": 0.1, "cacheWrite": 1.25 }
        }
      ]
    }
  }
}
```

(`apiKey` is a placeholder; Ollama ignores it.) Then run each scenario:

```
PI_CODING_AGENT_DIR=<dir> FLUX_PI_PROVIDER=ollama FLUX_PI_MODEL=gemma4:latest \
  FLUX_CAPTURE_DIR=<workdir> node apps/daemon/test/fixtures/pi/capture.ts <scenario> <outDir>
```

`scenario` is one of the file stems above. `FLUX_PI_PROVIDER` and `FLUX_PI_MODEL` default to `anthropic` and `claude-haiku-4-5`. `FLUX_CAPTURE_DIR` reuses one working directory across runs: `resume` needs `text-reply` to have run first into the same session dir. The script spawns pi, answers the control socket, writes `<scenario>.jsonl`, `<scenario>.stderr.txt` and `<scenario>.meta.json` (exit code and arguments) to `outDir` and runs the mechanical scrub over them (`../../scrub-fixtures.ts`, engineering.md § Testing). Copy the `.jsonl` and `.meta.json` here, and `bad-model.stderr.txt`. The meta file records pi's exit code, signal and the non-path arguments, so the notes above are checked in, not remembered. Update the version and date above, then move the test expectations to the new captures. A local model's ids, token counts and wording change on every capture, and it may need a few tries to call the tool a scenario is after; re-run a single scenario into a fresh `FLUX_CAPTURE_DIR` (except `resume`, which needs the `text-reply` one).
