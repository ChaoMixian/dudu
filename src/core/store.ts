import { Database } from 'bun:sqlite';
import { eventInput, type BotThread, type BotThreadMessage, type DuduEvent, type EventInput, type GroupConfig, type GroupMessage, type GroupSummary, type InboxStatus, type MessageAttachment, type MessageKind, type Route } from '../contracts';
export interface Message { id:string; botId:string; conversationId:string; sender:string; text:string; kind:MessageKind; options?:string[]; targetId?:string; emoji?:string; replyTo?:string; attachments?:MessageAttachment[]; ui?:string; status:string; createdAt:string; seq:number }
type MessageRow = Omit<Message,'options'|'attachments'> & {options:string|null;attachments:string|null};
const MESSAGE_COLUMNS = 'id,bot_id AS botId,conversation_id AS conversationId,sender,text,kind,options,target_id AS targetId,emoji,reply_to AS replyTo,attachments,ui,status,created_at AS createdAt,seq';
const decodeMessage = ({options,attachments,...row}:MessageRow):Message => ({...row,...(options?{options:JSON.parse(options)}:{}),...(attachments?{attachments:JSON.parse(attachments)}:{})});
const BOT_PAIR_LIMIT = 20;
const MESSAGE_PAGE_SIZE = 50;
export class Store {
  db: Database;
  listeners=new Set<(event:DuduEvent)=>void>();
  private botPairTurns=new Map<string,number>();
  constructor(path:string) { this.db=new Database(path,{create:true}); this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,event_id TEXT UNIQUE NOT NULL,bot_id TEXT NOT NULL,source_id TEXT NOT NULL,dedupe_key TEXT,body TEXT NOT NULL,wake INTEGER NOT NULL,delivery TEXT NOT NULL,status TEXT NOT NULL,error TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS event_dedupe ON events(bot_id,source_id,dedupe_key) WHERE dedupe_key IS NOT NULL;
    CREATE TABLE IF NOT EXISTS messages(id TEXT PRIMARY KEY, bot_id TEXT NOT NULL,conversation_id TEXT NOT NULL,sender TEXT NOT NULL,text TEXT NOT NULL,kind TEXT NOT NULL DEFAULT 'message',options TEXT,target_id TEXT,emoji TEXT,reply_to TEXT,attachments TEXT,ui TEXT,status TEXT NOT NULL,created_at TEXT NOT NULL,seq INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS bot_messages(id TEXT PRIMARY KEY, from_bot TEXT NOT NULL, to_bot TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS bot_messages_pair ON bot_messages(from_bot,to_bot,created_at);
    CREATE TABLE IF NOT EXISTS groups(id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS group_members(group_id TEXT NOT NULL, bot_id TEXT NOT NULL, joined_at TEXT NOT NULL, PRIMARY KEY(group_id,bot_id));
    CREATE TABLE IF NOT EXISTS group_messages(seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, group_id TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, mentions TEXT, created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS group_messages_group_seq ON group_messages(group_id,seq);
    CREATE TABLE IF NOT EXISTS sessions(bot_id TEXT PRIMARY KEY,path TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bot_context(bot_id TEXT PRIMARY KEY,seq INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,bot_id TEXT NOT NULL,started_at TEXT NOT NULL,ended_at TEXT,status TEXT NOT NULL,error TEXT);
    UPDATE events SET status='pending' WHERE status='delivering';
    UPDATE runs SET status='interrupted',ended_at=datetime('now') WHERE status='running';`);
    const eventColumns = this.db.query('PRAGMA table_info(events)').all() as {name:string}[];
    if (!eventColumns.some(column => column.name === 'delivery')) this.db.exec("ALTER TABLE events ADD COLUMN delivery TEXT NOT NULL DEFAULT 'wake'; UPDATE events SET delivery=CASE WHEN wake=1 THEN 'wake' ELSE 'ignore' END;");
    const legacyEvents = this.db.query("SELECT seq,wake,body FROM events WHERE json_extract(body,'$.delivery') IS NULL").all() as {seq:number;wake:number;body:string}[];
    if (legacyEvents.length) { const update=this.db.query('UPDATE events SET body=? WHERE seq=?'); this.db.transaction(()=>{for(const row of legacyEvents){const body=JSON.parse(row.body);body.delivery=row.wake?'wake':'ignore';delete body.wake;update.run(JSON.stringify(body),row.seq);}})(); }
    const columns = this.db.query('PRAGMA table_info(messages)').all() as {name:string}[];
    for (const [name, type] of [['options','TEXT'],['kind',"TEXT NOT NULL DEFAULT 'message'"],['target_id','TEXT'],['emoji','TEXT'],['reply_to','TEXT'],['attachments','TEXT'],['ui','TEXT']] as const) {
      if (!columns.some(column => column.name === name)) this.db.exec(`ALTER TABLE messages ADD COLUMN ${name} ${type};`);
    }
    this.db.exec("UPDATE messages SET kind='message' WHERE kind IS NULL OR kind=''; CREATE INDEX IF NOT EXISTS messages_timeline ON messages(bot_id,conversation_id,seq); CREATE INDEX IF NOT EXISTS messages_target ON messages(target_id);");
  }
  publish(input:EventInput): {event:DuduEvent; duplicate:boolean} { const v=eventInput(input); const event={...v,eventId:v.eventId??crypto.randomUUID(),priority:v.priority??'normal',createdAt:new Date().toISOString(),delivery:v.delivery??'wake',seq:0} as DuduEvent;
    const result=this.db.transaction(()=>{ const previous=this.db.query('SELECT seq,body FROM events WHERE event_id=? OR (bot_id=? AND source_id=? AND dedupe_key=?)').get(event.eventId,event.botId,event.sourceId,event.dedupeKey??null) as {seq:number;body:string}|null; if(previous){const body=JSON.parse(previous.body);return {event:{...body,delivery:body.delivery??(body.wake===false?'ignore':'wake'),seq:previous.seq} as DuduEvent,duplicate:true};}
      const row=this.db.query('INSERT INTO events(event_id,bot_id,source_id,dedupe_key,body,wake,delivery,status) VALUES(?,?,?,?,?,?,?,?)').run(event.eventId,event.botId,event.sourceId,event.dedupeKey??null,JSON.stringify(event),event.delivery==='wake'?1:0,event.delivery,event.delivery==='wake'?'pending':'completed'); event.seq=Number(row.lastInsertRowid); this.db.query('UPDATE events SET body=? WHERE seq=?').run(JSON.stringify(event),event.seq); return {event,duplicate:false}; })();
    if(!result.duplicate) for(const listener of this.listeners) listener(result.event); return result;
  }
  replay(after:number,limit=500):DuduEvent[] { return (this.db.query('SELECT body FROM events WHERE seq>? ORDER BY seq LIMIT ?').all(after,limit) as {body:string}[]).map(x=>JSON.parse(x.body)); }
  latestSeq():number { return (this.db.query('SELECT COALESCE(MAX(seq),0) AS seq FROM events').get() as {seq:number}).seq; }
  pending(botId:string):DuduEvent[] { return (this.db.query("SELECT body FROM events WHERE bot_id=? AND status='pending' AND delivery='wake' ORDER BY CASE json_extract(body,'$.priority') WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, seq").all(botId) as {body:string}[]).map(x=>JSON.parse(x.body)); }
  pendingSeq(botId:string):DuduEvent[] { return (this.db.query("SELECT body FROM events WHERE bot_id=? AND status='pending' AND delivery='wake' ORDER BY seq").all(botId) as {body:string}[]).map(x=>JSON.parse(x.body)); }
  digest(botId:string,after:number,limit=20):{events:DuduEvent[];total:number} { const total=(this.db.query("SELECT COUNT(*) AS n FROM events WHERE bot_id=? AND delivery='digest' AND seq>?").get(botId,after) as {n:number}).n; const events=(this.db.query("SELECT body FROM events WHERE bot_id=? AND delivery='digest' AND seq>? ORDER BY seq LIMIT ?").all(botId,after,limit) as {body:string}[]).map(x=>JSON.parse(x.body)); return {events,total}; }
  contextSeq(botId:string):number { return (this.db.query('SELECT seq FROM bot_context WHERE bot_id=?').get(botId) as {seq:number}|null)?.seq??0; }
  setContextSeq(botId:string,seq:number) { this.db.query('INSERT INTO bot_context VALUES(?,?) ON CONFLICT(bot_id) DO UPDATE SET seq=excluded.seq').run(botId,seq); }
  mark(ids:string[],status:InboxStatus,error?:string) { const stmt=this.db.query('UPDATE events SET status=?,error=? WHERE event_id=?'); this.db.transaction(()=>{ for(const id of ids) stmt.run(status,error??null,id); })(); }
  status(eventId:string) { return this.db.query('SELECT status,error FROM events WHERE event_id=?').get(eventId); }
  session(botId:string):string|undefined { return (this.db.query('SELECT path FROM sessions WHERE bot_id=?').get(botId) as {path:string}|null)?.path; }
  setSession(botId:string,path:string) { this.db.query('INSERT INTO sessions VALUES(?,?) ON CONFLICT(bot_id) DO UPDATE SET path=excluded.path').run(botId,path); }
  messages():Message[] { return (this.db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages ORDER BY seq`).all() as MessageRow[]).map(decodeMessage); }
  messageById(messageId:string):Message|undefined { const row=this.db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id=?`).get(messageId) as MessageRow|null; return row?decodeMessage(row):undefined; }
  messagePage(botId:string,before=Number.MAX_SAFE_INTEGER) {
    const rows=this.db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE bot_id=? AND conversation_id='default' AND kind!='reaction' AND seq<? ORDER BY seq DESC LIMIT ?`).all(botId,before,MESSAGE_PAGE_SIZE+1) as MessageRow[];
    const visible=rows.slice(0,MESSAGE_PAGE_SIZE).reverse().map(decodeMessage);
    return {messages:visible,references:this.referencesFor(visible),cursor:rows.length>MESSAGE_PAGE_SIZE&&visible.length?visible[0]!.seq:null};
  }
  messagesAfter(botId:string,after:number) {
    const messages=(this.db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE bot_id=? AND conversation_id='default' AND kind!='reaction' AND seq>? ORDER BY seq`).all(botId,after) as MessageRow[]).map(decodeMessage);
    return {messages,references:this.referencesFor(messages)};
  }
  reactionsForBots(botIds:string[]):Message[] {
    if(!botIds.length)return [];
    return (this.db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE kind='reaction' AND conversation_id='default' AND bot_id IN (${botIds.map(()=>'?').join(',')}) ORDER BY seq`).all(...botIds) as MessageRow[]).map(decodeMessage);
  }
  private referencesFor(messages:Message[]):Message[] {
    const ids=[...new Set(messages.flatMap(message=>message.replyTo?[message.replyTo]:[]))];
    if(!ids.length)return [];
    return (this.db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id IN (${ids.map(()=>'?').join(',')})`).all(...ids) as MessageRow[]).map(decodeMessage);
  }
  searchMessages(query:string):Message[] { return (this.db.query(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE seq IN (SELECT MAX(seq) FROM messages WHERE conversation_id='default' AND kind!='reaction' AND instr(lower(text),lower(?))>0 GROUP BY bot_id) ORDER BY seq DESC`).all(query) as MessageRow[]).map(decodeMessage); }
  presence(botId:string):{pending:number;running:boolean;lastActiveAt?:string;lastStatus?:string} { const pending=(this.db.query("SELECT COUNT(*) AS n FROM events WHERE bot_id=? AND status='pending' AND delivery='wake'").get(botId) as {n:number}).n; const run=this.db.query("SELECT started_at AS startedAt,ended_at AS endedAt,status FROM runs WHERE bot_id=? ORDER BY started_at DESC LIMIT 1").get(botId) as {startedAt:string;endedAt:string|null;status:string}|null; const lastActiveAt=run?(run.endedAt??run.startedAt):undefined; return {pending,running:run?.status==='running',...(lastActiveAt?{lastActiveAt}:{}),...(run?{lastStatus:run.status}:{})}; }
  deleteBotData(botId:string) { this.db.transaction(()=>{const groups=(this.db.query('SELECT group_id AS groupId FROM group_members WHERE bot_id=?').all(botId) as {groupId:string}[]);for(const {groupId} of groups)this.db.query('DELETE FROM group_members WHERE group_id=? AND bot_id=?').run(groupId,botId);for(const table of ['messages','events','runs','sessions','bot_context'])this.db.query(`DELETE FROM ${table} WHERE bot_id=?`).run(botId);})(); }
  toggleReaction(botId:string,conversationId:string,targetId:string,emoji:string,sender:string):{added:boolean;message?:Message} { const existing=this.db.query("SELECT id FROM messages WHERE bot_id=? AND conversation_id=? AND sender=? AND kind='reaction' AND target_id=? AND emoji=? LIMIT 1").get(botId,conversationId,sender,targetId,emoji) as {id:string}|null; const targetText=this.messageById(targetId)?.text?.slice(0,200); if(existing){this.db.query('DELETE FROM messages WHERE id=?').run(existing.id);this.publish({botId,sourceId:'reaction',type:'message.reaction',priority:'high',payload:{targetId,emoji,added:false,targetText},delivery:'wake'});return {added:false};} const message=this.message(botId,conversationId,sender,'', 'sent', undefined,'reaction',targetId,emoji);this.publish({botId,sourceId:'reaction',type:'message.reaction',priority:'high',payload:{targetId,emoji,added:true,targetText},delivery:'wake'});return {added:true,message}; }
  message(botId:string,conversationId:string,sender:string,content:string,status='sent',options?:string[],kind:MessageKind='message',targetId?:string,emoji?:string,replyTo?:string,attachments?:MessageAttachment[],ui?:string):Message { const message:Message={id:crypto.randomUUID(),botId,conversationId,sender,text:content,kind,status,createdAt:new Date().toISOString(),seq:0,...(options?.length?{options}:{}),...(targetId?{targetId}:{}),...(emoji?{emoji}:{}),...(replyTo?{replyTo}:{}),...(attachments?.length?{attachments}:{}),...(ui?{ui}:{})}; this.db.transaction(()=>{ const {event}=this.publish({botId,sourceId:'message',type:'message.created',payload:message,delivery:'ignore'}); message.seq=event.seq; this.db.query('INSERT INTO messages(id,bot_id,conversation_id,sender,text,kind,options,target_id,emoji,reply_to,attachments,ui,status,created_at,seq) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(message.id,botId,conversationId,sender,content,kind,options?.length?JSON.stringify(options):null,targetId??null,emoji??null,replyTo??null,attachments?.length?JSON.stringify(attachments):null,ui??null,status,message.createdAt,message.seq); })(); return message; }
  noteHumanMessage(botId:string) { for(const key of [...this.botPairTurns.keys()])if(key.split('|').includes(botId))this.botPairTurns.delete(key); }
  private registerBotTurn(from:string,to:string) { const key=[from,to].sort().join('|');const turns=(this.botPairTurns.get(key)??0)+1;this.botPairTurns.set(key,turns);return {turns,allowed:turns<=BOT_PAIR_LIMIT,remaining:Math.max(0,BOT_PAIR_LIMIT-turns)}; }
  send(from:string,route:Route,content:string,correlationId?:string,options?:string[],kind:MessageKind='message',targetId?:string,emoji?:string,replyTo?:string,attachments?:MessageAttachment[],sender?:{name?:string;description?:string},ui?:string) { if(route.kind==='web') return this.message(from,route.id,from,content,'sent',options,kind,targetId,emoji,replyTo,attachments,ui);
    if(ui)throw new Error('ui is only supported for web replies; groups and Bot-to-Bot messages are text only');
    if(route.kind==='group'){if(kind!=='message')throw new Error('Group messages only support kind=message');if(attachments?.length)throw new Error('Group attachments are not supported yet');const message=this.addGroupMessage(route.id,from,content);return {status:'accepted',messageId:message.id,groupId:route.id};}
    const budget=this.registerBotTurn(from,route.id);
    const notice=!budget.allowed?'Automatic bot-to-bot budget exhausted. This message is stored but will not wake the peer. Ask the human to continue.':budget.remaining===0?'This is the last automatic bot-to-bot turn for this pair. Do not reply automatically; ask the human to continue.':budget.remaining<=3?`Only ${budget.remaining} automatic bot-to-bot messages remain for this pair.`:undefined;
    const botBudget={used:budget.turns,limit:BOT_PAIR_LIMIT,remaining:budget.remaining,throttled:!budget.allowed,...(notice?{notice}:{})};
    const accepted=this.publish({botId:route.id,sourceId:`bot:${from}`,type:'message.bot',priority:'high',payload:{text:content,from,kind,options,targetId,emoji,replyTo,attachments,botBudget,...(sender?.name?{fromName:sender.name}:{}),...(sender?.description?{fromDescription:sender.description.slice(0,500)}:{})},replyTo:{kind:'bot',id:from},correlationId,delivery:budget.allowed?'wake':'digest'});
    this.db.query('INSERT INTO bot_messages VALUES(?,?,?,?,?)').run(crypto.randomUUID(),from,route.id,content,new Date().toISOString());
    this.message(from,'default',from,content,'sent',undefined,'bot_out',route.id);
    this.message(route.id,'default',from,content,'sent',undefined,'bot_in',from);
    return {status:'accepted',eventId:accepted.event.eventId,...botBudget}; }
  groups(): GroupSummary[] {
    const rows=this.db.query('SELECT id,name,created_at AS createdAt FROM groups ORDER BY created_at DESC').all() as GroupConfig[];
    return rows.map(row => this.groupSummary(row));
  }
  group(groupId:string): GroupSummary { const row=this.db.query('SELECT id,name,created_at AS createdAt FROM groups WHERE id=?').get(groupId) as GroupConfig|null; if(!row)throw new Error('Unknown group'); return this.groupSummary(row); }
  private groupSummary(row:GroupConfig):GroupSummary {
    const memberIds=(this.db.query('SELECT bot_id AS botId FROM group_members WHERE group_id=? ORDER BY joined_at').all(row.id) as {botId:string}[]).map(item=>item.botId);
    const last=this.db.query('SELECT id,sender,text,created_at AS createdAt FROM group_messages WHERE group_id=? ORDER BY seq DESC LIMIT 1').get(row.id) as {id:string;sender:string;text:string;createdAt:string}|null;
    return {...row, memberIds, ...(last?{lastMessage:last}:{})};
  }
  createGroup(value:{name:string;memberIds:string[]}):GroupSummary {
    const name=value.name.trim(); if(!name)throw new Error('Group name is required');
    const memberIds=[...new Set(value.memberIds.filter(Boolean))]; if(!memberIds.length)throw new Error('A group needs at least one Bot');
    const createdAt=new Date().toISOString();
    const base=name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40)||'group';
    for(let attempt=0;attempt<20;attempt++){
      const groupId=`${base}-${crypto.randomUUID().replace(/-/g,'').slice(0,8)}`;
      try {
        this.db.transaction(()=>{this.db.query('INSERT INTO groups(id,name,created_at) VALUES(?,?,?)').run(groupId,name,createdAt);const insert=this.db.query('INSERT INTO group_members(group_id,bot_id,joined_at) VALUES(?,?,?)');for(const botId of memberIds)insert.run(groupId,botId,createdAt);})();
        return this.group(groupId);
      } catch(error:any) { if(error?.code!=='SQLITE_CONSTRAINT_PRIMARYKEY')throw error; }
    }
    throw new Error('Could not allocate a group ID');
  }
  updateGroup(groupId:string,value:{name:string;memberIds:string[]}):GroupSummary {
    this.group(groupId);
    const name=value.name.trim(); if(!name)throw new Error('Group name is required');
    const memberIds=[...new Set(value.memberIds.filter(Boolean))]; if(!memberIds.length)throw new Error('A group needs at least one Bot');
    const existing=new Set((this.db.query('SELECT bot_id AS botId FROM group_members WHERE group_id=?').all(groupId) as {botId:string}[]).map(row=>row.botId));
    const now=new Date().toISOString();
    this.db.transaction(()=>{
      this.db.query('UPDATE groups SET name=? WHERE id=?').run(name,groupId);
      const remove=this.db.query('DELETE FROM group_members WHERE group_id=? AND bot_id=?');
      for(const botId of existing) if(!memberIds.includes(botId)) remove.run(groupId,botId);
      const insert=this.db.query('INSERT INTO group_members(group_id,bot_id,joined_at) VALUES(?,?,?)');
      for(const botId of memberIds) if(!existing.has(botId)) insert.run(groupId,botId,now);
    })();
    return this.group(groupId);
  }
  removeGroup(groupId:string) { this.group(groupId); this.db.transaction(()=>{this.db.query("UPDATE events SET status='cancelled' WHERE source_id=? AND status IN ('pending','delivering')").run(`group:${groupId}`);this.db.query('DELETE FROM group_messages WHERE group_id=?').run(groupId);this.db.query('DELETE FROM group_members WHERE group_id=?').run(groupId);this.db.query('DELETE FROM groups WHERE id=?').run(groupId);})(); }
  groupMessages(groupId:string,before=Number.MAX_SAFE_INTEGER,limit=50):{messages:GroupMessage[];cursor:number|null} {
    this.group(groupId);
    const rows=this.db.query('SELECT seq,id,group_id AS groupId,sender,text,mentions,created_at AS createdAt FROM group_messages WHERE group_id=? AND seq<? ORDER BY seq DESC LIMIT ?').all(groupId,before,limit+1) as (Omit<GroupMessage,'mentions'> & {mentions:string|null})[];
    const visible=rows.slice(0,limit).reverse().map(row=>({...row,mentions:row.mentions?JSON.parse(row.mentions) as string[]:[]}));
    return {messages:visible,cursor:rows.length>limit&&visible.length?visible[0]!.seq:null};
  }
  addGroupMessage(groupId:string,sender:string,text:string,mentions:string[]=[]):GroupMessage {
    const group=this.group(groupId); if(!text.trim())throw new Error('Message text is required');
    const memberIds=new Set(group.memberIds);
    if(sender!=='user'&&!memberIds.has(sender))throw new Error('Bot is not a member of this group');
    const validMentions=[...new Set(mentions.filter(botId=>memberIds.has(botId)))];
    const createdAt=new Date().toISOString();
    const message:GroupMessage={id:crypto.randomUUID(),groupId,sender,text:text.trim(),mentions:validMentions,createdAt,seq:0};
    this.db.transaction(()=>{const result=this.db.query('INSERT INTO group_messages(id,group_id,sender,text,mentions,created_at) VALUES(?,?,?,?,?,?)').run(message.id,groupId,sender,message.text,validMentions.length?JSON.stringify(validMentions):null,createdAt);message.seq=Number(result.lastInsertRowid);})();
    const history=(this.db.query('SELECT sender,text,created_at AS createdAt FROM group_messages WHERE group_id=? ORDER BY seq DESC LIMIT 20').all(groupId) as {sender:string;text:string;createdAt:string}[]).reverse();
    const fromUser=sender==='user';
    for(const botId of group.memberIds){
      if(botId===sender)continue;
      const mentioned=fromUser&&validMentions.includes(botId);
      this.publish({botId,sourceId:`group:${groupId}`,type:'message.group',priority:mentioned?'high':'normal',replyTo:{kind:'group',id:groupId},delivery:fromUser?'wake':'digest',payload:{groupId,groupName:group.name,messageId:message.id,text:message.text,from:sender,mentions:validMentions,mentioned,members:group.memberIds,history}});
    }
    return message;
  }
  botHistory(botId:string,peerId:string):BotThreadMessage[] { const direct=(this.db.query('SELECT id,from_bot AS fromBot,to_bot AS toBot,text,created_at AS createdAt FROM bot_messages WHERE (from_bot=? AND to_bot=?) OR (from_bot=? AND to_bot=?) ORDER BY created_at').all(botId,peerId,peerId,botId) as {id:string;fromBot:string;toBot:string;text:string;createdAt:string}[]).map(row=>({id:row.id,from:row.fromBot,to:row.toBot,text:row.text,createdAt:row.createdAt}));
    const legacy=(this.db.query("SELECT id,bot_id AS toBot,conversation_id AS sender,text,created_at AS createdAt FROM messages WHERE kind='message' AND conversation_id!='default' AND sender!='user' AND ((bot_id=? AND conversation_id=?) OR (bot_id=? AND conversation_id=?))").all(botId,peerId,peerId,botId) as {id:string;toBot:string;sender:string;text:string;createdAt:string}[]).map(row=>({id:row.id,from:row.sender,to:row.toBot,text:row.text,createdAt:row.createdAt}));
    return [...direct,...legacy].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)); }
  botThreads():BotThread[] { const map=new Map<string,BotThread>(); const add=(botId:string,peerId:string,text:string,lastAt:string)=>{if(botId===peerId)return;const key=`${botId}|${peerId}`;const current=map.get(key);if(current){current.count++;if(lastAt>current.lastAt){current.lastAt=lastAt;current.lastText=text;}}else map.set(key,{botId,peerId,count:1,lastText:text,lastAt});};
    for(const row of this.db.query('SELECT from_bot AS fromBot,to_bot AS toBot,text,created_at AS createdAt FROM bot_messages').all() as {fromBot:string;toBot:string;text:string;createdAt:string}[]){add(row.fromBot,row.toBot,row.text,row.createdAt);add(row.toBot,row.fromBot,row.text,row.createdAt);}
    for(const row of this.db.query("SELECT bot_id AS botId,conversation_id AS peerId,sender,text,created_at AS createdAt FROM messages WHERE kind='message' AND conversation_id!='default' AND sender!='user'").all() as {botId:string;peerId:string;sender:string;text:string;createdAt:string}[]){add(row.botId,row.peerId,row.text,row.createdAt);add(row.peerId,row.botId,row.text,row.createdAt);}
    return [...map.values()].sort((a,b)=>b.lastAt.localeCompare(a.lastAt)); }
  close() { this.db.close(); }
}
