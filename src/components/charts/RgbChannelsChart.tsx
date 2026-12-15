interface RgbSamplePoint {
  r: number;
  g: number;
  b: number;
  t: number;
}

interface RgbChannelsChartProps {
  history: RgbSamplePoint[];
  dominantChannel: 'red' | 'green' | 'blue' | 'pos-face' | null;
}

function buildMiniPath(values: number[], width: number, height: number): string {
  if (values.length < 2) return '';
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(2, max - min);
  return values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * width;
      const y = height - 4 - ((v - min) / span) * (height - 8);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export function RgbChannelsChart({ history, dominantChannel }: RgbChannelsChartProps) {
  const latest = history[history.length - 1];
  const channels = [
    {
      key: 'red' as const,
      label: 'Red',
      stroke: '#DC2626',
      dotBg: 'bg-red-600',
      value: latest ? latest.r.toFixed(1) : '---',
      path: buildMiniPath(
        history.map((h) => h.r),
        260,
        36,
      ),
    },
    {
      key: 'green' as const,
      label: 'Green',
      stroke: '#15803D',
      dotBg: 'bg-emerald-700',
      value: latest ? latest.g.toFixed(1) : '---',
      path: buildMiniPath(
        history.map((h) => h.g),
        260,
        36,
      ),
    },
    {
      key: 'blue' as const,
      label: 'Blue',
      stroke: '#1D4ED8',
      dotBg: 'bg-blue-700',
      value: latest ? latest.b.toFixed(1) : '---',
      path: buildMiniPath(
        history.map((h) => h.b),
        260,
        36,
      ),
    },
  ];

  return (
    <div className="space-y-2">
      {channels.map((ch) => {
        const isActive = dominantChannel === ch.key;
        return (
          <div
            key={ch.key}
            className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${
              isActive ? 'border-red-300 bg-red-50/40' : 'border-slate-200 bg-white'
            }`}
          >
            <div className="w-20 shrink-0">
              <div className="flex items-center gap-1.5">
                <span className={`size-2 rounded-full ${ch.dotBg}`} aria-hidden="true" />
                <span className="text-xs font-medium text-slate-700">{ch.label}</span>
              </div>
              <div className="mt-0.5 font-mono-telemetry text-xs text-slate-500">
                {ch.value}
              </div>
            </div>

            <div className="flex-1 overflow-hidden rounded-lg border border-slate-100 bg-slate-50/50">
              <svg viewBox="0 0 260 36" className="h-9 w-full" aria-hidden="true">
                {ch.path ? (
                  <path
                    d={ch.path}
                    fill="none"
                    stroke={ch.stroke}
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : (
                  <line x1="0" y1="18" x2="260" y2="18" stroke="#E5E7EB" strokeWidth="1" />
                )}
              </svg>
            </div>
          </div>
        );
      })}
    </div>
  );
}
