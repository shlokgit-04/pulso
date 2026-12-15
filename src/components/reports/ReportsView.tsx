import { useMemo, useState } from 'react';
import {
  Activity,
  Calendar,
  Download,
  FileText,
  Printer,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import type { TranslationDict } from '../../i18n/translations';
import { aggregatePeriodReport } from '../../lib/health/insights';
import {
  buildPeriodCsv,
  downloadPeriodPdf,
  downloadSessionPdf,
  triggerTextDownload,
} from '../../lib/reports/exportReports';
import type { MeasurementRecord, ReportPeriod, UserProfile } from '../../types/pulso';
import { HeartRateTrendChart } from '../charts/HeartRateTrendChart';

interface ReportsViewProps {
  profile: UserProfile;
  measurements: MeasurementRecord[];
  loading: boolean;
  onDeleteMeasurement: (id: string) => Promise<void>;
  onClearAll: () => Promise<void>;
  onGoToMonitor: () => void;
}

export function ReportsView({
  profile,
  measurements,
  loading,
  onDeleteMeasurement,
  onClearAll,
  onGoToMonitor,
}: ReportsViewProps) {
  const { t } = useI18n();
  const [period, setPeriod] = useState<ReportPeriod>('weekly');
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const summary = useMemo(
    () => aggregatePeriodReport(measurements, period, profile),
    [measurements, period, profile],
  );

  const trendPoints = useMemo(
    () =>
      [...summary.measurements].reverse().map((m) => ({
        label: new Date(m.measured_at).toLocaleDateString(undefined, {
          month: 'short',
          day: 'numeric',
        }),
        bpm: m.bpm,
        meta: new Date(m.measured_at).toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
        }),
      })),
    [summary.measurements],
  );

  const handleConfirmClear = async () => {
    setClearing(true);
    try {
      await onClearAll();
      setConfirmClearOpen(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Period Switcher */}
      <section className="print-surface rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 text-balance">
              {t('reportsTitle')}
            </h1>
            <p className="mt-1 text-sm text-slate-600 text-pretty">{t('reportsSubtitle')}</p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={summary.sessionCount === 0}
              onClick={() => window.print()}
              className="flex min-h-10 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Printer className="size-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('printReport')}</span>
            </button>
            <button
              type="button"
              disabled={summary.sessionCount === 0}
              onClick={() => void downloadPeriodPdf(summary, profile)}
              className="flex min-h-10 items-center gap-1.5 rounded-[10px] bg-red-600 px-3.5 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileText className="size-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('downloadPeriodPdf')}</span>
            </button>
            <button
              type="button"
              disabled={summary.sessionCount === 0}
              onClick={() =>
                triggerTextDownload(
                  `pulso-${period}-report-${new Date().toISOString().slice(0, 10)}.csv`,
                  buildPeriodCsv(summary),
                  'text/csv;charset=utf-8',
                )
              }
              className="flex min-h-10 items-center gap-1.5 rounded-[10px] border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Download className="size-4" strokeWidth={1.5} aria-hidden="true" />
              <span>{t('downloadPeriodCsv')}</span>
            </button>
          </div>
        </div>

        {/* Daily / Weekly / Monthly Tabs */}
        <div className="no-print mt-5 inline-flex rounded-[10px] bg-slate-100 p-1">
          {(['daily', 'weekly', 'monthly'] as ReportPeriod[]).map((p) => {
            const label =
              p === 'daily'
                ? t('periodDaily')
                : p === 'weekly'
                  ? t('periodWeekly')
                  : t('periodMonthly');
            return (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`min-h-9 rounded-lg px-3.5 text-xs font-medium transition-colors ${
                  period === p
                    ? 'bg-white text-red-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Summary Stats */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <SummaryCard
            label={t('avgBpm')}
            value={summary.avgBpm !== null ? `${summary.avgBpm} ${t('unitBpm')}` : '---'}
            accent
          />
          <SummaryCard
            label={t('minMaxBpm')}
            value={
              summary.minBpm !== null && summary.maxBpm !== null
                ? `${summary.minBpm} / ${summary.maxBpm}`
                : '---'
            }
          />
          <SummaryCard
            label={t('avgHrv')}
            value={summary.avgRmssd !== null ? `${summary.avgRmssd} ${t('unitMs')}` : '---'}
          />
          <SummaryCard
            label={t('avgResp')}
            value={
              summary.avgRespiratoryRate !== null
                ? `${summary.avgRespiratoryRate} ${t('unitBrpm')}`
                : '---'
            }
          />
          <SummaryCard label={t('sessionsCount')} value={String(summary.sessionCount)} />
        </div>
      </section>

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading...
        </div>
      ) : summary.sessionCount === 0 ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <Calendar className="size-6" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">{t('noSessionsTitle')}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{t('noSessionsBody')}</p>
          <button
            type="button"
            onClick={onGoToMonitor}
            className="mt-5 inline-flex min-h-11 items-center rounded-[10px] bg-red-600 px-5 text-sm font-medium text-white transition-colors hover:bg-red-700"
          >
            {t('goToMonitor')}
          </button>
        </section>
      ) : (
        <>
          {/* Trend Graph + Suggestions */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="print-surface rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7">
              <h2 className="mb-3 text-sm font-semibold text-slate-900">{t('panelHrTrend')}</h2>
              <HeartRateTrendChart
                points={trendPoints}
                emptyText={t('noSessionsTitle')}
                unitLabel={t('unitBpm')}
                height={210}
              />
            </section>

            <section className="print-surface rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5">
              <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Activity className="size-4 text-red-600" strokeWidth={1.5} aria-hidden="true" />
                <span>{t('personalizedSuggestions')}</span>
              </h2>
              <div className="space-y-2.5">
                {summary.suggestions.map((s) => (
                  <div
                    key={s.id}
                    className={`rounded-xl border p-3.5 ${
                      s.severity === 'caution'
                        ? 'border-red-200 bg-red-50/70'
                        : s.severity === 'attention'
                          ? 'border-amber-200 bg-amber-50/70'
                          : 'border-slate-200 bg-slate-50/70'
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900">
                      {t(s.titleKey as keyof TranslationDict, s.params)}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {t(s.bodyKey as keyof TranslationDict, s.params)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Recorded Sessions Table */}
          <section className="print-surface rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {t('sessionHistoryTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                className="no-print flex min-h-9 items-center gap-1.5 rounded-[10px] border border-red-200 bg-red-50/60 px-3 text-xs font-medium text-red-700 transition-colors hover:bg-red-100"
              >
                <Trash2 className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>{t('clearHistory')}</span>
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Mode</th>
                    <th className="py-2.5 pr-4 font-medium">{t('metricHeartRate')}</th>
                    <th className="py-2.5 pr-4 font-medium">{t('metricHrvRmssd')}</th>
                    <th className="py-2.5 pr-4 font-medium">{t('metricRespRate')}</th>
                    <th className="py-2.5 pr-4 font-medium">{t('metricStress')}</th>
                    <th className="py-2.5 pr-4 font-medium">{t('metricSignalQuality')}</th>
                    <th className="no-print py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.measurements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/80">
                      <td className="py-3 pr-4 font-mono-telemetry text-slate-700">
                        {new Date(m.measured_at).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 capitalize text-slate-600">{m.mode}</td>
                      <td className="py-3 pr-4 font-mono-telemetry font-semibold text-red-700">
                        {m.bpm} {t('unitBpm')}
                      </td>
                      <td className="py-3 pr-4 font-mono-telemetry text-slate-700">
                        {m.hrv_rmssd !== null ? `${m.hrv_rmssd} ${t('unitMs')}` : '---'}
                      </td>
                      <td className="py-3 pr-4 font-mono-telemetry text-slate-700">
                        {m.respiratory_rate !== null
                          ? `${m.respiratory_rate} ${t('unitBrpm')}`
                          : '---'}
                      </td>
                      <td className="py-3 pr-4 font-mono-telemetry text-slate-700">
                        {m.stress_index !== null ? `${m.stress_index}/100` : '---'}
                      </td>
                      <td className="py-3 pr-4 font-mono-telemetry text-slate-700">
                        {m.signal_quality}%
                      </td>
                      <td className="no-print py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void downloadSessionPdf(m, profile)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            PDF
                          </button>
                          <button
                            type="button"
                            aria-label={`${t('deleteScan')} ${m.id}`}
                            onClick={() => void onDeleteMeasurement(m.id)}
                            className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                          >
                            {t('deleteScan')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Clear History AlertDialog */}
      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-[40] flex items-center justify-center bg-slate-900/50 p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="clear-dialog-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-lg">
            <h2 id="clear-dialog-title" className="text-base font-semibold text-slate-900">
              {t('confirmClearTitle')}
            </h2>
            <p className="mt-2 text-sm text-slate-600">{t('confirmClearBody')}</p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="min-h-10 rounded-[10px] border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {t('cancel')}
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleConfirmClear()}
                className="min-h-10 rounded-[10px] bg-red-600 px-4 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
              >
                {t('confirmDelete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3.5 ${
        accent ? 'border-red-200 bg-red-50/50' : 'border-slate-200 bg-slate-50/50'
      }`}
    >
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p
        className={`mt-1.5 font-mono-telemetry text-xl font-semibold ${
          accent ? 'text-red-700' : 'text-slate-900'
        }`}
      >
        {value}
      </p>
    </div>
  );
}
