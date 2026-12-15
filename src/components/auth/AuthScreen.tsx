import { useState } from 'react';
import { SignIn, SignUp } from '@clerk/react';
import { Activity, Camera, FileText, Globe, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { SUPPORTED_LANGUAGES } from '../../i18n/translations';
import type { LanguageCode } from '../../types/pulso';

interface AuthScreenProps {
  onOpenTerms: () => void;
}

const clerkAppearance = {
  variables: {
    colorPrimary: '#dc2626',
    colorBackground: '#ffffff',
    colorForeground: '#111827',
    colorMutedForeground: '#4b5563',
    borderRadius: '10px',
    fontFamily: 'Figtree, system-ui, sans-serif',
  },
  options: {
    socialButtonsVariant: 'blockButton' as const,
    socialButtonsPlacement: 'top' as const,
  },
};

export function AuthScreen({ onOpenTerms }: AuthScreenProps) {
  const { language, setLanguage, t } = useI18n();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-red-600 text-white">
              <Activity className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div>
              <span className="text-base font-semibold text-slate-900">{t('appName')}</span>
              <span className="hidden text-xs text-slate-500 sm:ml-2 sm:inline">
                {t('appTagline')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label htmlFor="auth-lang" className="sr-only">
              {t('fieldLanguage')}
            </label>
            <div className="flex items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-2.5 py-1.5">
              <Globe className="size-4 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
              <select
                id="auth-lang"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                className="bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.nativeLabel}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={onOpenTerms}
              className="min-h-9 rounded-[10px] px-3 text-xs font-medium text-slate-600 transition-colors hover:bg-red-50 hover:text-red-700"
            >
              {t('navTerms')}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:py-16">
        <section className="space-y-6 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-700">
            <span className="size-2 rounded-full bg-red-600" aria-hidden="true" />
            <span>PPG + rPPG Clinical Wellness Telemetry</span>
          </div>

          <h1 className="text-3xl font-semibold tracking-tight text-slate-900 text-balance sm:text-4xl">
            {t('authHeading')}
          </h1>

          <p className="text-base leading-relaxed text-slate-600 text-pretty">
            {t('authSubheading')}
          </p>

          {/* Clean clinical waveform instrument preview */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <span className="text-xs font-medium text-slate-500">{t('panelPulseWaveform')}</span>
              <span className="font-mono-telemetry text-sm font-semibold text-red-600">
                72.0 {t('unitBpm')}
              </span>
            </div>
            <svg
              viewBox="0 0 420 90"
              className="mt-3 h-20 w-full"
              aria-hidden="true"
            >
              <line x1="0" y1="45" x2="420" y2="45" stroke="#F3F4F6" strokeWidth="1" />
              <line x1="0" y1="22" x2="420" y2="22" stroke="#F9FAFB" strokeWidth="1" />
              <line x1="0" y1="68" x2="420" y2="68" stroke="#F9FAFB" strokeWidth="1" />
              <path
                d="M0 54 L28 54 L40 46 L52 54 L76 54 L88 18 L98 70 L108 42 L120 54 L156 54 L168 46 L180 54 L204 54 L216 18 L226 70 L236 42 L248 54 L284 54 L296 46 L308 54 L332 54 L344 18 L354 70 L364 42 L376 54 L420 54"
                fill="none"
                stroke="#DC2626"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          <ul className="space-y-3 text-sm text-slate-700">
            <li className="flex items-start gap-3">
              <Camera className="mt-0.5 size-4 shrink-0 text-red-600" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('authFeatureCamera')}</span>
            </li>
            <li className="flex items-start gap-3">
              <FileText className="mt-0.5 size-4 shrink-0 text-red-600" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('authFeaturePrecision')}</span>
            </li>
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-red-600" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('authFeaturePrivacy')}</span>
            </li>
          </ul>
        </section>

        <section className="flex flex-col items-center lg:col-span-6">
          <div className="w-full max-w-md space-y-4">
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setMode('sign-in')}
                className={`min-h-10 rounded-lg text-sm font-medium transition-colors ${
                  mode === 'sign-in'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('authModeSignIn')}
              </button>
              <button
                type="button"
                onClick={() => setMode('sign-up')}
                className={`min-h-10 rounded-lg text-sm font-medium transition-colors ${
                  mode === 'sign-up'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('authModeSignUp')}
              </button>
            </div>

            <div className="flex justify-center">
              {mode === 'sign-in' ? (
                <SignIn routing="hash" appearance={clerkAppearance} />
              ) : (
                <SignUp routing="hash" appearance={clerkAppearance} />
              )}
            </div>

            <p className="text-center text-xs text-slate-500">
              {t('authTermsPrompt')}{' '}
              <button
                type="button"
                onClick={onOpenTerms}
                className="font-medium text-red-700 underline underline-offset-2 hover:text-red-800"
              >
                {t('navTerms')}
              </button>
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
