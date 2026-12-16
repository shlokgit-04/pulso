import type { jsPDF } from 'jspdf';
import type {
  BpmSeriesPoint,
  DiagnosticEventRecord,
  MeasurementRecord,
  PeriodSummary,
  UserProfile,
} from '../../types/pulso';
import { formatTranslation, translations, type TranslationDict } from '../../i18n/translations';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildSessionSummaryCsv(measurement: MeasurementRecord): string {
  const headers = [
    'timestamp_iso',
    'mode',
    'bpm',
    'hrv_rmssd_ms',
    'hrv_sdnn_ms',
    'respiratory_rate_brpm',
    'perfusion_index_pct',
    'stress_index',
    'signal_quality_pct',
    'rhythm_regularity_pct',
    'duration_s',
    'detected_pulses',
    'torch_used',
    'avg_fps',
    'dominant_channel',
  ];
  const row = [
    measurement.measured_at,
    measurement.mode,
    measurement.bpm,
    measurement.hrv_rmssd,
    measurement.hrv_sdnn,
    measurement.respiratory_rate,
    measurement.perfusion_index,
    measurement.stress_index,
    measurement.signal_quality,
    measurement.rhythm_regularity,
    measurement.duration_seconds,
    measurement.detected_pulses,
    measurement.torch_used,
    measurement.avg_fps,
    measurement.dominant_channel,
  ];
  const lines = [headers.join(','), row.map(escapeCsvCell).join(',')];

  if (measurement.bpm_series.length > 0) {
    lines.push('');
    lines.push('elapsed_s,live_bpm,signal_quality_pct');
    for (const pt of measurement.bpm_series) {
      lines.push([pt.t, pt.bpm, pt.sqi].map(escapeCsvCell).join(','));
    }
  }
  return lines.join('\n');
}

export function buildDiagnosticsCsv(events: DiagnosticEventRecord[]): string {
  const headers = ['kind', 'media_time_s', 'detail_json'];
  const rows = events.map((ev) =>
    [ev.kind, ev.media_time_s, JSON.stringify(ev.detail)].map(escapeCsvCell).join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}

export function buildPeriodCsv(summary: PeriodSummary): string {
  const headers = [
    'id',
    'measured_at',
    'mode',
    'bpm',
    'hrv_rmssd_ms',
    'hrv_sdnn_ms',
    'respiratory_rate_brpm',
    'perfusion_index_pct',
    'stress_index',
    'signal_quality_pct',
    'rhythm_regularity_pct',
    'duration_s',
    'detected_pulses',
  ];
  const rows = summary.measurements.map((m) =>
    [
      m.id,
      m.measured_at,
      m.mode,
      m.bpm,
      m.hrv_rmssd,
      m.hrv_sdnn,
      m.respiratory_rate,
      m.perfusion_index,
      m.stress_index,
      m.signal_quality,
      m.rhythm_regularity,
      m.duration_seconds,
      m.detected_pulses,
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}

function pdfSafeText(text: string): string {
  // Built-in jsPDF Helvetica handles Latin-1; fall back safely if non-Latin characters exist
  return text.replace(/[^\x20-\xFF]/g, '?');
}

function getPdfDict(profile: UserProfile): TranslationDict {
  // Helvetica supports Latin scripts cleanly (en, es, fr, de); use English fallback for hi/ar in vector PDF
  if (profile.preferred_language === 'es' || profile.preferred_language === 'fr' || profile.preferred_language === 'de') {
    return translations[profile.preferred_language];
  }
  return translations.en;
}

function drawPdfHeader(doc: jsPDF, title: string, subtitle: string, profile: UserProfile): number {
  doc.setFillColor(220, 38, 38);
  doc.rect(0, 0, 210, 26, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('PULSO', 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(pdfSafeText(subtitle), 14, 20);

  doc.setFontSize(9);
  doc.text(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', 196, 13, {
    align: 'right',
  });

  doc.setTextColor(17, 24, 39);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(pdfSafeText(title), 14, 38);

  doc.setDrawColor(229, 231, 235);
  doc.setFillColor(254, 242, 242);
  doc.roundedRect(14, 43, 182, 16, 2, 2, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(55, 65, 81);
  doc.text(
    pdfSafeText(
      `Patient / User: ${profile.full_name ?? 'User'}   |   Age: ${profile.age ?? '--'} yrs   |   Gender: ${profile.gender ?? '--'}`,
    ),
    19,
    53,
  );
  return 67;
}

function drawPdfHeartRateChart(
  doc: jsPDF,
  points: Array<{ label: string; bpm: number }>,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  doc.setDrawColor(229, 231, 235);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x, y, w, h, 2, 2, 'FD');

  if (points.length < 2) {
    doc.setFontSize(9);
    doc.setTextColor(107, 114, 128);
    doc.text('Not enough data points for trend plot.', x + 6, y + h / 2);
    return;
  }

  const bpms = points.map((p) => p.bpm);
  const minVal = Math.max(35, Math.floor(Math.min(...bpms) - 8));
  const maxVal = Math.min(220, Math.ceil(Math.max(...bpms) + 8));
  const span = Math.max(10, maxVal - minVal);

  const padL = 14;
  const padR = 6;
  const padT = 8;
  const padB = 10;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  doc.setDrawColor(243, 244, 246);
  doc.setFontSize(7.5);
  doc.setTextColor(107, 114, 128);
  for (let i = 0; i <= 2; i++) {
    const gy = y + padT + (plotH * i) / 2;
    const val = Math.round(maxVal - (span * i) / 2);
    doc.line(x + padL, gy, x + padL + plotW, gy);
    doc.text(String(val), x + 3, gy + 2.5);
  }

  doc.setDrawColor(220, 38, 38);
  doc.setLineWidth(0.75);
  const coords = points.map((pt, idx) => ({
    px: x + padL + (idx / Math.max(1, points.length - 1)) * plotW,
    py: y + padT + (1 - (pt.bpm - minVal) / span) * plotH,
  }));

  for (let i = 1; i < coords.length; i++) {
    doc.line(coords[i - 1]!.px, coords[i - 1]!.py, coords[i]!.px, coords[i]!.py);
  }

  doc.setFillColor(220, 38, 38);
  for (const c of coords) {
    doc.circle(c.px, c.py, 0.9, 'F');
  }
  doc.setLineWidth(0.2);
}

function drawPdfFooter(doc: jsPDF): void {
  doc.setDrawColor(229, 231, 235);
  doc.line(14, 276, 196, 276);
  doc.setFontSize(7.8);
  doc.setTextColor(107, 114, 128);
  doc.text(
    'Pulso Wellness Disclaimer: Experimental optical PPG wellness report, not a certified medical diagnosis. Consult a physician for clinical symptoms.',
    14,
    282,
    { maxWidth: 182 },
  );
}

export async function downloadSessionPdf(measurement: MeasurementRecord, profile: UserProfile): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dict = getPdfDict(profile);

  let y = drawPdfHeader(
    doc,
    dict.panelResultsTitle,
    `${dict.appTagline} • ${measurement.mode.toUpperCase()}`,
    profile,
  );

  // Key metrics grid
  const boxes = [
    { label: 'Heart Rate', value: `${measurement.bpm} BPM` },
    { label: 'HRV (RMSSD)', value: measurement.hrv_rmssd !== null ? `${measurement.hrv_rmssd} ms` : '—' },
    { label: 'Resp. Rate', value: measurement.respiratory_rate !== null ? `${measurement.respiratory_rate} br/m` : '—' },
    { label: 'Perfusion Index', value: measurement.perfusion_index !== null ? `${measurement.perfusion_index}%` : '—' },
    { label: 'Stress Index', value: measurement.stress_index !== null ? `${measurement.stress_index}/100` : '—' },
    { label: 'Signal Quality', value: `${measurement.signal_quality}%` },
  ];

  const boxW = 58;
  const boxH = 18;
  boxes.forEach((box, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const bx = 14 + col * (boxW + 4);
    const by = y + row * (boxH + 4);
    doc.setDrawColor(229, 231, 235);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(bx, by, boxW, boxH, 2, 2, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(box.label, bx + 4, by + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(idx === 0 ? 220 : 17, idx === 0 ? 38 : 24, idx === 0 ? 38 : 39);
    doc.text(box.value, bx + 4, by + 13.5);
    doc.setFont('helvetica', 'normal');
  });

  y += 48;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 39);
  doc.text('Live Heart Rate Graph (BPM during scan)', 14, y);
  y += 4;

  const chartPoints = measurement.bpm_series.map((p: BpmSeriesPoint) => ({
    label: `${p.t}s`,
    bpm: p.bpm,
  }));
  drawPdfHeartRateChart(doc, chartPoints, 14, y, 182, 46);
  y += 54;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 39);
  doc.text(pdfSafeText(dict.personalizedSuggestions), 14, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  for (const s of measurement.suggestions) {
    if (y > 256) break;
    const title = formatTranslation(dict, s.titleKey as keyof TranslationDict, s.params);
    const body = formatTranslation(dict, s.bodyKey as keyof TranslationDict, s.params);
    doc.setFillColor(254, 242, 242);
    doc.roundedRect(14, y - 3, 182, 18, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(185, 28, 28);
    doc.text(pdfSafeText(`• ${title}`), 17, y + 2);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(pdfSafeText(body), 17, y + 7.5, { maxWidth: 175 });
    y += 21;
  }

  drawPdfFooter(doc);
  const stamp = measurement.measured_at.slice(0, 10);
  doc.save(`pulso-scan-report-${stamp}.pdf`);
}

export async function downloadPeriodPdf(summary: PeriodSummary, profile: UserProfile): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const dict = getPdfDict(profile);

  const periodTitles: Record<PeriodSummary['period'], string> = {
    daily: 'Daily Cardiovascular Wellness Report',
    weekly: 'Weekly Cardiovascular Wellness Report',
    monthly: 'Monthly Cardiovascular Wellness Report',
  };

  let y = drawPdfHeader(
    doc,
    periodTitles[summary.period],
    `${summary.startIso.slice(0, 10)} to ${summary.endIso.slice(0, 10)} (${summary.sessionCount} sessions)`,
    profile,
  );

  const stats = [
    { label: 'Average BPM', value: summary.avgBpm !== null ? `${summary.avgBpm} BPM` : '—' },
    {
      label: 'Min / Max BPM',
      value: summary.minBpm !== null && summary.maxBpm !== null ? `${summary.minBpm} / ${summary.maxBpm}` : '—',
    },
    { label: 'Avg HRV (RMSSD)', value: summary.avgRmssd !== null ? `${summary.avgRmssd} ms` : '—' },
    { label: 'Avg Resp. Rate', value: summary.avgRespiratoryRate !== null ? `${summary.avgRespiratoryRate} br/m` : '—' },
    { label: 'Avg Stress Index', value: summary.avgStressIndex !== null ? `${summary.avgStressIndex}/100` : '—' },
    { label: 'Total Scans', value: String(summary.sessionCount) },
  ];

  const boxW = 58;
  const boxH = 18;
  stats.forEach((box, idx) => {
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const bx = 14 + col * (boxW + 4);
    const by = y + row * (boxH + 4);
    doc.setDrawColor(229, 231, 235);
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(bx, by, boxW, boxH, 2, 2, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(107, 114, 128);
    doc.text(box.label, bx + 4, by + 6);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(idx === 0 ? 220 : 17, idx === 0 ? 38 : 24, idx === 0 ? 38 : 39);
    doc.text(box.value, bx + 4, by + 13.5);
    doc.setFont('helvetica', 'normal');
  });

  y += 48;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 39);
  doc.text('Heart Rate Trend Over Period', 14, y);
  y += 4;

  const chronological = [...summary.measurements].reverse().map((m) => ({
    label: m.measured_at.slice(5, 16),
    bpm: m.bpm,
  }));
  drawPdfHeartRateChart(doc, chronological, 14, y, 182, 42);
  y += 50;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(17, 24, 39);
  doc.text(pdfSafeText(dict.personalizedSuggestions), 14, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  for (const s of summary.suggestions.slice(0, 3)) {
    const title = formatTranslation(dict, s.titleKey as keyof TranslationDict, s.params);
    const body = formatTranslation(dict, s.bodyKey as keyof TranslationDict, s.params);
    doc.setFillColor(254, 242, 242);
    doc.roundedRect(14, y - 3, 182, 16, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(185, 28, 28);
    doc.text(pdfSafeText(`• ${title}`), 17, y + 1.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(55, 65, 81);
    doc.text(pdfSafeText(body), 17, y + 6.5, { maxWidth: 175 });
    y += 19;
  }

  y += 4;
  if (y < 245 && summary.measurements.length > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(17, 24, 39);
    doc.text('Recent Measurements', 14, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    for (const m of summary.measurements.slice(0, 8)) {
      if (y > 270) break;
      const dt = m.measured_at.slice(0, 16).replace('T', ' ');
      doc.text(
        `${dt}  |  ${m.mode.padEnd(9)}  |  ${m.bpm} BPM  |  HRV ${m.hrv_rmssd ?? '—'} ms  |  SQI ${m.signal_quality}%`,
        14,
        y,
      );
      y += 5.5;
    }
  }

  drawPdfFooter(doc);
  doc.save(`pulso-${summary.period}-report-${new Date().toISOString().slice(0, 10)}.pdf`);
}
