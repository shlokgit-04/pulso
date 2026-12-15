import { useEffect, useRef } from 'react';

interface PulseWaveformCanvasProps {
  samples: number[]; // normalized [-1, 1] over recent ~8 seconds
  isActive: boolean;
  waitingLabel: string;
  ariaLabel: string;
}

export function PulseWaveformCanvas({
  samples,
  isActive,
  waitingLabel,
  ariaLabel,
}: PulseWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const draw = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(240, Math.floor(rect.width));
      const height = Math.max(120, Math.floor(canvas.getBoundingClientRect().height || 160));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Crisp clinical white background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // Subtle clinical ECG/PPG grid
      const cols = 8;
      const rows = 4;
      ctx.strokeStyle = '#F3F4F6';
      ctx.lineWidth = 1;
      for (let c = 1; c < cols; c++) {
        const x = Math.round((width * c) / cols) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        const y = Math.round((height * r) / rows) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // Baseline centerline
      ctx.strokeStyle = '#FEE2E2';
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();

      if (samples.length < 2) {
        ctx.fillStyle = '#6B7280';
        ctx.font = '500 13px Figtree, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(waitingLabel, width / 2, height / 2);
        ctx.restore();
        return;
      }

      const padY = 18;
      const usableH = height - padY * 2;
      const count = samples.length;

      // Soft crimson underfill
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const x = (i / Math.max(1, count - 1)) * width;
        const y = height / 2 - (samples[i]! * usableH) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      ctx.fillStyle = 'rgba(220, 38, 38, 0.06)';
      ctx.fill();

      // Primary crimson trace
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const x = (i / Math.max(1, count - 1)) * width;
        const y = height / 2 - (samples[i]! * usableH) / 2;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isActive ? '#DC2626' : '#EF4444';
      ctx.lineWidth = 2.25;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Live trace tip marker
      if (isActive && count > 0) {
        const lastY = height / 2 - (samples[count - 1]! * usableH) / 2;
        ctx.beginPath();
        ctx.arc(width - 4, lastY, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#DC2626';
        ctx.fill();
      }

      ctx.restore();
    };

    draw();

    const ro = new ResizeObserver(draw);
    ro.observe(container);
    return () => ro.disconnect();
  }, [samples, isActive, waitingLabel]);

  return (
    <div ref={containerRef} className="relative w-full overflow-hidden rounded-xl border border-slate-200 bg-white">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={ariaLabel}
        className="block h-[136px] w-full sm:h-[180px]"
      />
      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-3 py-1.5 font-mono-telemetry text-[11px] text-slate-500">
        <span>-8s</span>
        <span>-6s</span>
        <span>-4s</span>
        <span>-2s</span>
        <span className="font-semibold text-red-600">NOW</span>
      </div>
    </div>
  );
}
