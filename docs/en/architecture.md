# Architecture

[中文](../architecture.md) · English

## Overview

```text
Browser (React)
      │ HTTP / SSE
      ▼
dudu server (Bun)
      ├── Store (SQLite)
      ├── Scheduler ──► Pi AgentSession
      ├── ConnectorRegistry (built-in / command / http / mcp)
      ├── WeixinService ──► official QR login + getupdates long-poll
      ├── SkillStore ──► workspace skills/
      └── Computer / BotdSupervisor ──► Xvfb / Xfce / voxl
```

Workspace files are the source of truth for configuration and Bot data. SQLite stores the event queue, chat timeline, Bot-to-Bot history, run state, and session paths.

## Store

`Store` is the central persistence layer and event bus.

- `events`: the Agent inbox. Includes seq, source, priority, delivery, inbox state, and the original body.
- `messages`: the main chat timeline. Includes normal messages, questions, reactions, Bot-to-Bot notices, and attachment metadata.
- `bot_messages`: Bot-to-Bot message bodies.
- `sessions`: the Pi session path for each Bot.
- `runs`: the start, end, and state of each run.

`publish()` writes an event and notifies listeners. SSE uses it for replay, and the Scheduler only reacts to `delivery="wake"`. `pending()` / `pendingSeq()` are the Agent input queue; `mark()` advances inbox state.

`delivery` has three levels: `wake` starts a run immediately; `digest` does not wake, but is attached to the next prompt as a workspace-change summary; `ignore` is UI/telemetry only. User reactions are `wake` (direct feedback; the Bot may choose not to reply). Each Bot has its own `context_seq`, so digest facts are consumed once, on the next real run.

The dedupe key is `botId + sourceId + dedupeKey`. Event IDs are globally unique. On restart, `delivering` returns to `pending`.

## Scheduler

Each Bot has exactly one Pi session and one model execution loop at a time.

- **Idle**: take all pending events and deliver them as one prompt in `seq` order; mark them all `delivering` and create one run.
- **Running**: new events follow priority; `high` uses steer and the rest use followUp. Web, WeChat, Bot-to-Bot messages, and reactions are `high`, so they arrive after the current tool round; the steer prompt tells the Bot to treat them as corrections or additions without abandoning the current task.
- Any event with `delivery="wake"` wakes the Scheduler, including Bot-to-Bot messages and events submitted by the Agent itself; it does not wait for the next human message.
- The decision lock only covers short enqueue logic, not the whole model turn.
- `agent_end` does not settle the run; `agent_settled` does.
- Pause/stop clears the SDK queue, aborts the turn, and cancels pending input in the inbox.
- When no model is available, pending events stay queued and resume after configuration is fixed.

Bot-to-Bot communication has a per-pair automatic turn budget. Beyond the threshold, messages are still recorded but do not wake the receiver immediately; they are included in its next digest. A human message resets the budget for that pair.

## Messages and events

Human message:

```text
POST /api/messages
  → write the user bubble to messages
  → write message.web to events (delivery=wake)
  → the Scheduler delivers it to the Agent
```

Bot-visible reply:

```text
message_send
  → write the message to messages
  → no new wake delivery
```

Bot-to-Bot:

```text
message_send route={kind:'bot'}
  → record the body in bot_messages
  → write message.bot to events (delivery=wake) for the receiver
  → write one bot_out / bot_in notice to each side's messages
```

`messages.kind` supports `message`, `ask`, `reaction`, `takeover`, `bot_out`, and `bot_in`. Attachments are copied into the Bot's `artifacts/`; messages store only metadata and authenticated URLs.

Inbound WeChat:

```text
WeixinService.getupdates
  → writes a user message to the main timeline
  → publishes message.weixin with payload.externalReply = <connectorId>__send_text
  → Scheduler delivers to the bound Bot
  → the Bot calls send_text: sends to WeChat and writes the reply to the main timeline
```

WeChat is a connector bound to one Bot. It does not introduce a Route/channel abstraction or change the main timeline.

## Identity files

`createPi` injects three Bot files with separate ownership:

- `BOTS.md`: generated from `bot.json` by dudu and rewritten on every load or rename; read-only for the Bot.
- `SOUL.md`: created from a template, then owned by the Bot — what it is for, how it talks, what it must never do.
- `MEMORY.md`: an index with one line per fact, newest first; details go into `memory/<topic>.md` and the index line points to them.

`ensureBotFiles` only creates `SOUL.md` and `MEMORY.md` and never overwrites them; the early empty `# Memory` template is upgraded once to the new index wording.

## Skills

`SkillStore` manages `<workspace>/skills/`. Built-in skills are declared in `src/core/builtin-skills.ts`, live under `src/skills/<slug>/`, and are compiled into the binary with `import ... with { type: 'text' }`; `syncBuiltins()` restores or overwrites them by version on startup and never rewrites a skill the user switched off. `createPi` adds that directory to `additionalSkillPaths`; installing or removing a skill invalidates every Bot, so the next idle session reloads the skill list.

The `openui` built-in's `reference/*.md` are not hand-written: `scripts/gen-openui.ts` generates `src/skills/openui/reference/` and `src/core/openui-schema.json` from `@openuidev/intelligent-ui-library`'s prompt and JSONSchema, and a drift test in `tests/openui.test.ts` fails when the committed files diverge. The server validates `message_send`'s `ui` with the same schema in `src/core/openui.ts`; `src/web/ui/GeneratedUI.tsx` lazy-loads the renderer.

## Groups

A group is a shared timeline separate from Bot private chats. It is not a fake Bot and does not change the current web/bot `Route` semantics. `groups`, `group_members`, and `group_messages` live in SQLite. Members are Bots; the user is always a participant.

- A user group message wakes every member through a `message.group` event, and each Bot decides whether to reply; mentioned Bots receive a high-priority hint. Bot-authored group messages only reach peers as a digest and do not wake them.
- Bots reply with the `message_send` route `{kind:'group', id:'<groupId>'}`. Group messages do not wake other Bots.
- The group page supports text only; attachments and shared workspaces are outside the current scope.

## Computers

- Each Bot has its own desktop. A supervisor inside the dudu process owns Xvfb, the window manager, the private HOME, D-Bus, and voxl.
- Agent computer tools are a built-in dudu capability that calls `Computer.cua()` directly, with no connector, MCP, or HTTP hop.
- Desktops are restored at dudu startup by default (configurable in Settings). The first computer tool call also starts a stopped desktop, and Bots can call `status` / `start` / `stop` directly.
- dudu proxies voxl HTTP and WebSocket through `/api/bots/:botId/computer/live/`; remote access needs no extra voxl port.
- Browsers need HTTPS or localhost for WebCodecs to decode the live stream.
- Same-UID desktop sessions are not a security sandbox.

## Shell tool

dudu overrides pi's built-in `bash` with a custom tool of the same name, so there is one implementation: foreground runs still use pi's own shell backend, only with a deadline.

- Foreground commands default to a 120 second timeout (override with `timeout`); the timeout message points at `background=true`.
- `background=true` starts a detached process group whose output goes straight to `artifacts/shell/<jobId>.log`, returning the job id, pid and log path immediately.
- `bash_jobs` handles `list` / `output` / `kill`: `output` returns log bytes after a byte offset so polling never re-reads the whole file; `kill` sends SIGTERM and SIGKILLs the process group two seconds later.
- Jobs live in the dudu process and are cleaned up in `app.close()`, so no orphans are left behind.

## Advanced mode and the tool panel

- `advancedMode` is a global setting, off by default, stored in `config.json`. File browsing, terminal, and Session streaming are also checked on the server.
- The right panel is owned by `BotPage`, spans the full height, and is independent of the conversation area. Files / Terminal / Session / Computer open as browser-like tabs; the menu at the left of the tab bar searches, switches, and closes tabs, and overflowing tabs fade at the edge. Panel content and tabs are saved per Bot and restored when the browser window is reopened; terminals reconnect with their saved pid. Closing the panel only drops the terminal WebSocket, it does not stop the PTY; only explicitly closing the terminal tab ends the process. Dragging the left edge resizes the panel and dragging it narrow closes it; the left sidebar can also be dragged narrow into the rail. Both widths are stored locally.
- The file API only exposes the Bot workspace `work/`, `artifacts/`, `memory/`, `BOTS.md`, `SOUL.md`, and `MEMORY.md`; absolute paths, `..`, and symlinks are rejected. Uploads are limited to 8 files / 50 MiB.
- The terminal is a supervisor PTY (`script`) with cwd `work/`. The browser connects through a short-lived ticket WebSocket, terminals carry their desktop id, and stopping the desktop closes them. A terminal's pid is saved in its tab; reopening the panel or browser reconnects and replays the recent output buffer. `stty` tracks the PTY window size to the panel width, including the initial size.
- Session uses a read-only scheduler observer plus SSE. History is paged in 256 KiB byte windows and older entries load when scrolling up; events are bounded and base64 images are summarized. Observers never create or prompt a session.
- Advanced mode is UI containment, not a security boundary; same-UID desktops can already reach the host.

## HTTP API

- `GET /api/auth/status`, `POST /api/auth/login`.
- `GET /api/state`: config, Bots, the latest 50 messages per Bot with reactions, reply references, history cursors, Bot threads, and status. `messageAfter` is a JSON map from Bot IDs to the latest loaded seq, used to fetch only new messages.
- `GET /api/bots/:botId/messages?before=seq`: backwards pagination, 50 messages per page; returns `messages`, `references`, and `cursor` (`null` at the beginning). `GET /api/messages/search?q=keyword` searches full history and returns the latest match per Bot.
- `POST /api/bots`; `PUT` / `DELETE /api/bots/:id`; `POST /api/bots/:id/pause|resume|stop`.
- `GET /api/bots/:botId/peers/:peerId/messages`: full Bot-to-Bot history.
- `POST /api/messages` (optional `attachments`), `POST /api/reactions`.
- `PUT /api/providers`, `PUT /api/defaults`, `PUT /api/computer-settings` (desktop auto-start), `PUT /api/advanced-settings`, `PUT /api/setup/password`, `PUT /api/setup`.
- `GET /api/connectors/catalog`, `POST /api/connectors`, `DELETE /api/connectors/:id`, `POST /api/connectors/:id/test|disconnect`; WeChat login, status, and messages under `/api/connectors/:id/weixin/*`; Outlook device-code under `/api/connectors/:id/outlook/device/*`; first-time sign-in for an unsaved connector uses `/api/weixin/login/*` and `/api/outlook/device/*`.
- `GET/POST /api/groups`, `PUT/DELETE /api/groups/:id`, `GET/POST /api/groups/:id/messages`.
- `GET /api/skills`, `GET /api/skills/popular`, `GET /api/skills/search?q=`, `POST /api/skills/inspect|install`, `DELETE /api/skills/:slug`.
- `POST /api/sources`, `POST /api/sources/:id/enable|disable|trigger`, `DELETE /api/sources/:id`.
- Computers: `GET .../computer/status|shot|watch`, `POST .../start|stop|takeover`.
- Files: `POST .../uploads` (composer), `GET/POST/DELETE .../files`, `POST .../files/mkdir`, `GET .../file`.
- Terminal: `POST .../terminal`, `GET .../terminal/ws?ticket=...` (short-lived ticket WebSocket).
- Session: `GET .../session/stream` (SSE: history plus live agent events).
- `GET /api/events?after=N`, `GET /api/stream` (SSE with Last-Event-ID / after).
- `GET /api/artifacts/:botId/:name`: authenticated Bot attachments and screenshots.

## Boundaries

- External side effects are not exactly-once. Connectors should use the eventId or a source idempotency key.
- After a config change, a new session is assembled while idle. An explicitly recorded `.pi/session.jsonl` path wins; dudu never guesses the most recent session.
- Third-party MCP connectors are managed by the official client. The built-in computer capability does not use MCP.
