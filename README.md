# Pulso — Optical Cardiovascular & Vital Telemetry

Pulso is an HTTPS web application for optical photoplethysmography (PPG) heart rate and cardiovascular wellness tracking built with React, TypeScript, Tailwind CSS, Clerk, and Supabase.

## Key Features
- **Fingertip + Flashlight PPG Mode:** Turns on the rear camera and device LED flashlight together (with single-shot/manual exposure & white-balance locking when supported), 25-second thermal auto-cutoff, "Too warm? Stop now" emergency stop, and adaptive multi-channel RGB SNR fallback (automatically switches to Green/Blue if the flashlight saturates the Red sensor).
- **Face Camera (rPPG) Mode:** Front camera 3-ROI (forehead + left/right cheeks) Plane-Orthogonal-to-Skin (POS) normalization with multi-region agreement fusion.
- **High-Accuracy DSP Pipeline:** Frame timestamp resampling (`requestVideoFrameCallback` to 30 Hz), zero-phase 2nd-order Butterworth bandpass (`0.67–3.5 Hz`), 1024-point Hann-windowed FFT with parabolic interpolation and harmonic disambiguation, plus parabolic systolic peak detection for HRV (`RMSSD`, `SDNN`), Respiratory Rate (`0.12–0.45 Hz`), Perfusion Index (`AC/DC %`), Stress Index, and Rhythm Regularity.
- **Live Graphs & Reports:** Real-time 8s pulse waveform oscilloscope, live heart rate trend chart, raw RGB monitors, personalized age/gender physiological guidance, print stylesheet, vector PDF export, and CSV diagnostics.
- **Daily, Weekly & Monthly Reporting:** Aggregated summary cards, longitudinal trend graphs, and downloadable PDF/CSV reports.
- **Auth, Profile & Compliance:** Clerk authentication (Google OAuth + passwordless Email OTP), biometric onboarding (Name, Age, Gender), timestamped Terms & Conditions / Medical Disclaimer acceptance, and 6-language UI (`en`, `hi`, `es`, `fr`, `de`, `ar` with RTL).

## Local Development
```bash
cp .env.example .env.local
# Populate VITE_CLERK_PUBLISHABLE_KEY, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY
npm install
npm run dev
```

## Verification
```bash
npm run typecheck
npm test
npm run build
```
