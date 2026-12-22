import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, Button, Dropdown, Spinner, TextArea, TextField } from '@heroui/react';
import Markdown from 'react-markdown';
import remarkBreaks from 'remark-breaks';
import remarkGfm from 'remark-gfm';
import type { GroupMessage, GroupSummary } from '../../contracts';
import { errorText, request, segment } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import { useLive } from '../state/LiveContext';
import { useI18n } from '../i18n';
import BotAvatar from '../ui/BotAvatar';
import GroupAvatar from '../ui/GroupAvatar';
import GroupDialog from '../ui/GroupDialog';
import Icon from '../ui/Icon';
import IconButton from '../ui/IconButton';
import TypingIndicator from '../ui/TypingIndicator';

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const timestamp = (date: Date) => sameDay(date, new Date()) ? timeFormat.format(date) : `${dateFormat.format(date)} · ${timeFormat.format(date)}`;
const mergeMessages = (current: GroupMessage[], incoming: GroupMessage[]) => {
  const byId = new Map(current.map(message => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
};

export default function GroupPage() {
  const { groupId = '' } = useParams();
  const navigate = useNavigate();
  const { token } = useAuth();
  const { state, loaded, refresh } = useLive();
  const { t } = useI18n();
  const group = (state.groups ?? []).find(item => item.id === groupId);
  const members = group ? group.memberIds.map(id => state.bots.find(bot => bot.id === id)).filter((bot): bot is NonNullable<typeof bot> => Boolean(bot)) : [];
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState(false);
  const [showJump, setShowJump] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const stickRef = useRef(true);
  const requestedGroup = useRef('');
  const activeGroup = useRef<string | null>(null);

  const scrollToBottom = () => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
    stickRef.current = true; setShowJump(false);
  };
  const loadLatest = async (mode: 'reset' | 'merge') => {
    requestedGroup.current = groupId;
    try {
      const result = await request<{ messages: GroupMessage[]; cursor: number | null }>(token, `/groups/${segment(groupId)}/messages`);
      if (requestedGroup.current !== groupId) return;
      setMessages(current => mode === 'reset' ? result.messages : mergeMessages(current, result.messages));
      if (mode === 'reset') setCursor(result.cursor);
      setError('');
    } catch (cause) { if (requestedGroup.current === groupId) setError(errorText(cause)); }
    finally { if (requestedGroup.current === groupId) setLoading(false); }
  };

  useEffect(() => {
    const switched = activeGroup.current !== (group?.id ?? null);
    activeGroup.current = group?.id ?? null;
    if (!group) {
      if (switched) { setMessages([]); setCursor(null); }
      setLoading(false);
      return;
    }
    if (switched) { setMessages([]); setCursor(null); setText(''); setError(''); setLoading(true); }
    void loadLatest(switched ? 'reset' : 'merge');
  }, [group?.id, group?.lastMessage?.id]);

  const lastMessageId = messages.at(-1)?.id;
  const typingMembers = members.flatMap(bot => {
    const status = state.statuses.find(entry => entry.botId === bot.id);
    const active = status && (status.state === 'running' || (status.state === 'idle' && status.pending > 0));
    return active ? [{ bot, status }] : [];
  });
  const typingCount = typingMembers.length;
  useEffect(() => { if (stickRef.current) scrollToBottom(); }, [lastMessageId, typingCount]);

  const loadOlder = async () => {
    if (!cursor || loadingOlder) return;
    const requested = groupId;
    setLoadingOlder(true);
    try {
      const result = await request<{ messages: GroupMessage[]; cursor: number | null }>(token, `/groups/${segment(groupId)}/messages?before=${cursor}`);
      if (requestedGroup.current !== requested) return;
      setMessages(current => mergeMessages(result.messages, current)); setCursor(result.cursor);
    } catch (cause) { setError(errorText(cause)); }
    finally { setLoadingOlder(false); }
  };
  const send = async () => {
    const content = text.trim();
    if (!content || sending) return;
    setSending(true); setError(''); stickRef.current = true;
    try {
      const message = await request<GroupMessage>(token, `/groups/${segment(groupId)}/messages`, 'POST', { text: content });
      setText(''); setMessages(current => mergeMessages(current, [message])); void refresh();
    } catch (cause) { setError(errorText(cause)); }
    finally { setSending(false); }
  };
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); }
  };
  const mention = (botId: string) => {
    const bot = members.find(item => item.id === botId);
    if (!bot) return;
    setText(current => `${current}${current && !current.endsWith(' ') ? ' ' : ''}@${bot.name} `);
    requestAnimationFrame(() => composerRef.current?.focus());
  };

  if (!loaded) return <div className="flex h-full items-center justify-center"><Spinner size="lg" /></div>;
  if (!group) return <div className="flex h-full items-center justify-center p-6"><Alert status="danger"><Alert.Content><Alert.Description>{t('groups.notFound')}</Alert.Description><Button size="sm" variant="secondary" onPress={() => navigate('/')}>{t('bot.back')}</Button></Alert.Content></Alert></div>;

  return <div className="group-page">
    <header className="group-header">
      <GroupAvatar members={members} />
      <div className="min-w-0"><h1 className="truncate text-[15px] font-semibold tracking-tight">{group.name}</h1><p className="truncate text-xs text-muted">{t('groups.membersCount', { n: String(members.length) })}</p></div>
      <div className="ml-auto flex items-center gap-1"><IconButton label={t('groups.settings')} onPress={() => setSettings(true)}><Icon name="settings" size={19} /></IconButton></div>
    </header>

    <div
      ref={scrollRef}
      className="chat-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain"
      onScroll={event => {
        const node = event.currentTarget;
        const nearBottom = node.scrollHeight - node.clientHeight - node.scrollTop <= 64;
        stickRef.current = nearBottom; setShowJump(!nearBottom);
        if (node.scrollTop < 800 && !loadingOlder) void loadOlder();
      }}
    >
      <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col px-4 py-8 md:px-8" role="log" aria-label={group.name} aria-relevant="additions text">
        {cursor && <div className="mb-2 flex justify-center"><Button size="sm" variant="tertiary" isPending={loadingOlder} onPress={() => void loadOlder()}>{t('groups.loadOlder')}</Button></div>}
        {loading && !messages.length ? <div className="flex flex-1 items-center justify-center py-12"><Spinner size="sm" /></div> : !messages.length ? <div className="flex flex-1 items-center justify-center p-6"><div className="flex max-w-sm flex-col items-center gap-3 text-center">
          <GroupAvatar members={members} />
          <h2 className="text-xl font-semibold tracking-tight">{group.name}</h2>
          <p className="text-sm text-muted">{t('groups.emptyMessages')}</p>
        </div></div> : messages.map((message, index) => {
          const own = message.sender === 'user';
          const bot = own ? undefined : state.bots.find(item => item.id === message.sender);
          const date = new Date(message.createdAt);
          const previous = messages[index - 1];
          const previousDate = previous ? new Date(previous.createdAt) : null;
          const separates = !previousDate || !sameDay(previousDate, date);
          const consecutive = !separates && previous?.sender === message.sender;
          const next = messages[index + 1];
          const nextDate = next ? new Date(next.createdAt) : null;
          const nextSeparates = !next || !nextDate || !sameDay(nextDate, date);
          const groupEnd = !next || next.sender !== message.sender || nextSeparates;
          return <Fragment key={message.id}>
            {separates && <div className="my-7 text-center text-[11px] font-medium uppercase tracking-wide text-muted"><time dateTime={message.createdAt}>{timestamp(date)}</time></div>}
            <div className={`flex ${own ? 'justify-end' : 'justify-start'} ${consecutive ? 'mt-1.5' : 'mt-4'}`}>
              {!own && (consecutive ? <span className="size-[18px] shrink-0" /> : <BotAvatar name={bot?.name ?? message.sender} avatar={bot?.avatar} color={bot?.color} size="xs" />)}
              <div className={`chat-message-column flex min-w-0 flex-col gap-1 ${own ? 'items-end' : 'items-start'}`}>
                {!own && !consecutive && <span className="group-message-sender">{bot?.name ?? message.sender}</span>}
                <div className="chat-bubble-wrap">
                  <div className={`chat-bubble ${own ? 'chat-bubble-user' : 'chat-bubble-assistant'} ${consecutive ? '' : 'group-start'} ${groupEnd ? 'group-end' : ''}`} style={own ? { background: 'var(--accent)', color: 'var(--accent-foreground)' } : undefined} title={timestamp(date)}>
                    {own ? <p className="chat-selectable whitespace-pre-wrap break-words text-[14.5px] leading-relaxed [overflow-wrap:anywhere]">{message.text}</p> : <div className="chat-markdown chat-selectable text-[14.5px] leading-relaxed"><Markdown remarkPlugins={[remarkGfm, remarkBreaks]}>{message.text}</Markdown></div>}
                  </div>
                </div>
              </div>
            </div>
          </Fragment>;
        })}
        {typingMembers.map(({ bot, status }) => <div key={`typing:${bot.id}`} className="group-typing-row">
          <BotAvatar name={bot.name} avatar={bot.avatar} color={bot.color} size="xs" />
          <div className="group-typing-content">
            <span className="group-message-sender">{bot.name}</span>
            <TypingIndicator summary={status.activity?.summary} toolName={status.activity?.toolName} startedAt={status.activity?.startedAt} />
          </div>
        </div>)}
      </div>
    </div>

    <div className="composer-dock">
      <div className="chat-composer relative mx-auto w-full max-w-4xl shrink-0 px-4 md:px-8" aria-busy={sending}>
        {showJump && <div className="absolute inset-x-0 bottom-full flex justify-center pb-3"><Button isIconOnly size="sm" variant="secondary" className="rounded-full" onPress={scrollToBottom} aria-label={t('ui.jumpBottom')}><Icon name="arrowUp" size={16} className="rotate-180" /></Button></div>}
        {!members.length && <p className="group-no-members">{t('groups.noMembers')}</p>}
        {error && <Alert status="danger" className="mb-2"><Alert.Content><Alert.Description>{error}</Alert.Description></Alert.Content></Alert>}
        <div className="composer-shell">
          <div className="composer-row">
            <Dropdown>
              <Button isIconOnly size="sm" variant="ghost" className="composer-plus rounded-full" isDisabled={!members.length || sending} aria-label={t('groups.mention')}><span className="text-[17px] font-medium">@</span></Button>
              <Dropdown.Popover placement="top start"><Dropdown.Menu aria-label={t('groups.mention')} onAction={key => mention(String(key))}>
                {members.map(bot => <Dropdown.Item key={bot.id} id={bot.id} textValue={bot.name}><BotAvatar name={bot.name} avatar={bot.avatar} color={bot.color} size="xs" /><span className="truncate">{bot.name}</span></Dropdown.Item>)}
              </Dropdown.Menu></Dropdown.Popover>
            </Dropdown>
            <TextField className="composer-field" value={text} onChange={setText} aria-label={t('groups.placeholder')}>
              <TextArea ref={composerRef} rows={1} className="composer-input max-h-56 w-full resize-none" placeholder={t('groups.placeholder')} onKeyDown={keyDown} disabled={sending || !members.length} />
            </TextField>
            <div className="composer-actions"><Button isIconOnly size="sm" variant="primary" className="size-9 rounded-full" isDisabled={!text.trim() || sending || !members.length} onPress={() => void send()} aria-label={t('groups.send')}>{sending ? <Spinner size="sm" /> : <Icon name="arrowUp" size={18} />}</Button></div>
          </div>
        </div>
        <p className="group-composer-hint">{t('groups.composerHint')}</p>
      </div>
    </div>

    {settings && <GroupDialog group={group} onClose={() => setSettings(false)} onSaved={(saved: GroupSummary) => { setSettings(false); if (saved.id !== groupId) navigate(`/groups/${saved.id}`); }} onDeleted={() => navigate('/')} />}
  </div>;
}
