import { Activity, Camera, Flame, HeartPulse, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';

export function HowItWorksView() {
  const { t } = useI18n();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">{t('guideTitle')}</h1>
        <p className="mt-1 text-sm text-slate-600">{t('guideSubtitle')}</p>

        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-red-200 bg-red-50/40 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-800">
              <Camera className="size-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('modeFingertip')}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              Turn on the rear camera and LED flashlight together, then gently rest your fingertip across both lenses without pressing hard. Pulso locks exposure/white balance where supported and evaluates Red, Green, and Blue channels independently—automatically falling back to Green/Blue if the flashlight saturates the Red sensor.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Activity className="size-4 text-red-600" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('modeFace')}</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              Uses the front camera and steady ambient lighting across three facial skin guides (forehead and both cheeks). Pulso applies Plane-Orthogonal-to-Skin (POS) normalization to suppress shared lighting shifts and fuses regions that agree on cardiac frequency.
            </p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <HeartPulse className="size-5 text-red-600" strokeWidth={1.5} aria-hidden="true" />
          <span>Accuracy & Extracted Vitals</span>
        </div>
        <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600">
          <p>
            <strong className="text-slate-900">1. Real frame timestamps:</strong> Uneven browser frames are interpolated onto a uniform 30 Hz analysis grid using <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">requestVideoFrameCallback</code>.
          </p>
          <p>
            <strong className="text-slate-900">2. Zero-phase Butterworth bandpass:</strong> Forward-backward biquad filtering isolates 0.67–3.5 Hz (40–210 BPM) without distorting systolic peak timing.
          </p>
          <p>
            <strong className="text-slate-900">3. Dual-domain estimation:</strong> Combines 1024-point parabolic FFT spectral peaks (with harmonic disambiguation) and refractory inter-beat intervals to extract Heart Rate, HRV (RMSSD & SDNN), Respiratory Rate (0.12–0.45 Hz baseline modulation), Perfusion Index, Stress Index, and Rhythm Regularity.
          </p>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs text-amber-950">
            <Flame className="mt-0.5 size-4 shrink-0 text-amber-700" strokeWidth={1.5} aria-hidden="true" />
            <p>
              <strong>Flashlight thermal guard:</strong> Torch-assisted runs automatically stop at 25 seconds. Tap <em>{t('tooWarmStop')}</em> anytime if your phone warms up.
            </p>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-red-600" strokeWidth={1.5} aria-hidden="true" />
            <p>
              <strong>Local pixel privacy:</strong> Video pixels are sampled in volatile canvas memory and discarded every frame. No video or photos ever leave your browser.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
