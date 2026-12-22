import { useState } from 'react';
import { Alert, AlertDialog, Button, Form, Input, Label, Modal, Spinner, TextField } from '@heroui/react';
import type { GroupSummary } from '../../contracts';
import { errorText, request } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import { useLive } from '../state/LiveContext';
import { useI18n } from '../i18n';
import BotAvatar from './BotAvatar';
import Icon from './Icon';
import IconButton from './IconButton';

export default function GroupDialog({ group, onClose, onSaved, onDeleted }: {
  group?: GroupSummary;
  onClose: () => void;
  onSaved: (group: GroupSummary, created: boolean) => void;
  onDeleted?: () => void;
}) {
  const { token } = useAuth();
  const { state, refresh } = useLive();
  const { t } = useI18n();
  const [name, setName] = useState(group?.name ?? '');
  const initialMembers = group?.memberIds ?? [];
  const [memberIds, setMemberIds] = useState<string[]>(initialMembers);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const toggleMember = (botId: string, selected: boolean) => {
    setMemberIds(current => {
      const next = selected ? [...new Set([...current, botId])] : current.filter(id => id !== botId);
      return next;
    });
    setError('');
  };
  const save = async () => {
    if (pending) return;
    if (!name.trim()) { setError(t('groups.nameRequired')); return; }
    if (!memberIds.length) { setError(t('groups.membersRequired')); return; }
    setPending(true); setError('');
    try {
      const saved = await request<GroupSummary>(token, group ? `/groups/${encodeURIComponent(group.id)}` : '/groups', group ? 'PUT' : 'POST', { name: name.trim(), memberIds });
      await refresh();
      onSaved(saved, !group);
    } catch (cause) { setError(errorText(cause)); }
    finally { setPending(false); }
  };
  const remove = async () => {
    if (!group || pending) return;
    setPending(true); setError('');
    try {
      await request(token, `/groups/${encodeURIComponent(group.id)}`, 'DELETE');
      await refresh();
      onDeleted?.();
      onClose();
    } catch (cause) { setError(errorText(cause)); setConfirmDelete(false); }
    finally { setPending(false); }
  };

  return <Modal isOpen onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <Modal.Backdrop isDismissable={!pending}><Modal.Container size="md" scroll="inside" placement="center"><Modal.Dialog>
      <Modal.Header><div className="flex items-center justify-between"><Modal.Heading>{group ? t('groups.settings') : t('groups.create')}</Modal.Heading><IconButton label={t('common.close')} isDisabled={pending} onPress={onClose}><Icon name="close" size={18} /></IconButton></div></Modal.Header>
      <Modal.Body>
        <Form className="flex flex-col gap-5" validationBehavior="aria" onSubmit={event => { event.preventDefault(); void save(); }}>
          {error && <Alert status="danger"><Alert.Content><Alert.Description>{error}</Alert.Description></Alert.Content></Alert>}
          <TextField value={name} isDisabled={pending} onChange={value => { setName(value); setError(''); }}><Label>{t('groups.name')}</Label><Input placeholder={t('groups.namePlaceholder')} maxLength={80} /></TextField>
          <section className="flex flex-col gap-2">
            <Label>{t('groups.members')}</Label>
            <p className="text-xs text-muted">{t('groups.mentionHint')}</p>
            <div className="group-member-list">
              {!state.bots.length && <p className="text-sm text-muted">{t('groups.noBots')}</p>}
              {state.bots.map(bot => {
                const selected = memberIds.includes(bot.id);
                return <button key={bot.id} type="button" role="checkbox" aria-checked={selected} className="group-member-option" data-selected={selected ? 'true' : undefined} disabled={pending} onClick={() => toggleMember(bot.id, !selected)}>
                  <BotAvatar name={bot.name} avatar={bot.avatar} color={bot.color} size="sm" />
                  <span className="group-member-name">{bot.name}</span>
                  <span className="group-member-check">{selected && <Icon name="check" size={13} />}</span>
                </button>;
              })}
            </div>
            {!memberIds.length && <p className="text-xs text-muted">{t('groups.membersRequired')}</p>}
          </section>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {group ? <Button type="button" variant="danger" isDisabled={pending} onPress={() => setConfirmDelete(true)}><Icon name="trash" size={15} />{t('groups.delete')}</Button> : <span />}
            <div className="flex gap-2"><Button type="button" variant="tertiary" isDisabled={pending} onPress={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="secondary" isDisabled={pending || !memberIds.length} isPending={pending}>{pending && <Spinner size="sm" />}{t('gui.save')}</Button></div>
          </div>
        </Form>
      </Modal.Body>
    </Modal.Dialog></Modal.Container></Modal.Backdrop>
    <AlertDialog isOpen={confirmDelete} onOpenChange={setConfirmDelete}>
      <AlertDialog.Backdrop><AlertDialog.Container><AlertDialog.Dialog>
        <AlertDialog.Header><AlertDialog.Heading>{t('groups.deleteTitle')}</AlertDialog.Heading></AlertDialog.Header>
        <AlertDialog.Body><p>{t('groups.deleteConfirm', { name: group?.name ?? '' })}</p></AlertDialog.Body>
        <AlertDialog.Footer><Button variant="tertiary" onPress={() => setConfirmDelete(false)}>{t('common.cancel')}</Button><Button variant="danger" isPending={pending} onPress={() => void remove()}>{t('groups.delete')}</Button></AlertDialog.Footer>
      </AlertDialog.Dialog></AlertDialog.Container></AlertDialog.Backdrop>
    </AlertDialog>
  </Modal>;
}
