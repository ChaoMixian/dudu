import type { BotConfig } from '../../contracts';
import BotAvatar from './BotAvatar';
import Icon from './Icon';

export default function GroupAvatar({ members }: { members: BotConfig[] }) {
  return <span className="group-avatar" aria-hidden="true">
    {members.length ? members.slice(0, 3).map(member => <BotAvatar key={member.id} name={member.name} avatar={member.avatar} color={member.color} size="xs" />) : <span className="group-avatar-empty"><Icon name="users" size={16} /></span>}
  </span>;
}
