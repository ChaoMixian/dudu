import { useState } from 'react';
import { Alert, Button, Form, Input, Label, TextField } from '@heroui/react';
import { KeyRound } from 'lucide-react';
import { changePassword, errorText } from '../lib/api';
import { useAuth } from '../auth/AuthContext';
import { useLive } from '../state/LiveContext';
import { useI18n } from '../i18n';

export default function SecurityPage() {
  const { token, authRequired, adopt } = useAuth();
  const { notify } = useLive();
  const { t } = useI18n();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ready = next.trim().length >= 6 && next === confirm && (!authRequired || current.length > 0);

  const submit = async () => {
    if (saving || !ready) return;
    if (next.trim().length < 6) { setError(t('security.tooShort')); return; }
    if (next !== confirm) { setError(t('security.mismatch')); return; }
    setSaving(true);
    setError('');
    try {
      adopt(await changePassword(token, current, next.trim()));
      setCurrent(''); setNext(''); setConfirm('');
      notify('success', t('security.saved'));
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <header>
        <h2 className="text-2xl font-semibold tracking-tight">{t('security.title')}</h2>
        <p className="mt-1.5 text-sm text-muted">{t('security.desc')}</p>
      </header>

      <Form className="flex min-w-0 flex-col gap-5" validationBehavior="aria" aria-busy={saving} onSubmit={event => { event.preventDefault(); void submit(); }}>
        {error && <Alert status="danger" role="alert"><Alert.Content><Alert.Description>{error}</Alert.Description></Alert.Content></Alert>}

        {authRequired && (
          <TextField value={current} isDisabled={saving} onChange={setCurrent}>
            <Label>{t('security.current')}</Label>
            <Input type="password" autoComplete="current-password" placeholder={t('security.currentPlaceholder')} />
          </TextField>
        )}

        <TextField value={next} isDisabled={saving} onChange={setNext}>
          <Label>{t('security.next')}</Label>
          <Input type="password" autoComplete="new-password" placeholder={t('security.nextPlaceholder')} />
        </TextField>

        <TextField value={confirm} isDisabled={saving} onChange={setConfirm}>
          <Label>{t('security.confirm')}</Label>
          <Input type="password" autoComplete="new-password" placeholder={t('security.confirmPlaceholder')} />
        </TextField>

        <p className="text-xs text-muted">{t('security.hint')}</p>

        <div className="flex justify-end">
          <Button type="submit" className="rounded-full" variant="secondary" isDisabled={saving || !ready} isPending={saving}>
            <KeyRound size={16} aria-hidden="true" />{t('security.save')}
          </Button>
        </div>
      </Form>
    </div>
  );
}
