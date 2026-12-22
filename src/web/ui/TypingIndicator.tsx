import { useEffect, useState } from 'react';
import { useI18n } from '../i18n';

export default function TypingIndicator({ summary, toolName, startedAt }: { summary?: string; toolName?: string; startedAt?: string }) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [summary, toolName, startedAt]);
  const label = summary || (!toolName ? t('message.thinking')
    : toolName === 'bash' ? t('activity.command')
    : toolName === 'read' ? t('activity.reading')
    : toolName === 'write' || toolName === 'edit' ? t('activity.writing')
    : toolName === 'grep' || toolName === 'find' || toolName === 'ls' ? t('activity.searching')
    : toolName === 'message_send' ? t('activity.replying')
    : toolName === 'environment' ? t('activity.environment')
    : toolName === 'events_manage' ? t('activity.events')
    : toolName.startsWith('computer__') ? t('activity.computer')
    : toolName.includes('__') ? t('activity.connector', { name: toolName.split('__')[0]! })
    : t('activity.tool', { name: toolName }));
  const seconds = startedAt ? Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000)) : 0;
  const text = `${label}${seconds >= 5 ? ` · ${seconds}s` : ''}`;
  return (
    <div className="typing-row">
      <div className="typing-bubble" aria-label={text}><span /><span /><span /></div>
      <span className="typing-activity" title={text}>{text}</span>
    </div>
  );
}
