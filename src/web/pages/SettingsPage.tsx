import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { BookOpen, Info, KeyRound, Monitor, Plug, Server, SlidersHorizontal, Sun, UserRound } from 'lucide-react';
import { useI18n } from '../i18n';
import useUnsavedChanges from '../ui/useUnsavedChanges';
import AboutPage from './AboutPage';
import AdvancedPage from './AdvancedPage';
import AppearancePage from './AppearancePage';
import ComputersPage from './ComputersPage';
import ConnectorsPage from './ConnectorsPage';
import ProfilePage from './ProfilePage';
import ProvidersPage from './ProvidersPage';
import SecurityPage from './SecurityPage';
import SkillsPage from './SkillsPage';

export default function SettingsPage() {
  const { tab = 'profile' } = useParams();
  if (!['profile', 'providers', 'connectors', 'computers', 'skills', 'appearance', 'advanced', 'security', 'about'].includes(tab)) return <Navigate to="/settings/profile" replace />;
  return <SettingsContent key={tab} tab={tab} />;
}

function SettingsContent({ tab }: { tab: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState(false);
  const leaveDialog = useUnsavedChanges(dirty, pending);
  const go = (next: string) => { if (!pending) navigate(`/settings/${next}`); };
  return (
    <div className="page-scroll">
      <div className="mx-auto w-full max-w-[1180px] px-5 py-6 md:px-8 md:py-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:gap-12">
          <aside className="lg:w-52 lg:shrink-0">
            <h1 className="px-3 text-xl font-semibold tracking-tight">{t('nav.settings')}</h1>
            <nav className="mt-5 grid grid-cols-2 gap-1 sm:grid-cols-3 lg:flex lg:flex-col" aria-label={t('nav.settings')}>
              <button type="button" className="settings-link" data-active={tab === 'profile' ? 'true' : undefined} aria-current={tab === 'profile' ? 'page' : undefined} onClick={() => go('profile')} disabled={pending}>
                <UserRound size={17} aria-hidden="true" /><span>{t('nav.profile')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'providers' ? 'true' : undefined} aria-current={tab === 'providers' ? 'page' : undefined} onClick={() => go('providers')} disabled={pending}>
                <Server size={17} aria-hidden="true" /><span>{t('nav.providers')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'connectors' ? 'true' : undefined} aria-current={tab === 'connectors' ? 'page' : undefined} onClick={() => go('connectors')} disabled={pending}>
                <Plug size={17} aria-hidden="true" /><span>{t('nav.connectors')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'computers' ? 'true' : undefined} aria-current={tab === 'computers' ? 'page' : undefined} onClick={() => go('computers')} disabled={pending}>
                <Monitor size={17} aria-hidden="true" /><span>{t('nav.computers')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'skills' ? 'true' : undefined} aria-current={tab === 'skills' ? 'page' : undefined} onClick={() => go('skills')} disabled={pending}>
                <BookOpen size={17} aria-hidden="true" /><span>{t('nav.skills')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'appearance' ? 'true' : undefined} aria-current={tab === 'appearance' ? 'page' : undefined} onClick={() => go('appearance')} disabled={pending}>
                <Sun size={17} aria-hidden="true" /><span>{t('appearance.title')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'security' ? 'true' : undefined} aria-current={tab === 'security' ? 'page' : undefined} onClick={() => go('security')} disabled={pending}>
                <KeyRound size={17} aria-hidden="true" /><span>{t('nav.security')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'advanced' ? 'true' : undefined} aria-current={tab === 'advanced' ? 'page' : undefined} onClick={() => go('advanced')} disabled={pending}>
                <SlidersHorizontal size={17} aria-hidden="true" /><span>{t('nav.advanced')}</span>
              </button>
              <button type="button" className="settings-link" data-active={tab === 'about' ? 'true' : undefined} aria-current={tab === 'about' ? 'page' : undefined} onClick={() => go('about')} disabled={pending}>
                <Info size={17} aria-hidden="true" /><span>{t('about.title')}</span>
              </button>
            </nav>
          </aside>
          <div className="min-w-0 flex-1">
            {tab === 'profile' && <ProfilePage onDirtyChange={setDirty} onPendingChange={setPending} />}
            {tab === 'providers' && <ProvidersPage onDirtyChange={setDirty} onPendingChange={setPending} />}
            {tab === 'connectors' && <ConnectorsPage onDirtyChange={setDirty} onPendingChange={setPending} />}
            {tab === 'computers' && <ComputersPage />}
            {tab === 'skills' && <SkillsPage onPendingChange={setPending} />}
            {tab === 'appearance' && <AppearancePage />}
            {tab === 'advanced' && <AdvancedPage />}
            {tab === 'security' && <SecurityPage />}
            {tab === 'about' && <AboutPage />}
          </div>
        </div>
      </div>
      {leaveDialog}
    </div>
  );
}
