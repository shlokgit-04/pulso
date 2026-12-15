# Pulso Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build, test, commit, and deploy **Pulso**, a high-accuracy Red & White optical PPG / rPPG heart rate & cardiovascular wellness web app with Clerk OAuth/OTP authentication, Supabase Postgres persistence, live charts, personalized suggestions, printable & downloadable Daily/Weekly/Monthly PDF/CSV reports, Terms & Conditions, and 6-language localization.

**Architecture:** Vite + React 19 + TypeScript SPA styled with Tailwind CSS v4 design tokens (`#FFFFFF` surfaces, `#DC2626` crimson accent, `Figtree` + `JetBrains Mono`). Authentication via `@clerk/react` (Google OAuth + Email OTP) verified cryptographically via Clerk JWKS inside a deployed Supabase Edge Function (`pulso-api`) backed by Postgres RLS tables (`user_profiles`, `measurements`). Optical signal processing runs 100% client-side with zero-phase Butterworth bandpass filtering, adaptive multi-channel SNR selection, POS facial rPPG, zero-padded FFT + parabolic peak interpolation, and beat-to-beat IBI HRV/respiration extraction.

**Tech Stack:** React 19, TypeScript, Vite 6, Tailwind CSS v4, `@clerk/react`, `lucide-react`, `jspdf`, Supabase Postgres + Edge Functions, Netlify, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-15-pulso-design.md`

## Global Constraints
- Red & White clinical palette (`#FFFFFF`, `#FEF2F2`, `#DC2626`, `#111827`) with WCAG AA 4.5:1 text contrast.
- Zero emojis in UI icons; use `lucide-react` 1.5px stroke icons consistently.
- Zero raw video frame data leaves the browser; all camera pixel extraction stays local in memory.
- Strict TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`, zero `any`).
- Every DSP metric, suggestion rule, and export function verified by Vitest + Playwright Chromium tests before deploy.

## Review Focus
1. Red-channel flash saturation (`r ~ 250`, clipped white) on Android phones -> adaptive R/G/B SNR channel fallback recovers green/blue pulse instead of returning `---`.
2. Uneven browser `requestAnimationFrame` / `requestVideoFrameCallback` jitter -> timestamped linear resampling to uniform `30 Hz` grid preserves true BPM & RMSSD.
3. Torch flashlight thermal safety & cross-tab lock -> 25s auto-cutoff + instant `"Too warm? Stop now"` stop + `BroadcastChannel` coordination + cleanup on unmount/tab hide.
4. Auth/onboarding guard -> signed-in users without accepted T&C or missing name/age/gender cannot bypass onboarding gate.
5. RTL layout for Arabic (`ar`) -> `<html dir="rtl" lang="ar">` updates cleanly without broken charts or inputs.

---

### Task 1: High-Accuracy PPG Signal Engine (`src/lib/ppg/`)
- **Files:** `src/lib/ppg/signalProcessor.ts`, `src/lib/ppg/signalProcessor.test.ts`, `src/lib/ppg/torchSafety.ts`, `src/lib/ppg/cameraController.ts`
- [ ] Write failing unit tests covering synthetic 60/76/128 BPM fingertip PPG, red-channel saturation fallback to green, jittered timestamps, facial 3-ROI POS rPPG at 81 BPM, HRV RMSSD/SDNN, respiratory rate modulation, perfusion index, and motion artifact rejection.
- [ ] Implement zero-phase Butterworth bandpass, Radix-2 FFT + parabolic interpolation, adaptive SNR channel selection, POS rPPG, parabolic systolic peak detection, and `PpgAnalyzer` class.
- [ ] Verify all DSP tests pass with `npm test`.

### Task 2: Suggestions, Period Aggregation, PDF/CSV Reports & i18n
- **Files:** `src/lib/health/insights.ts`, `src/lib/health/insights.test.ts`, `src/lib/reports/exportReports.ts`, `src/i18n/translations.ts`, `src/i18n/translations.test.ts`
- [ ] Write failing unit tests for age/gender suggestions, Daily/Weekly/Monthly period aggregation, CSV generation, and translation key completeness across all 6 languages (`en`, `hi`, `es`, `fr`, `de`, `ar`).
- [ ] Implement physiological suggestions engine, period report aggregator, vector `jspdf` report generator, CSV exporters, and complete 6-language translation dictionary + React `I18nProvider`.
- [ ] Verify all tests pass with `npm test`.

### Task 3: API Client, Clerk Auth, Onboarding & T&C
- **Files:** `src/lib/api/pulsoApi.ts`, `src/components/auth/AuthScreen.tsx`, `src/components/onboarding/OnboardingGate.tsx`, `src/components/legal/TermsModal.tsx`
- [ ] Inspect `@clerk/react` installed `.d.ts` exports to match exact Clerk v6 components (`Show`, `SignIn`, `UserButton`, `useAuth`, `useUser`).
- [ ] Implement authenticated `pulsoApi` calling `pulso-api` Edge Function with Clerk Bearer token, plus Clerk OAuth (Google) + Email OTP screen and mandatory Name/Age/Gender + T&C onboarding gate.

### Task 4: Live Monitor, Graphs, Reports View & Settings UI
- **Files:** `src/components/charts/PulseWaveformCanvas.tsx`, `src/components/charts/HeartRateTrendChart.tsx`, `src/components/charts/RgbChannelsChart.tsx`, `src/components/monitor/MonitorView.tsx`, `src/components/reports/ReportsView.tsx`, `src/components/settings/SettingsView.tsx`, `src/components/guide/HowItWorksView.tsx`, `src/App.tsx`, `src/main.tsx`
- [ ] Build Red & White clinical responsive layout with combined Camera + Flashlight launch, live BPM/HRV/RR/PI/Stress telemetry, live graphs, instant post-scan report card with Print & PDF/CSV download, Daily/Weekly/Monthly reporting dashboard, and Settings language switcher.
- [ ] Run `npm run typecheck`, `npm test`, and `npm run build`.

### Task 5: Playwright End-to-End Verification, GitHub Push & Netlify Deploy
- [ ] Write & run Playwright verification script injecting a controlled 72 BPM synthetic optical pulse video stream into `getUserMedia` in Chromium, confirming live waveform, BPM recovery (`72 ± 2 BPM`), zero console errors, responsive desktop/mobile layouts, and PDF/CSV/Print/language/T&C flows.
- [ ] Initialize Git repository, commit cleanly, create GitHub repo `shlokgit-04/pulso` via `gh`, deploy production build to Netlify (`https://pulso-monitor.netlify.app`), and verify the live HTTPS deployment in Playwright.
