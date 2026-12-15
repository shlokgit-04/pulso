import { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Flame,
  Flashlight,
  HeartPulse,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { MeasurementMode } from '../../types/pulso';

export function HowItWorksView() {
  const { t } = useI18n();
  const [guideMode, setGuideMode] = useState<MeasurementMode>('fingertip');
  const [activeStep, setActiveStep] = useState<number>(2); // 0..3
  const [autoPlay, setAutoPlay] = useState<boolean>(true);

  useEffect(() => {
    if (!autoPlay) return;
    const id = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % 4);
    }, 2600);
    return () => window.clearInterval(id);
  }, [autoPlay, guideMode]);

  const handleSelectStep = (idx: number) => {
    setAutoPlay(false);
    setActiveStep(idx);
  };

  const handleReplay = () => {
    setActiveStep(0);
    setAutoPlay(true);
  };

  const fingertipSteps = [
    { title: t('howToStep1Title'), body: t('howToStep1Body') },
    { title: t('howToStep2Title'), body: t('howToStep2Body') },
    { title: t('howToStep3Title'), body: t('howToStep3Body') },
    { title: t('howToStep4Title'), body: t('howToStep4Body') },
  ];

  const faceSteps = [
    { title: t('faceStep1Title'), body: t('faceStep1Body') },
    { title: t('faceStep2Title'), body: t('faceStep2Body') },
    { title: t('faceStep3Title'), body: t('faceStep3Body') },
    { title: t('faceStep4Title'), body: t('faceStep4Body') },
  ];

  const steps = guideMode === 'fingertip' ? fingertipSteps : faceSteps;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Interactive Step-by-Step Placement Guide with Hand & Phone Animation */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 text-balance">
              {t('howToUseHeading')}
            </h1>
            <p className="mt-1 text-sm text-slate-600 text-pretty">{t('guideSubtitle')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[10px] bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setGuideMode('fingertip');
                  setActiveStep(0);
                  setAutoPlay(true);
                }}
                className={`min-h-9 rounded-lg px-3 text-xs font-medium transition-colors ${
                  guideMode === 'fingertip'
                    ? 'bg-white text-red-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('modeFingertip')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuideMode('face');
                  setActiveStep(0);
                  setAutoPlay(true);
                }}
                className={`min-h-9 rounded-lg px-3 text-xs font-medium transition-colors ${
                  guideMode === 'face'
                    ? 'bg-white text-red-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t('modeFace')}
              </button>
            </div>

            <button
              type="button"
              onClick={handleReplay}
              className="flex min-h-9 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <RotateCcw className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('howToReplay')}</span>
            </button>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
          {/* Animated Hand & Smartphone Visual */}
          <div className="lg:col-span-6">
            <div className="relative overflow-hidden rounded-2xl border border-red-100 bg-red-50/35 p-4">
              {guideMode === 'fingertip' ? (
                <FingertipPlacementSvg step={activeStep} />
              ) : (
                <FacePlacementSvg step={activeStep} />
              )}

              <div className="mt-3 flex items-center justify-between border-t border-red-100 pt-2.5 text-xs text-slate-600">
                <span className="flex items-center gap-1.5 font-medium text-red-700">
                  {guideMode === 'fingertip' ? (
                    <Flashlight className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Camera className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  )}
                  <span>{steps[activeStep]?.title}</span>
                </span>
                <span className="font-mono-telemetry text-[11px] text-slate-500">
                  {activeStep + 1} / 4
                </span>
              </div>
            </div>
          </div>

          {/* Interactive 4 Steps */}
          <div className="space-y-3 lg:col-span-6">
            {steps.map((step, idx) => {
              const isActive = idx === activeStep;
              return (
                <button
                  key={step.title}
                  type="button"
                  onClick={() => handleSelectStep(idx)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    isActive
                      ? 'border-red-600 bg-red-50/70 shadow-xs'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-sm font-semibold ${
                        isActive ? 'text-red-800' : 'text-slate-900'
                      }`}
                    >
                      {step.title}
                    </span>
                    <span
                      className={`size-2.5 rounded-full ${
                        isActive ? 'bg-red-600' : 'bg-slate-200'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{step.body}</p>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Do vs Don't Guidance */}
      <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t('guideDoTitle')}</span>
          </h2>
          <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-700">
            <li className="flex items-start gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span>{t('guideDo1')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span>{t('guideDo2')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span>{t('guideDo3')}</span>
            </li>
          </ul>
        </div>

        <div className="rounded-2xl border border-red-200 bg-white p-5 shadow-sm">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-red-800">
            <XCircle className="size-4" strokeWidth={1.75} aria-hidden="true" />
            <span>{t('guideDontTitle')}</span>
          </h2>
          <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-700">
            <li className="flex items-start gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-red-600" />
              <span>{t('guideDont1')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-red-600" />
              <span>{t('guideDont2')}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-red-600" />
              <span>{t('guideDont3')}</span>
            </li>
          </ul>
        </div>
      </section>

      {/* Signal Pipeline & Thermal Safety */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <HeartPulse className="size-5 text-red-600" strokeWidth={1.5} aria-hidden="true" />
          <span>{t('guideTitle')}</span>
        </div>
        <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-600">
          <p>
            <strong className="text-slate-900">1. Real frame timestamps:</strong> Uneven browser frames are interpolated onto a uniform 30 Hz grid using <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">requestVideoFrameCallback</code>.
          </p>
          <p>
            <strong className="text-slate-900">2. Zero-phase Butterworth bandpass:</strong> Forward-backward biquad filtering isolates 0.67–3.5 Hz (40–210 BPM) without distorting systolic peak timing.
          </p>
          <p>
            <strong className="text-slate-900">3. Adaptive multi-channel + POS fusion:</strong> Automatically selects the cleanest RGB channel if flashlight brightness clips Red, and uses 3-region POS normalization in Face Camera mode to derive BPM, HRV (RMSSD & SDNN), Respiratory Rate, Perfusion Index, Stress Index, and Rhythm Regularity.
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
            <p>{t('authFeaturePrivacy')}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

function FingertipPlacementSvg({ step }: { step: number }) {
  const torchOn = step >= 1;
  const fingerCovering = step >= 2;
  const lockedBeat = step === 3;

  return (
    <svg
      viewBox="0 0 380 260"
      className="h-60 w-full select-none"
      role="img"
      aria-label="Animated phone back and hand showing how to place fingertip gently over rear camera lens and LED flashlight"
    >
      {/* Table / Rest Surface */}
      <rect x="18" y="228" width="344" height="10" rx="5" fill="#E5E7EB" />

      {/* Phone Rear Chassis */}
      <g transform="translate(96, 18)">
        <rect
          x="0"
          y="0"
          width="132"
          height="214"
          rx="22"
          fill="#FFFFFF"
          stroke="#CBD5E1"
          strokeWidth="2.5"
        />
        {/* Camera Bump Module */}
        <rect
          x="14"
          y="14"
          width="66"
          height="78"
          rx="14"
          fill="#F8FAFC"
          stroke="#E2E8F0"
          strokeWidth="1.5"
        />

        {/* Main Rear Camera Lens */}
        <circle cx="34" cy="36" r="14" fill="#1E293B" stroke="#94A3B8" strokeWidth="2" />
        <circle cx="34" cy="36" r="6" fill="#0F172A" />
        <circle cx="31" cy="33" r="2" fill="#94A3B8" opacity="0.6" />

        {/* Secondary Lens */}
        <circle cx="34" cy="72" r="11" fill="#334155" stroke="#94A3B8" strokeWidth="1.5" />

        {/* LED Flashlight */}
        <circle
          cx="62"
          cy="54"
          r="9"
          fill={torchOn ? '#FEF3C7' : '#E2E8F0'}
          stroke={torchOn ? '#DC2626' : '#CBD5E1'}
          strokeWidth="2"
        />

        {/* Animated Flashlight Illumination Halo */}
        <g
          style={{
            opacity: torchOn ? 1 : 0,
            transition: 'opacity 300ms ease-out',
          }}
        >
          <circle cx="62" cy="54" r="17" fill="rgba(220, 38, 38, 0.14)" />
          <circle cx="62" cy="54" r="24" fill="rgba(251, 191, 36, 0.14)" />
        </g>

        {/* Target Alignment Ring around Lens + Flash */}
        <rect
          x="17"
          y="19"
          width="58"
          height="49"
          rx="12"
          fill="none"
          stroke="#DC2626"
          strokeWidth="1.75"
          strokeDasharray="4 3"
          style={{
            opacity: fingerCovering ? 0.35 : 0.9,
            transition: 'opacity 250ms ease-out',
          }}
        />

        {/* Pulso Back Emblem */}
        <rect x="52" y="130" width="28" height="28" rx="8" fill="#FEF2F2" />
        <path
          d="M57 144 H61 L64 138 L67 150 L70 142 L72 144 H75"
          fill="none"
          stroke="#DC2626"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Labels pointing to Lens & Flash */}
        <g style={{ opacity: fingerCovering ? 0.4 : 1, transition: 'opacity 250ms ease-out' }}>
          <line x1="-10" y1="36" x2="18" y2="36" stroke="#475569" strokeWidth="1.2" />
          <text x="-14" y="39" textAnchor="end" fontSize="10" fontWeight="600" fill="#1E293B">
            Lens
          </text>
          <line x1="72" y1="54" x2="146" y2="54" stroke="#DC2626" strokeWidth="1.2" />
          <text x="150" y="57" textAnchor="start" fontSize="10" fontWeight="600" fill="#B91C1C">
            Flash LED
          </text>
        </g>

        {/* Live Waveform Preview Strip on Step 4 */}
        <g
          style={{
            opacity: lockedBeat ? 1 : 0,
            transform: lockedBeat ? 'translateY(0px)' : 'translateY(6px)',
            transition: 'transform 260ms ease-out, opacity 260ms ease-out',
          }}
        >
          <rect x="14" y="170" width="104" height="32" rx="8" fill="#FEF2F2" stroke="#FECACA" />
          <path
            d="M20 188 L32 188 L37 177 L42 195 L47 184 L52 188 L66 188 L71 177 L76 195 L81 184 L86 188 L112 188"
            fill="none"
            stroke="#DC2626"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      </g>

      {/* Illustrated Hand & Index Finger sliding smoothly onto Lens + Flash */}
      <g
        style={{
          transform: fingerCovering ? 'translate(136px, 50px)' : 'translate(228px, 118px)',
          transition: 'transform 650ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      >
        {/* Palm / Hand Silhouette */}
        <path
          d="M28 24 C10 24 2 36 2 52 C2 70 16 86 38 92 L116 112 C132 115 144 106 146 92 L152 64 C154 50 144 38 130 35 L68 25 Z"
          fill="#FDBA74"
          stroke="#C2410C"
          strokeWidth="1.8"
          opacity="0.94"
        />
        {/* Fingertip Pad Highlight */}
        <ellipse
          cx="23"
          cy="44"
          rx="15"
          ry="13"
          fill={torchOn && fingerCovering ? '#FCA5A5' : '#FED7AA'}
          stroke="#DC2626"
          strokeWidth={fingerCovering ? '1.6' : '0'}
        />
        {/* Fingernail contour */}
        <path
          d="M12 36 C16 32 24 32 28 36"
          fill="none"
          stroke="#9A3412"
          strokeWidth="1.2"
          opacity="0.55"
        />

        {/* Arterial Pulse Ring inside Fingertip when active */}
        {fingerCovering && (
          <circle
            cx="23"
            cy="44"
            r="16"
            fill="none"
            stroke="#DC2626"
            strokeWidth="2"
            className="pulso-beat-ring"
          />
        )}
      </g>

      {/* Live BPM Badge on Step 4 */}
      <g
        style={{
          opacity: lockedBeat ? 1 : 0,
          transition: 'opacity 250ms ease-out',
        }}
      >
        <rect x="262" y="18" width="96" height="44" rx="12" fill="#FFFFFF" stroke="#FECACA" strokeWidth="1.5" />
        <text x="310" y="36" textAnchor="middle" fontSize="10" fill="#64748B">
          Locked BPM
        </text>
        <text x="310" y="53" textAnchor="middle" fontSize="15" fontWeight="700" fill="#DC2626">
          72 BPM
        </text>
      </g>
    </svg>
  );
}

function FacePlacementSvg({ step }: { step: number }) {
  const aligned = step >= 2;
  const locked = step === 3;

  return (
    <svg
      viewBox="0 0 380 260"
      className="h-60 w-full select-none"
      role="img"
      aria-label="Animated front camera alignment showing forehead and cheek zones for facial rPPG"
    >
      {/* Ambient Light Source */}
      <g style={{ opacity: step >= 0 ? 1 : 0.4 }}>
        <circle cx="52" cy="46" r="16" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="1.8" />
        <line x1="74" y1="54" x2="112" y2="72" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="3 3" />
        <line x1="70" y1="68" x2="108" y2="92" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="3 3" />
        <text x="52" y="80" textAnchor="middle" fontSize="10" fontWeight="600" fill="#B45309">
          Steady Light
        </text>
      </g>

      {/* Upright Smartphone Screen */}
      <g transform="translate(126, 18)">
        <rect
          x="0"
          y="0"
          width="136"
          height="224"
          rx="22"
          fill="#FFFFFF"
          stroke="#CBD5E1"
          strokeWidth="2.5"
        />
        <rect x="10" y="18" width="116" height="188" rx="12" fill="#F8FAFC" stroke="#E2E8F0" />
        {/* Front Camera Dot */}
        <circle cx="68" cy="10" r="3" fill="#334155" />

        {/* Illustrated Face Inside Frame */}
        <g
          style={{
            transform: aligned ? 'translate(0px, 0px)' : 'translate(16px, 8px)',
            transition: 'transform 600ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        >
          {/* Shoulders */}
          <path d="M30 198 C34 166 102 166 106 198" fill="#E2E8F0" />
          {/* Head */}
          <ellipse cx="68" cy="112" rx="34" ry="44" fill="#FED7AA" stroke="#C2410C" strokeWidth="1.5" />
          {/* Eyes */}
          <circle cx="55" cy="108" r="2.5" fill="#1E293B" />
          <circle cx="81" cy="108" r="2.5" fill="#1E293B" />
          {/* Gentle Smile */}
          <path d="M58 132 Q68 139 78 132" fill="none" stroke="#9A3412" strokeWidth="1.5" strokeLinecap="round" />
        </g>

        {/* 3 Target rPPG ROIs (Forehead + Left/Right Cheek) */}
        <g
          style={{
            opacity: step >= 1 ? 1 : 0.25,
            transition: 'opacity 300ms ease-out',
          }}
        >
          <rect x="52" y="76" width="32" height="16" rx="4" fill="rgba(220,38,38,0.12)" stroke="#DC2626" strokeWidth="1.6" />
          <rect x="38" y="116" width="22" height="16" rx="4" fill="rgba(220,38,38,0.12)" stroke="#DC2626" strokeWidth="1.6" />
          <rect x="76" y="116" width="22" height="16" rx="4" fill="rgba(220,38,38,0.12)" stroke="#DC2626" strokeWidth="1.6" />
        </g>
      </g>

      {/* Status Pill */}
      <g
        style={{
          opacity: locked ? 1 : 0,
          transition: 'opacity 250ms ease-out',
        }}
      >
        <rect x="274" y="28" width="92" height="44" rx="12" fill="#FFFFFF" stroke="#FECACA" strokeWidth="1.5" />
        <text x="320" y="45" textAnchor="middle" fontSize="10" fill="#64748B">
          3-ROI POS
        </text>
        <text x="320" y="61" textAnchor="middle" fontSize="14" fontWeight="700" fill="#DC2626">
          81 BPM
        </text>
      </g>
    </svg>
  );
}
