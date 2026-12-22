# 架构

[English](en/architecture.md) · 中文

## 总览

```text
Browser (React)
      │ HTTP / SSE
      ▼
dudu server (Bun)
      ├── Store (SQLite)
      ├── Scheduler ──► Pi AgentSession
      ├── ConnectorRegistry（内置服务 / command / http / mcp）
      ├── WeixinService ──► 官方扫码登录 + getupdates 长轮询
      ├── SkillStore ──► 工作区 skills/
      └── Computer / BotdSupervisor ──► Xvfb / Xfce / voxl
```

配置和 Bot 数据以工作区文件为唯一真相；SQLite 保存事件队列、聊天时间线、Bot 间历史、运行状态和会话路径。

## Store

`Store` 是中心持久化层和事件总线。

- `events`：Agent 收件箱。包含 seq、来源、优先级、delivery、投递状态和原始 body。
- `messages`：主聊天时间线。包含普通消息、提问、reaction、Bot 间提示、附件元数据。
- `bot_messages`：Bot 对 Bot 的往来正文。
- `sessions`：每个 Bot 的 Pi session 路径。
- `runs`：每次运行的开始、结束和状态。

`publish()` 写入事件并通知监听器；SSE 用它回放，Scheduler 只响应 `delivery="wake"`。`pending()/pendingSeq()` 是 Agent 的输入队列，`mark()` 推进投递状态。

`delivery` 分三档：`wake` 立即唤醒；`digest` 不唤醒，但进入下一次 prompt 的环境变化摘要；`ignore` 只用于 UI/遥测。用户 reaction 属于 `wake`（直接反馈，是否回复由 Bot 决定）。每个 Bot 有独立的 `context_seq`，digest 事件只在下次真正运行时消费一次。

事件去重键为 `botId + sourceId + dedupeKey`，eventId 全局唯一。重启时 `delivering` 恢复为 `pending`。

## Scheduler

每个 Bot 同时只有一个 Pi session 和模型执行循环。

- **空闲时**：取全部 pending 事件，按 `seq` 合并为一个 prompt 交付；所有事件一起标记 `delivering`，只创建一个 run。若存在 digest，会作为这次 prompt 的前缀。
- **运行中**：新事件按 priority 处理，`high` 使用 steer，其余使用 followUp。Web、微信、Bot 间消息和 reaction 都是 `high`，会在当前工具轮结束后注入；steer 提示要求把它们视为更正或补充，不擅自放弃当前任务。
- 任何 `delivery="wake"` 事件都会唤醒 Scheduler，包括 Bot 对 Bot 的消息和 Agent 自己提交的事件；不会等下一次人类消息。
- 决策锁只保护短入队逻辑，不等模型整轮。
- `agent_end` 不结算；`agent_settled` 才结算本轮。
- 暂停/停止会清空 SDK 队列、abort，并取消收件箱中的待处理输入。
- 没有可用模型时 pending 事件保留，配置恢复后继续。

Bot 对 Bot 有按 Bot 对的自动轮次预算；超过阈值后消息仍记录，但不会立即唤醒接收方，而是进入其下一次运行的 digest。人类消息会重置该 Bot 对对应的预算。

## 消息与事件

人类消息：

```text
POST /api/messages
  → messages 表写入用户气泡
  → events 表写入 message.web (delivery=wake)
  → Scheduler 交付给 Agent
```

Bot 可见回复：

```text
message_send
  → messages 表写入消息
  → 不产生新的 wake 投递
```

Bot 对 Bot：

```text
message_send route={kind:'bot'}
  → bot_messages 表记录正文
  → events 表写入 message.bot (delivery=wake) 给接收方
  → 双方 messages 表各写入一条 bot_out / bot_in 提示
```

`messages` 的 `kind` 支持 `message`、`ask`、`reaction`、`takeover`、`bot_out`、`bot_in`。附件会复制到 Bot 的 `artifacts/`，消息只保存元数据和鉴权 URL。

微信入站：

```text
WeixinService.getupdates
  → messages 表写入用户消息（主时间线）
  → events 表写入 message.weixin，payload.externalReply 指向 <connectorId>__send_text
  → Scheduler 交付给绑定的 Bot
  → Bot 调用 send_text：发往微信，同时写入主时间线
```

微信是绑定单个 Bot 的连接器；不使用 Route/channel 抽象，也不改变主时间线结构。

## 身份文件

`createPi` 把三份 Bot 文件注入上下文，职责各不相同：

- `BOTS.md`：由 dudu 从 `bot.json` 生成，每次加载或改名时重写，Bot 只读。
- `SOUL.md`：创建时写入模板，之后归 Bot 所有；Bot 可以在里面写自己是什么、怎么说话、绝不做什么。
- `MEMORY.md`：记忆索引，一行一条、最新的在前；细节写进 `memory/<topic>.md`，由索引行指向。

`ensureBotFiles` 只创建 `SOUL.md` 与 `MEMORY.md`、从不覆盖，只有早期空模板 `# Memory` 会被升级成新的索引说明。

## 技能

`SkillStore` 管理 `<workspace>/skills/`。内置技能定义在 `src/core/builtin-skills.ts`，内容放在 `src/skills/<slug>/` 并以 `import ... with { type: 'text' }` 打进二进制；启动时 `syncBuiltins()` 按版本号补齐或覆盖，停用的内置技能不会被重新写回。`createPi` 把该目录加入 `additionalSkillPaths`；安装或删除技能后会 invalidate 所有 Bot，下一次空闲时重建 session 并加载新的技能列表。

内置技能 `openui` 的 `reference/*.md` 不是手写的：`scripts/gen-openui.ts` 从 `@openuidev/intelligent-ui-library` 的 prompt 与 JSONSchema 生成 `src/skills/openui/reference/` 和 `src/core/openui-schema.json`，`tests/openui.test.ts` 里有一条漂移测试，生成结果与仓库文件不一致就会失败。服务端用同一份 schema 在 `src/core/openui.ts` 里校验 `message_send` 的 `ui`，前端 `src/web/ui/GeneratedUI.tsx` 懒加载渲染器。

## 群组

群是独立于 Bot 私聊的共享时间线，不伪装成 Bot，也不改变现有 `Route` 的 web/bot 语义。`groups`、`group_members`、`group_messages` 存在 SQLite；成员是 Bot 集合，用户始终是群参与者。

- 群消息通过 `message.group` 事件进入群成员；用户发送的群消息唤醒所有群成员，每个 Bot 自行决定是否回复；被 `@` 的 Bot 会收到高优先级提醒。Bot 发出的群消息只给其他成员 digest，不互相唤醒。
- Bot 用 `message_send` 的 `{kind:'group', id:'<groupId>'}` 路由回复；群消息不会唤醒其他 Bot。
- 群页面只支持文本；附件和共享工作区不在当前范围。

## 电脑

- 每个 Bot 拥有独立桌面；dudu 进程内的 supervisor 负责 Xvfb、窗口管理器、私有 HOME、DBus 和 voxl。
- Agent 的 computer 工具是 dudu 内置能力，直接调用 `Computer.cua()`，不经过连接器、MCP 或 HTTP。
- 桌面默认在 dudu 启动时自动恢复（可在设置中关闭）；Bot 工具首次使用时会懒启动已停止的桌面，并可直接调用 `status` / `start` / `stop`。
- dudu 通过 `/api/bots/:botId/computer/live/` 同源代理 voxl 的 HTTP 和 WebSocket；远程访问无需额外开放 voxl 端口。
- 浏览器需要 HTTPS 或 localhost 才能使用 WebCodecs 解码实时画面。
- 同 UID 的桌面会话不是安全沙箱。

## Shell 工具

dudu 用同名自定义工具覆盖 pi 的内置 `bash`，遵守单一实现：前台执行仍走 pi 自己的 shell 后端，只是加了默认截止时间。

- 前台命令默认 120 秒超时（可传 `timeout` 覆盖），超时提示改用 `background=true`。
- `background=true` 启动脱离的进程组，输出直接写 `artifacts/shell/<jobId>.log`，立即返回 jobId、pid 和日志路径。
- `bash_jobs` 负责 `list` / `output` / `kill`：`output` 按字节偏移增量返回，连续轮询不会重复读整份日志；`kill` 先 SIGTERM，2 秒后 SIGKILL 整个进程组。
- 作业在 dudu 进程内登记，`app.close()` 时统一清理，避免留下孤儿进程。

## 高级模式与工具面板

- `advancedMode` 是全局设置，默认关闭，写入 `config.json`。文件浏览、终端和 Session 流在服务端也检查该值。
- 右侧面板由 `BotPage` 持有，全高、独立于对话区；以浏览器式标签页打开文件 / 终端 / Session / 电脑，标签栏左侧的菜单支持搜索、切换和关闭，标签溢出时边缘渐隐。面板内容与标签会按 Bot 保存到本地：关闭浏览器窗口后重新打开，面板仍会恢复并以原来的终端重新连接。关闭面板本身只断开终端 WebSocket，不终止 PTY；只有显式关闭终端标签才会结束终端进程。面板左边缘可拖动调宽，拖窄会关闭面板；左侧侧边栏同样可拖动，拖窄后收成 rail。宽度都保存在本地。
- 文件 API 只允许 Bot 工作区的 `work/`、`artifacts/`、`memory/`、`BOTS.md`、`SOUL.md`、`MEMORY.md`；拒绝绝对路径、`..` 和符号链接。上传限制 8 个文件 / 50 MiB。
- 终端是 supervisor 的 PTY（`script`），cwd 为 `work/`；浏览器通过短时 ticket WebSocket 连接，终端记录带 desktopId，桌面停止时一并关闭。终端按 tab 保存 pid；重新打开面板或浏览器时附带 pid 重新连接并回放最近的输出缓冲。PTY 窗口尺寸通过 `stty` 跟随面板宽度调整，初始尺寸也由真实 PTY 设置。
- Session 通过 scheduler 的只读 observer + SSE；历史按 256 KiB 字节窗口分页，向上滚动时继续加载更早的记录，事件按大小裁剪、base64 图片摘要化。观察者不会创建或提示 session。
- 高级模式是界面收敛，不是安全边界；同 UID 的桌面本来就能访问宿主机。

## HTTP API

- `GET /api/auth/status`，`POST /api/auth/login`。
- `GET /api/state`：配置、Bot、每个 Bot 最近 50 条消息及回应、引用原文、历史游标、Bot 线程和状态；`messageAfter` 是 Bot ID 到已加载最新 seq 的 JSON 映射，用于只拉取新消息。
- `GET /api/bots/:botId/messages?before=seq`：向前分页，每页 50 条，返回 `messages`、`references` 和 `cursor`（无更多历史时为 `null`）。`GET /api/messages/search?q=关键词` 搜索完整历史，返回每个 Bot 最近一条匹配。
- `POST /api/bots`，`PUT/DELETE /api/bots/:id`，`POST /api/bots/:id/pause|resume|stop`。
- `GET /api/bots/:botId/peers/:peerId/messages`：Bot 间完整往来。
- `POST /api/messages`（可带 `attachments`），`POST /api/reactions`。
- `PUT /api/providers`，`PUT /api/defaults`，`PUT /api/computer-settings`（启动时自动拉起桌面），`PUT /api/advanced-settings`，`PUT /api/setup/password`，`PUT /api/setup`。
- `GET /api/connectors/catalog`，`POST /api/connectors`，`DELETE /api/connectors/:id`，`POST /api/connectors/:id/test|disconnect`；微信登录、状态和消息在 `/api/connectors/:id/weixin/*`；Outlook 设备码在 `/api/connectors/:id/outlook/device/*`；未保存连接器的首次授权走 `/api/weixin/login/*` 和 `/api/outlook/device/*`。
- `GET/POST /api/groups`，`PUT/DELETE /api/groups/:id`，`GET/POST /api/groups/:id/messages`。
- `GET /api/skills`，`GET /api/skills/popular`，`GET /api/skills/search?q=`，`POST /api/skills/inspect|install`，`PUT /api/skills/:slug {enabled}`，`DELETE /api/skills/:slug`。
- `POST /api/sources`，`POST /api/sources/:id/enable|disable|trigger`，`DELETE /api/sources/:id`。
- 电脑：`GET .../computer/status|shot|watch`，`POST .../start|stop|takeover`。
- 文件：`POST .../uploads`（输入框附件），`GET/POST/DELETE .../files`，`POST .../files/mkdir`，`GET .../file`。
- 终端：`POST .../terminal`，`GET .../terminal/ws?ticket=...`（短时 ticket WebSocket）。
- Session：`GET .../session/stream`（SSE，历史 + 实时 agent 事件）。
- `GET /api/events?after=N`，`GET /api/stream`（SSE，支持 Last-Event-ID/after）。
- `GET /api/artifacts/:botId/:name`：鉴权后读取 Bot 附件与截图。

## 边界

- 外部副作用不承诺 exactly-once；连接器应使用 eventId 或来源幂等键。
- 配置改动后，空闲时装配新 session；明确记录的 `.pi/session.jsonl` 路径优先，不猜测最近会话。
- 第三方 MCP 连接器的生命周期由官方客户端管理；内置电脑能力不走 MCP。
