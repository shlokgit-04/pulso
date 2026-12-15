import { useState } from 'react';

export interface TrendPoint {
  label: string;
  bpm: number;
  meta?: string;
}

interface HeartRateTrendChartProps {
  points: TrendPoint[];
  emptyText: string;
  unitLabel: string;
  height?: number;
}

export function HeartRateTrendChart({
  points,
  emptyText,
  unitLabel,
  height = 170,
}: HeartRateTrendChartProps) {
  const [focusedIdx, setFocusedIdx] = useState<number | null>(null);

  if (points.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50/60 px-4 text-sm text-slate-500"
        style={{ height }}
      >
        {emptyText}
      </div>
    );
  }

  const width = 640;
  const padL = 42;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const bpms = points.map((p) => p.bpm);
  const minVal = Math.max(35, Math.floor(Math.min(...bpms) - 8));
  const maxVal = Math.min(220, Math.ceil(Math.max(...bpms) + 8));
  const span = Math.max(12, maxVal - minVal);

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? padL + plotW / 2
        : padL + (idx / Math.max(1, points.length - 1)) * plotW;
    const y = padT + (1 - (pt.bpm - minVal) / span) * plotH;
    return { ...pt, x, y, idx };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1]!.x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0]!.x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : '';

  const yTicks = [minVal, Math.round((minVal + maxVal) / 2), maxVal];
  const activePoint = focusedIdx !== null ? coords[focusedIdx] : coords[coords.length - 1];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      {activePoint && (
        <div className="mb-2 flex items-center justify-between text-xs text-slate-600">
          <span className="font-mono-telemetry">
            {activePoint.label}
            {activePoint.meta ? ` • ${activePoint.meta}` : ''}
          </span>
          <span className="font-mono-telemetry font-semibold text-red-700">
            {activePoint.bpm} {unitLabel}
          </span>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible"
        role="img"
        aria-label={`Heart rate trend graph with ${points.length} data points`}
      >
        {/* Horizontal gridlines + Y labels */}
        {yTicks.map((tick) => {
          const y = padT + (1 - (tick - minVal) / span) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padL}
                y1={y}
                x2={width - padR}
                y2={y}
                stroke="#F3F4F6"
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                className="fill-slate-500 font-mono text-[11px]"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="rgba(220, 38, 38, 0.08)" />}
        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            stroke="#DC2626"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {coords.map((pt) => {
          const isSelected = activePoint?.idx === pt.idx;
          return (
            <g key={`${pt.idx}-${pt.label}`}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isSelected ? 5 : 3.5}
                fill={isSelected ? '#B91C1C' : '#DC2626'}
                stroke="#FFFFFF"
                strokeWidth="1.5"
                tabIndex={0}
                role="button"
                aria-label={`${pt.label}: ${pt.bpm} ${unitLabel}`}
                onMouseEnter={() => setFocusedIdx(pt.idx)}
                onFocus={() => setFocusedIdx(pt.idx)}
                onMouseLeave={() => setFocusedIdx(null)}
              />
            </g>
          );
        })}

        {/* First & last X labels */}
        <text
          x={padL}
          y={height - 6}
          textAnchor="start"
          className="fill-slate-500 font-mono text-[11px]"
        >
          {coords[0]?.label}
        </text>
        {coords.length > 1 && (
          <text
            x={width - padR}
            y={height - 6}
            textAnchor="end"
            className="fill-slate-500 font-mono text-[11px]"
          >
            {coords[coords.length - 1]?.label}
          </text>
        )}
      </svg>
    </div>
  );
}
