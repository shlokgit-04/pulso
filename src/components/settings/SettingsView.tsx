import { useState, type FormEvent } from 'react';
import { Check, Globe, ShieldCheck, User } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { SUPPORTED_LANGUAGES } from '../../i18n/translations';
import type { GenderOption, LanguageCode, UserProfile } from '../../types/pulso';
import type { SaveProfileInput } from '../../lib/api/pulsoApi';

interface SettingsViewProps {
  profile: UserProfile;
  onUpdateProfile: (input: SaveProfileInput) => Promise<UserProfile>;
  onChangeLanguage: (lang: LanguageCode) => Promise<void>;
  onOpenTerms: () => void;
}

export function SettingsView({
  profile,
  onUpdateProfile,
  onChangeLanguage,
  onOpenTerms,
}: SettingsViewProps) {
  const { language, t } = useI18n();
  const [fullName, setFullName] = useState(profile.full_name ?? '');
  const [age, setAge] = useState(String(profile.age ?? 25));
  const [gender, setGender] = useState<GenderOption>(profile.gender ?? 'prefer_not_to_say');
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSavedFlag(false);
    const trimmed = fullName.trim();
    const numericAge = Number(age);

    if (trimmed.length < 1 || trimmed.length > 100) {
      setError('Full name must be 1 to 100 characters.');
      return;
    }
    if (!Number.isInteger(numericAge) || numericAge < 5 || numericAge > 120) {
      setError('Age must be between 5 and 120.');
      return;
    }

    setSaving(true);
    try {
      await onUpdateProfile({
        full_name: trimmed,
        age: numericAge,
        gender,
        preferred_language: language,
        accepted_terms: true,
        email: profile.email,
      });
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">{t('settingsTitle')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('settingsSubtitle')}</p>
      </div>

      {/* Language Selector Card */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
            <Globe className="size-5" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {t('languageSectionTitle')}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">{t('languageSectionDesc')}</p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = language === lang.code;
            return (
              <button
                key={lang.code}
                type="button"
                data-testid={`lang-btn-${lang.code}`}
                onClick={() => void onChangeLanguage(lang.code)}
                className={`flex min-h-11 items-center justify-between rounded-[10px] border px-3.5 text-left text-sm transition-colors ${
                  active
                    ? 'border-red-600 bg-red-50/70 font-medium text-red-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div>
                  <div className="text-sm">{lang.nativeLabel}</div>
                  <div className="text-[11px] text-slate-500">{lang.label}</div>
                </div>
                {active && <Check className="size-4 text-red-600" strokeWidth={2} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* Biometric Profile Form */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
          <div className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <User className="size-5" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">{t('onboardingTitle')}</h2>
            <p className="text-xs text-slate-500">{profile.email ?? profile.user_id}</p>
          </div>
        </div>

        <form onSubmit={handleSave} className="mt-5 space-y-4">
          <div>
            <label htmlFor="settings-name" className="block text-sm font-medium text-slate-700">
              {t('fieldFullName')}
            </label>
            <input
              id="settings-name"
              type="text"
              required
              maxLength={100}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-red-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="settings-age" className="block text-sm font-medium text-slate-700">
                {t('fieldAge')}
              </label>
              <input
                id="settings-age"
                type="number"
                required
                min={5}
                max={120}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 px-3.5 text-sm text-slate-900 tabular-nums focus:border-red-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="settings-gender" className="block text-sm font-medium text-slate-700">
                {t('fieldGender')}
              </label>
              <select
                id="settings-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value as GenderOption)}
                className="mt-1.5 min-h-11 w-full rounded-[10px] border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-red-600 focus:outline-none"
              >
                <option value="male">{t('genderMale')}</option>
                <option value="female">{t('genderFemale')}</option>
                <option value="non_binary">{t('genderNonBinary')}</option>
                <option value="prefer_not_to_say">{t('genderPreferNot')}</option>
              </select>
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="min-h-11 rounded-[10px] bg-red-600 px-5 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60"
            >
              {saving ? t('saving') : t('saveProfile')}
            </button>
            {savedFlag && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                <Check className="size-4" strokeWidth={2} aria-hidden="true" />
                {t('savedSuccess')}
              </span>
            )}
          </div>
        </form>
      </section>

      {/* Legal & T&C */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <ShieldCheck className="size-5 text-red-600" strokeWidth={1.5} aria-hidden="true" />
          <div>
            <p className="text-sm font-semibold text-slate-900">{t('termsTitle')}</p>
            <p className="text-xs text-slate-500">
              Accepted: {new Date(profile.accepted_terms_at).toLocaleDateString()} (v{profile.terms_version})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenTerms}
          className="min-h-10 rounded-[10px] border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
        >
          {t('termsReadLink')}
        </button>
      </section>
    </div>
  );
}
