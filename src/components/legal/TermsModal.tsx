import { useEffect, useRef } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

interface TermsModalProps {
  open: boolean;
  onClose: () => void;
  onAccept?: () => void;
}

export function TermsModal({ open, onClose, onAccept }: TermsModalProps) {
  const { t } = useI18n();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[40] flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600">
              <ShieldAlert className="size-5" strokeWidth={1.5} aria-hidden="true" />
            </div>
            <div>
              <h2 id="terms-modal-title" className="text-lg font-semibold text-slate-900 text-balance">
                {t('termsTitle')}
              </h2>
              <p className="text-xs text-slate-500">{t('termsVersionLabel')}</p>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={t('termsClose')}
            className="flex size-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="size-4" strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 max-h-[55dvh] space-y-3 overflow-y-auto pr-1 text-sm leading-relaxed text-slate-600 text-pretty">
          <p className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 font-medium text-red-900">
            {t('termsBody1')}
          </p>
          <p>{t('termsBody2')}</p>
          <p>{t('termsBody3')}</p>
          <p>{t('termsBody4')}</p>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 rounded-[10px] border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            {t('termsClose')}
          </button>
          {onAccept && (
            <button
              type="button"
              onClick={() => {
                onAccept();
                onClose();
              }}
              className="min-h-11 rounded-[10px] bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700"
            >
              {t('termsAcceptButton')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
