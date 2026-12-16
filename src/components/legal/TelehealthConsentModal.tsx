import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Camera, FileText, Lock, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

interface TelehealthConsentModalProps {
  open: boolean;
  onAccept: () => Promise<void>;
  onOpenFullTerms: () => void;
}

export function TelehealthConsentModal({
  open,
  onAccept,
  onOpenFullTerms,
}: TelehealthConsentModalProps) {
  const { t } = useI18n();
  const [checked, setChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkboxRef = useRef<HTMLInputElement | null>(null);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    if (open) {
      setChecked(false);
      setError(null);
      checkboxRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!checked) {
      setError(t('consentRequiredError'));
      return;
    }

    setSubmitting(true);
    try {
      await onAccept();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save consent');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[50] flex items-center justify-center bg-slate-900/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="telehealth-consent-modal"
    >
      <div className="w-full max-w-xl rounded-2xl border border-red-200 bg-white p-6 shadow-xl sm:p-7">
        <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white">
            <ShieldCheck className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-lg font-semibold text-slate-900 text-balance sm:text-xl">
              {t('consentModalTitle')}
            </h1>
            <p className="mt-1 text-xs text-slate-600 text-pretty sm:text-sm">
              {t('consentModalSubtitle')}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 text-sm leading-relaxed text-red-950 text-pretty">
            <p className="font-medium">{t('consentStatement')}</p>
          </div>

          <ul className="space-y-2.5 text-xs text-slate-700 sm:text-sm">
            <li className="flex items-start gap-2.5">
              <Camera className="mt-0.5 size-4 shrink-0 text-red-600" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-pretty">{t('consentPoint1')}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-red-600" strokeWidth={1.75} aria-hidden="true" />
              <span className="text-pretty">{t('consentPoint2')}</span>
            </li>
          </ul>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                ref={checkboxRef}
                type="checkbox"
                data-testid="consent-checkbox"
                checked={checked}
                onChange={(e) => {
                  setChecked(e.target.checked);
                  if (e.target.checked) setError(null);
                }}
                aria-invalid={error ? 'true' : 'false'}
                aria-describedby={error ? errorId : undefined}
                className="mt-0.5 size-5 shrink-0 rounded border-slate-300 accent-red-600"
              />
              <span className="text-sm font-medium leading-snug text-slate-800 text-pretty">
                {t('consentCheckboxText')}
              </span>
            </label>
          </div>

          {error && (
            <div
              id={errorId}
              role="alert"
              className="rounded-[10px] border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 sm:text-sm"
            >
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onOpenFullTerms}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <FileText className="size-3.5 text-red-600" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('termsReadLink')}</span>
            </button>

            <button
              type="submit"
              data-testid="consent-accept-btn"
              disabled={submitting}
              className="min-h-11 rounded-[10px] bg-red-600 px-5 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? t('saving') : t('consentAcceptContinue')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
