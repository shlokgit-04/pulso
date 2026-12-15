# Pulso — Optical Cardiovascular & Vital Monitor Design Specification

## Product & Direction
- **Product:** Pulso is an HTTPS browser-based optical photoplethysmography (PPG / rPPG) vital monitor and personal wellness reporting suite.
- **Character:** Clinical, exact, calm.
- **Palette (Red & White):** Crisp white clinical surfaces (`#FFFFFF`, `#FFFBFB`, `#F9FAFB`), subtle borders (`#E5E7EB`, `#FECACA`), deep ink typography (`#111827`, `#4B5563`), and decisive crimson accent (`#DC2626` / `#B91C1C`) with WCAG AA+ contrast (`>= 4.5:1`).
- **Typography:** `Figtree` (400–600) for UI + `JetBrains Mono` (`tabular-nums`) for live vitals and timestamps.

## Core Capabilities
1. **High-Accuracy PPG / rPPG Engine (`src/lib/ppg/`):**
   - **Fingertip Mode:** Rear camera + torch flashlight toggled together or independently, with single-shot/manual exposure & white balance locking when supported, 25s thermal cutoff + "Too warm? Stop now" stop, cross-tab safety coordination, and adaptive best-SNR RGB channel selection (prevents red-channel flash saturation failure).
   - **Face Camera Mode:** Front camera 3-ROI (forehead, left cheek, right cheek) Plane-Orthogonal-to-Skin (POS) projection with multi-region agreement fusion.
   - **Signal Processing:** Frame timestamp interpolation (`requestVideoFrameCallback`) to uniform 30 Hz, zero-phase 2nd-order Butterworth bandpass (`0.67–3.5 Hz`), zero-padded 1024-pt FFT with parabolic interpolation, parabolic systolic peak detection + IQR/median artifact rejection, progressive live BPM readout (preliminary at 4–5s -> locked at >=12s), plus HRV (`RMSSD`, `SDNN`), Respiratory Rate (`0.12–0.45 Hz` modulation), Perfusion Index (`AC/DC %`), Rhythm Regularity (`%`), and Stress Index (`0–100`).
2. **Real Auth, Profile Onboarding & Terms:**
   - **Clerk (`@clerk/react`)** providing Google OAuth ("Continue with Google") and passwordless Email OTP.
   - **Onboarding & T&C Gate:** Collects Full Name, Age, Gender, Preferred Language, and timestamped Terms & Conditions / Medical Disclaimer acceptance persisted in **Supabase Postgres** via **Clerk-JWKS-verified Edge Function (`pulso-api`)**.
3. **Live Telemetry, Reports & Localization:**
   - Live 8s PPG Waveform canvas, Live Beat-to-Beat Heart Rate Trend graph, and Live Raw RGB monitors.
   - Personalized physiological suggestions based on measured metrics + user age/gender.
   - Printable `@media print` clinical sheet, Vector PDF export (`jspdf`) and CSV export for single sessions AND **Daily / Weekly / Monthly** reports.
   - Full 6-language i18n (`en`, `hi`, `es`, `fr`, `de`, `ar` with RTL support) switchable in Settings.
