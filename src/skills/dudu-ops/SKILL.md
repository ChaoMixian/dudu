---
name: dudu-ops
description: Inspect and operate the dudu instance a Bot runs inside — REST endpoints, logs, sessions, sources, and the safe restart procedure. Read this before touching dudu's own server, rebuilding it, or restarting it.
---

# Operating your own dudu

You run inside a dudu instance. This skill is the map of that instance: where its files are, which endpoints exist, how to restart it without losing your turn.

Paths are relative to the **workspace root**, which is two levels above your own directory (`bots/<bot-id>` → workspace). Call it `$WS`.

## What is where

| Path | What it holds |
| --- | --- |
| `$WS/.dudu/config.json` | Instance config: `port`, `providers`, `token`, `defaultProvider`, `defaultModel`. The `token` is the access token; never print or send it. |
| `$WS/.dudu/state.sqlite` | Every event, message, source and Bot thread (WAL mode). Do not write to it directly; use the API. |
| `$WS/bots/<bot-id>/` | One Bot: `bot.json`, `BOTS.md`, `SOUL.md`, `MEMORY.md`, `memory/`, `skills/` (shared), `work/`, `home/`, `artifacts/`, `.pi/session.jsonl`. |
| `$WS/skills/` | Workspace-wide skills, shared by every Bot. |
| `$WS/connectors/` | Connector configs (MCP servers, WeChat, etc.), owned by Settings. |
| `$WS/.dudu/skills.json` | Install metadata: source, built-in version, disabled flag. |

## REST surface

Everything under `/api` needs `Authorization: Bearer <token>`, except `/api/auth/*` and `/api/setup/*`.

- `GET /api/state` — bots, messages, statuses, connectors, providers. The frontend's only source of truth.
- `POST /api/messages` — `{botId, conversationId, text, attachments?}` → creates a user message and wakes the Bot. `conversationId` defaults to `default`.
- `GET/POST /api/bots/...` — Bot settings; `GET /api/bots/:id/session/history` for the agent transcript.
- `GET /api/sources`, `POST /api/sources/trigger` — timers/cron/webhooks attached to a Bot.
- `GET /api/skills`, `POST /api/skills/install`, `PUT /api/skills/:slug {enabled}` (built-in skills only), `DELETE /api/skills/:slug`.
- `PUT /api/password {currentPassword, newPassword}` — rotates the access token; every other session is logged out.
- `GET /api/events` — server-sent events; the UI subscribes instead of polling.

A curl against `127.0.0.1:<port>` from a shell tool is the fastest way to verify dudu behaviour. Read the token from `config.json` in the same command and never echo it:

```bash
TOKEN=$(python3 -c "import json;print(json.load(open('$WS/.dudu/config.json'))['token'])")
curl -s -o /dev/null -w '%{http_code}\n' -H "Authorization: Bearer $TOKEN" http://127.0.0.1:<port>/api/state
```

## Restarting dudu safely

A restart kills your process, so it must be triggered by something outside it:

1. A detached script that sleeps ~45 s, then stops the old process and starts the binary.
2. A one-shot `once` event source registered first, so the new process wakes you afterwards and you can report what happened.

Never restart in the same tool call that also has work left to do, and always compare the old and new PID: same PID means the restart did not happen.

Logs: the server log and the restart log live in the launcher's `~/.cache` (`dudu-server.log`, `dudu-restart.log`); a restart log entry looks like `old pid: N` / `server up after Ns (HTTP 401)` / `new pid: M`.

## Common traps

- The frontend treats `GET /api/state` as its login guard: if a field it validates is missing, the token is cleared and the page falls back to the login screen. When adding a field, keep it always present (empty array instead of `undefined`).
- A freshly started instance is not "set up" until `PUT /api/setup {completed:true}`; otherwise every page bounces to login.
- Session files grow to megabytes and are compacted automatically; `/api/bots/:id/session/history` pages backwards, so read what you need instead of the whole file.
- Group conversations are text only: no attachments, no shared workspace.
