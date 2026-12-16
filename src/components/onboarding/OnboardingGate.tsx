import { useState, type FormEvent } from 'react';
import { Activity, ShieldCheck, UserCheck } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { SUPPORTED_LANGUAGES } from '../../i18n/translations';
import type { GenderOption, LanguageCode, UserProfile } from '../../types/pulso';
import type { SaveProfileInput } from '../../lib/api/pulsoApi';

interface OnboardingGateProps {
  defaultName: string;
  email: string | null;
  consentAlreadyAccepted?: boolean;
  onSubmit: (input: SaveProfileInput) => Promise<UserProfile>;
  onOpenTerms: () => void;
}

export function OnboardingGate({
  defaultName,
  email,
  consentAlreadyAccepted = false,
  onSubmit,
  onOpenTerms,
}: OnboardingGateProps) {
  const { language, setLanguage, t } = useI18n();
  const [fullName, setFullName] = useState(defaultName);
  const [age, setAge] = useState('25');
  const [gender, setGender] = useState<GenderOption>('prefer_not_to_say');
  const [acceptedTerms, setAcceptedTerms] = useState(consentAlreadyAccepted);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = fullName.trim();
    const numericAge = Number(age);

    if (trimmed.length < 1 || trimmed.length > 100) {
      setError('Please enter your full name (1-100 characters).');
      return;
    }
    if (!Number.isInteger(numericAge) || numericAge < 5 || numericAge > 120) {
      setError('Please enter a valid age between 5 and 120.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the Pulso Terms & Conditions to continue.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        full_name: trimmed,
        age: numericAge,
        gender,
        preferred_language: language,
        accepted_terms: true,
        email,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-5">
          <div className="flex size-11 items-center justify-center rounded-xl bg-red-600 text-white">
            <Activity className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-slate-900 text-balance">
              {t('onboardingTitle')}
            </h1>
            <p className="mt-0.5 text-sm text-slate-600 text-pretty">
              {t('onboardingSubtitle')}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label htmlFor="onboard-name" className="block text-sm font-medium text-slate-700">
              {t('fieldFullName')}
            </label>
            <input
              id="onboard-name"
              type="text"
              required
              maxLength={100}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 transition-colors focus:border-red-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="onboard-age" className="block text-sm font-medium text-slate-700">
                {t('fieldAge')}
              </label>
              <input
                id="onboard-age"
                type="number"
                required
                min={5}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3.5 text-sm text-slate-900 tabular-nums transition-colors focus:border-red-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="onboard-gender" className="block text-sm font-medium text-slate-700">
                {t('fieldGender')}
              </label>
              <select
                id="onboard-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderOption)}
                className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm text-slate-900 transition-colors focus:border-red-600 focus:outline-none"
              >
                <option value="male">{t('genderMale')}</option>
                <option value="female">{t('genderFemale')}</option>
                <option value="non_binary">{t('genderNonBinary')}</option>
                <option value="prefer_not_to_say">{t('genderPreferNot')}</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="onboard-language" className="block text-sm font-medium text-slate-700">
              {t('fieldLanguage')}
            </label>
            <select
              id="onboard-language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm text-slate-900 transition-colors focus:border-red-600 focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeLabel} ({lang.label})
                </option>
              ))}
            </select>
          </div>

          {!consentAlreadyAccepted ? (
            <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="mt-0.5 size-5 shrink-0 rounded border-slate-300 accent-red-600"
                />
                <span className="text-sm leading-snug text-slate-700">
                  {t('termsCheckboxLabel')}{' '}
                  <button
                    type="button"
                    onClick={onOpenTerms}
                    className="font-medium text-red-700 underline decoration-red-300 underline-offset-2 hover:text-red-800"
                  >
                    {t('termsReadLink')}
                  </button>
                </span>
              </label>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs text-emerald-900">
              <span className="flex items-center gap-2 font-medium">
                <ShieldCheck className="size-4 shrink-0 text-emerald-700" strokeWidth={1.75} aria-hidden="true" />
                <span>{t('consentCheckboxText')}</span>
              </span>
              <button
                type="button"
                onClick={onOpenTerms}
                className="shrink-0 font-medium text-emerald-800 underline underline-offset-2"
              >
                {t('navTerms')}
              </button>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-[10px] border border-red-300 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <UserCheck className="size-4" strokeWidth={1.5} aria-hidden="true" />
            <span>{submitting ? t('saving') : t('saveAndContinue')}</span>
          </button>

          <p className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <ShieldCheck className="size-4 text-red-600" strokeWidth={1.5} aria-hidden="true" />
            <span>{t('authFeaturePrivacy')}</span>
          </p>
        </form>
      </div>
    </div>
  );
}
