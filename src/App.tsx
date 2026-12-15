import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClerkLoaded,
  ClerkLoading,
  Show,
  UserButton,
  useAuth,
  useUser,
} from '@clerk/react';
import {
  Activity,
  BarChart3,
  BookOpen,
  HeartPulse,
  Menu,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/auth/AuthScreen';
import { HowItWorksView } from './components/guide/HowItWorksView';
import { TermsModal } from './components/legal/TermsModal';
import { MonitorView } from './components/monitor/MonitorView';
import { OnboardingGate } from './components/onboarding/OnboardingGate';
import { ReportsView } from './components/reports/ReportsView';
import { SettingsView } from './components/settings/SettingsView';
import { useI18n } from './i18n/I18nContext';
import {
  pulsoApi,
  type SaveMeasurementInput,
  type SaveProfileInput,
} from './lib/api/pulsoApi';
import type { LanguageCode, MeasurementRecord, UserProfile } from './types/pulso';

type ActiveTab = 'monitor' | 'reports' | 'guide' | 'settings';

function AuthenticatedWorkspace({ onOpenTerms }: { onOpenTerms: () => void }) {
  const { getToken } = useAuth();
  const { user } = useUser();
  const { setLanguage, t } = useI18n();

  const [tab, setTab] = useState<ActiveTab>('monitor');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
  const [loadingMeasurements, setLoadingMeasurements] = useState(false);
  const getTokenRef = useRef(getToken);
  const setLanguageRef = useRef(setLanguage);

  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  useEffect(() => {
    setLanguageRef.current = setLanguage;
  }, [setLanguage]);

  const loadWorkspace = useCallback(async () => {
    setProfileError(null);
    try {
      const me = await pulsoApi.getMe(() => getTokenRef.current());
      setProfile(me);
      if (me) {
        setLanguageRef.current(me.preferred_language);
        setLoadingMeasurements(true);
        const rows = await pulsoApi.listMeasurements(() => getTokenRef.current(), { limit: 400 });
        setMeasurements(rows);
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to load workspace');
    } finally {
      setProfileLoaded(true);
      setLoadingMeasurements(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const handleSaveProfile = async (input: SaveProfileInput): Promise<UserProfile> => {
    const saved = await pulsoApi.saveProfile(getToken, input);
    setProfile(saved);
    setLanguage(saved.preferred_language);
    if (measurements.length === 0) {
      const rows = await pulsoApi.listMeasurements(getToken, { limit: 400 }).catch(() => []);
      setMeasurements(rows);
    }
    return saved;
  };

  const handleChangeLanguage = async (lang: LanguageCode) => {
    setLanguage(lang);
    if (profile) {
      setProfile({ ...profile, preferred_language: lang });
      try {
        await pulsoApi.updateLanguage(getToken, lang);
      } catch {
        // Keep local language update even if offline
      }
    }
  };

  const handleSaveMeasurement = async (
    input: SaveMeasurementInput,
  ): Promise<MeasurementRecord> => {
    const saved = await pulsoApi.saveMeasurement(getToken, input);
    setMeasurements((prev) => [saved, ...prev]);
    return saved;
  };

  const handleDeleteMeasurement = async (id: string) => {
    await pulsoApi.deleteMeasurement(getToken, id);
    setMeasurements((prev) => prev.filter((m) => m.id !== id));
  };

  const handleClearAll = async () => {
    await pulsoApi.clearMeasurements(getToken);
    setMeasurements([]);
  };

  if (!profileLoaded) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50">
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 shadow-sm">
          <HeartPulse className="size-5 text-red-600" strokeWidth={1.75} aria-hidden="true" />
          <span className="text-sm font-medium text-slate-700">Loading Pulso profile...</span>
        </div>
      </div>
    );
  }

  if (profileError && !profile) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
        <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm font-medium text-red-800">{profileError}</p>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="mt-4 min-h-10 rounded-[10px] bg-red-600 px-4 text-xs font-medium text-white hover:bg-red-700"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!profile) {
    const defaultName =
      user?.fullName?.trim() ||
      [user?.firstName, user?.lastName].filter(Boolean).join(' ').trim() ||
      '';
    const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? null;

    return (
      <OnboardingGate
        defaultName={defaultName}
        email={primaryEmail}
        onSubmit={handleSaveProfile}
        onOpenTerms={onOpenTerms}
      />
    );
  }

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Activity }> = [
    { id: 'monitor', label: t('navMonitor'), icon: HeartPulse },
    { id: 'reports', label: t('navReports'), icon: BarChart3 },
    { id: 'guide', label: t('navGuide'), icon: BookOpen },
    { id: 'settings', label: t('navSettings'), icon: Settings },
  ];

  return (
    <div className="min-h-dvh bg-slate-50">
      <a
        href="#pulso-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[50] focus:rounded-lg focus:bg-red-600 focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-white"
      >
        Skip to content
      </a>

      {/* Header */}
      <header className="no-print sticky top-0 z-[20] border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-xl bg-red-600 text-white">
              <Activity className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div>
              <span className="text-base font-semibold tracking-tight text-slate-900">
                {t('appName')}
              </span>
              <span className="hidden text-xs text-slate-500 sm:ml-2 sm:inline">
                {profile.full_name} • {profile.age}y
              </span>
            </div>
          </div>

          {/* Desktop Navigation */}
          <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`nav-${item.id}`}
                  onClick={() => setTab(item.id)}
                  className={`flex min-h-10 items-center gap-2 rounded-[10px] px-3.5 text-sm font-medium transition-colors ${
                    active
                      ? 'bg-red-50 text-red-700'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenTerms}
              className="hidden min-h-9 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 sm:inline-flex"
            >
              <ShieldCheck className="size-3.5 text-red-600" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('navTerms')}</span>
            </button>

            <UserButton />

            <button
              type="button"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex size-10 items-center justify-center rounded-[10px] border border-slate-200 text-slate-700 md:hidden"
            >
              {mobileMenuOpen ? (
                <X className="size-5" strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <Menu className="size-5" strokeWidth={1.5} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile"
            className="border-t border-slate-200 bg-white px-4 py-3 md:hidden"
          >
            <div className="grid grid-cols-2 gap-2">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex min-h-11 items-center gap-2 rounded-[10px] px-3 text-sm font-medium ${
                      active ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-700'
                    }`}
                  >
                    <Icon className="size-4" strokeWidth={1.5} aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* Main Content */}
      <main id="pulso-main" className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {tab === 'monitor' && (
          <MonitorView profile={profile} onSaveMeasurement={handleSaveMeasurement} />
        )}
        {tab === 'reports' && (
          <ReportsView
            profile={profile}
            measurements={measurements}
            loading={loadingMeasurements}
            onDeleteMeasurement={handleDeleteMeasurement}
            onClearAll={handleClearAll}
            onGoToMonitor={() => setTab('monitor')}
          />
        )}
        {tab === 'guide' && <HowItWorksView />}
        {tab === 'settings' && (
          <SettingsView
            profile={profile}
            onUpdateProfile={handleSaveProfile}
            onChangeLanguage={handleChangeLanguage}
            onOpenTerms={onOpenTerms}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  const [termsOpen, setTermsOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.location.pathname === '/terms';
    }
    return false;
  });

  return (
    <>
      <ClerkLoading>
        <div className="flex min-h-dvh items-center justify-center bg-slate-50">
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-4 shadow-sm">
            <HeartPulse className="size-5 text-red-600" strokeWidth={1.75} aria-hidden="true" />
            <span className="text-sm font-medium text-slate-700">Pulso</span>
          </div>
        </div>
      </ClerkLoading>

      <ClerkLoaded>
        <Show when="signed-out">
          <AuthScreen onOpenTerms={() => setTermsOpen(true)} />
        </Show>

        <Show when="signed-in">
          <AuthenticatedWorkspace onOpenTerms={() => setTermsOpen(true)} />
        </Show>
      </ClerkLoaded>

      <TermsModal open={termsOpen} onClose={() => setTermsOpen(false)} />
    </>
  );
}
